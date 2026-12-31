// izzianity27 fridge notes — public notes, plain guards, hybrid logical clock.
// GET /api/notes -> newest 60, ordered by HLC. POST /api/notes {name?, text, hlc?}.
// HLC = physical milliseconds + logical counter + node id, encoded as
// "0000000000000.000000.node" (13-digit ms, 6-digit counter) so plain string
// sort is also time sort. Monotonic: if physical time does not advance past
// the last stamp, the counter increments instead of going backwards.
// Merge on receive: a client's stamp is folded in before stamping the note,
// so cause always sorts before effect across devices and clouds.
// No mic/GPS/accounts. Links and HTML stripped. Rate limit per IP hash.
const MAX_NAME = 40;
const MAX_TEXT = 280;
const RATE_MAX = 5; // posts per IP per 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;
export const NODE_ID = "fridge-izzianity27";
const MAX_FUTURE_DRIFT_MS = 5 * 60 * 1000; // ignore absurd client clocks

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

export function clean(value, max) {
  let s = String(value ?? "");
  s = s.replace(/<[^>]*>/g, " "); // strip HTML
  s = s.replace(/https?:\/\/\S+/gi, " "); // strip links
  s = s.replace(/\bwww\.\S+/gi, " ");
  s = s.replace(/[\u0000-\u001f\u007f]/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  return s.slice(0, max);
}

/* ---------- hybrid logical clock ---------- */

export function formatHlc({ physical, counter, node }) {
  return (
    String(Math.trunc(physical)).padStart(13, "0") +
    "." +
    String(Math.trunc(counter)).padStart(6, "0") +
    "." +
    node
  );
}

export function parseHlc(value) {
  if (typeof value !== "string") return null;
  const m = value.trim().match(/^(\d{1,15})\.(\d{1,9})\.([a-z0-9][a-z0-9-]{0,63})$/i);
  if (!m) return null;
  return { physical: Number(m[1]), counter: Number(m[2]), node: m[3].toLowerCase() };
}

export function compareHlc(a, b) {
  if (a.physical !== b.physical) return a.physical < b.physical ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  return a.node < b.node ? -1 : a.node > b.node ? 1 : 0;
}

// Local event: advance to now, or bump the counter if now has not passed
// the last stamp. Never goes backwards, even if the wall clock does.
export function tickHlc(last, nowMs, node = NODE_ID) {
  const physical = Math.max(nowMs, last ? last.physical : 0);
  const counter = last && physical === last.physical ? last.counter + 1 : 0;
  return { physical, counter, node };
}

// Receive event: fold a remote stamp in, then tick. The result is strictly
// greater than both the last local stamp and the remote stamp.
export function mergeHlc(last, remote, nowMs, node = NODE_ID) {
  if (!remote) return tickHlc(last, nowMs, node);
  const physical = Math.max(nowMs, last ? last.physical : 0, remote.physical);
  let counter;
  if (last && physical === last.physical && physical === remote.physical) {
    counter = Math.max(last.counter, remote.counter) + 1;
  } else if (last && physical === last.physical) {
    counter = last.counter + 1;
  } else if (physical === remote.physical) {
    counter = remote.counter + 1;
  } else {
    counter = 0;
  }
  return { physical, counter, node };
}

/* ---------- storage ---------- */

let schemaReady = false;
async function ensureSchema(env) {
  if (schemaReady) return;
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, text TEXT, ip_hash TEXT, created_at INTEGER)"
  ).run();
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS hlc_state (id INTEGER PRIMARY KEY CHECK (id = 1), physical INTEGER NOT NULL, counter INTEGER NOT NULL, node TEXT NOT NULL)"
  ).run();
  for (const col of ["hlc TEXT", "hlc_physical INTEGER", "hlc_counter INTEGER", "hlc_node TEXT"]) {
    try {
      await env.DB.prepare(`ALTER TABLE notes ADD COLUMN ${col}`).run();
    } catch {
      /* column already exists */
    }
  }
  // Backfill any pre-HLC notes from their wall-clock time, counter 0.
  await env.DB.prepare(
    "UPDATE notes SET hlc_physical = created_at, hlc_counter = 0, hlc_node = ?, " +
      "hlc = printf('%013d.%06d.%s', created_at, 0, ?) WHERE hlc IS NULL"
  ).bind(NODE_ID, NODE_ID).run();
  await env.DB.prepare(
    "INSERT OR IGNORE INTO hlc_state (id, physical, counter, node) VALUES (1, 0, 0, ?)"
  ).bind(NODE_ID).run();
  schemaReady = true;
}

