// izzianity27 fridge notes — public notes, plain guards.
// GET /api/notes -> newest 60. POST /api/notes {name?, text} -> saved note.
// No mic/GPS/accounts. Links and HTML stripped. Rate limit per IP hash.
const MAX_NAME = 40;
const MAX_TEXT = 280;
const RATE_MAX = 5; // posts per IP per 10 minutes
const RATE_WINDOW_MS = 10 * 60 * 1000;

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

async function ipHash(request) {
  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("fridge:" + ip));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 32);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/notes/health") return json({ ok: true, service: "fridge" });
    if (url.pathname !== "/api/notes") return json({ error: "not found" }, 404);

    if (request.method === "GET") {
      const { results } = await env.DB.prepare(
        "SELECT name, text, created_at FROM notes ORDER BY id DESC LIMIT 60"
      ).all();
      return json({ notes: results });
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

      const now = Date.now();
      await env.DB.prepare(
        "INSERT INTO notes (name, text, ip_hash, created_at) VALUES (?, ?, ?, ?)"
      ).bind(name, text, hash, now).run();
      return json({ note: { name, text, created_at: now } }, 201);
    }

    return json({ error: "method not allowed" }, 405);
  },
};