async function readState(env) {
  const row = await env.DB.prepare(
    "SELECT physical, counter, node FROM hlc_state WHERE id = 1"
  ).first();
  return row ? { physical: row.physical, counter: row.counter, node: row.node } : null;
}

// Claim the next stamp atomically: compare-and-swap on the state row, retry
// if another request won the race. This keeps stamps unique and monotonic
// even across worker isolates.
async function claimStamp(env, remote) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const last = await readState(env);
    const now = Date.now();
    const saneRemote =
      remote && remote.physical <= now + MAX_FUTURE_DRIFT_MS ? remote : null;
    const next = mergeHlc(last, saneRemote, now, NODE_ID);
    const res = await env.DB.prepare(
      "UPDATE hlc_state SET physical = ?, counter = ?, node = ? WHERE id = 1 AND physical = ? AND counter = ?"
    ).bind(next.physical, next.counter, next.node, last ? last.physical : 0, last ? last.counter : 0).run();
    if (res?.meta?.changes === 1) return next;
  }
  throw new Error("hlc claim contention");
}

async function ipHash(request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fridge:" + ip));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/notes/health") {
      await ensureSchema(env);
      const state = await readState(env);
      return json({ ok: true, service: "fridge", hlc: state ? formatHlc(state) : null, node: NODE_ID });
    }
    if (url.pathname !== "/api/notes") return json({ error: "not found" }, 404);
    await ensureSchema(env);

    if (request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT name, text, created_at, hlc, hlc_physical, hlc_counter, hlc_node FROM notes " +
          "ORDER BY hlc_physical DESC, hlc_counter DESC, id DESC LIMIT 60"
      ).all();
      const state = await readState(env);
      return json({ notes: results, server_hlc: state ? formatHlc(state) : null, node: NODE_ID });
    }

    if (request.method === "POST") {
      let body;
      try { body = await request.json(); } catch { return json({ error: "that note did not come through plain. please try again." }, 400); }
      const name = clean(body?.name, MAX_NAME);
      const text = clean(body?.text, MAX_TEXT);
      if (!text) return json({ error: "write a little something first, then stick it on the fridge." }, 400);

      const hash = await ipHash(request);
      const since = Date.now() - RATE_WINDOW_MS;
      const recent = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM notes WHERE ip_hash = ? AND created_at > ?"
      ).bind(hash, since).first();
      if (recent && recent.n >= RATE_MAX) {
        return json({ error: "the fridge is full for a few minutes. please wait a bit before leaving another note." }, 429);
      }

      // Merge the visitor's clock (if sent), then stamp: this note sorts
      // after everything the visitor had already seen, and after every
      // note already on the fridge.
      const stamp = await claimStamp(env, parseHlc(body?.hlc));
      const hlc = formatHlc(stamp);
      await env.DB.prepare(
        "INSERT INTO notes (name, text, ip_hash, created_at, hlc, hlc_physical, hlc_counter, hlc_node) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
      ).bind(name, text, hash, stamp.physical, hlc, stamp.physical, stamp.counter, stamp.node).run();
      return json({
        note: { name, text, created_at: stamp.physical, hlc, hlc_physical: stamp.physical, hlc_counter: stamp.counter, hlc_node: stamp.node },
        server_hlc: hlc,
        node: NODE_ID,
      }, 201);
    }

    return json({ error: "method not allowed" }, 405);
  },
};
