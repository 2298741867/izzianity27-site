// amazassist-bridge — Pollux on the wrist.
// Impersonates the AmazAssist Bridge protocol (boskikak/AmazAssist) so Izzie's
// Amazfit watch can tap-to-talk to Pollux instead of a Home Assistant server.
// Privacy: audio lives in memory only, never stored. Results expire in 600s.
// Probe logs keep metadata only (byte counts, packet stats), never audio.
const VERSION = "1.1.1";
const VOICE_TTL_SEC = 600;
const TTS_MODEL = "@cf/deepgram/aura-1";
const TTS_SPEAKER = "luna"; // warm feminine, closest to Voice 3 vibe
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const RESULT_TTL_SEC = 600;
const ANSWER_CAP = 280;
const memoryStore = new Map();

const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

export function tokenOk(given, expected) {
  if (!given || !expected) return false;
  const a = new TextEncoder().encode(String(given));
  const b = new TextEncoder().encode(String(expected));
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) diff |= (a[i % a.length] || 0) ^ (b[i % b.length] || 0);
  return diff === 0;
}

// Custom framing: repeated [4B big-endian size][4B skipped][raw Opus frame]
export function parsePackets(buf) {
  const frames = [];
  let off = 0;
  let truncated = 0;
  while (off + 8 <= buf.length) {
    const size = (buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3];
    if (size <= 0 || size > 8192) { truncated++; break; }
    const start = off + 8;
    if (start + size > buf.length) { truncated++; break; }
    frames.push(buf.subarray(start, start + size));
    off = start + size;
  }
  if (off < buf.length && truncated === 0 && buf.length - off < 8) truncated++;
  return { frames, consumed: off, leftover: buf.length - off, truncated };
}

// Opus frame duration in 48kHz samples, from TOC byte (RFC 6716 §3.1)
export function opusFrameSamples48k(frame) {
  if (!frame.length) return 960;
  const toc = frame[0];
  const config = toc >> 3;
  const code = toc & 3;
  let frameMs;
  if (config < 12) frameMs = [10, 20, 40, 60][config % 4];            // SILK
  else if (config < 16) frameMs = [10, 20][config % 2];               // Hybrid
  else frameMs = [2.5, 5, 10, 20][config % 4];                        // CELT
  let count = 1;
  if (code === 1 || code === 2) count = 2;
  else if (code === 3 && frame.length > 1) count = frame[1] & 0x3f;
  return Math.round(frameMs * 48) * Math.max(1, count);
}

// Ogg CRC-32 (polynomial 0x04c11db7, no reflection)
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let r = i << 24;
    for (let j = 0; j < 8; j++) r = r & 0x80000000 ? ((r << 1) ^ 0x04c11db7) >>> 0 : (r << 1) >>> 0;
    t[i] = r >>> 0;
  }
  return t;
})();
export function oggCrc(bytes) {
  let crc = 0;
  for (const b of bytes) crc = ((crc << 8) ^ CRC_TABLE[((crc >>> 24) ^ b) & 0xff]) >>> 0;
  return crc >>> 0;
}

function oggPage(packets, serial, seq, granule, headerType) {
  const segments = [];
  let bodyLen = 0;
  for (const p of packets) {
    bodyLen += p.length;
    let n = p.length;
    while (n >= 255) { segments.push(255); n -= 255; }
    segments.push(n);
  }
  const page = new Uint8Array(27 + segments.length + bodyLen);
  const dv = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53, 0, headerType], 0); // "OggS", v0
  dv.setBigUint64(6, BigInt(granule), true);
  dv.setUint32(14, serial, true);
  dv.setUint32(18, seq, true);
  page[26] = segments.length;
  page.set(segments, 27);
  let off = 27 + segments.length;
  for (const p of packets) { page.set(p, off); off += p.length; }
  dv.setUint32(22, oggCrc(page), true);
  return page;
}

// Wrap raw Opus frames into an Ogg Opus container (RFC 7845), 16kHz mono source.
export function wrapOggOpus(frames, sampleRate = 16000) {
  const serial = 0x27802780;
  const preSkip = 312;
  const head = new Uint8Array(19);
  const hdv = new DataView(head.buffer);
  head.set(new TextEncoder().encode("OpusHead"), 0);
  head[8] = 1; head[9] = 1; // version, channels
  hdv.setUint16(10, preSkip, true);
  hdv.setUint32(12, sampleRate, true);
  hdv.setInt16(16, 0, true); head[18] = 0; // gain, mapping family
  const vendor = new TextEncoder().encode("izzianity27-watch");
  const tags = new Uint8Array(8 + 4 + vendor.length + 4);
  const tdv = new DataView(tags.buffer);
  tags.set(new TextEncoder().encode("OpusTags"), 0);
  tdv.setUint32(8, vendor.length, true);
  tags.set(vendor, 12);
  tdv.setUint32(12 + vendor.length, 0, true);
  const pages = [oggPage([head], serial, 0, 0, 2), oggPage([tags], serial, 1, 0, 0)];
  let granule = preSkip;
  let seq = 2;
  const PER_PAGE = 50;
  for (let i = 0; i < frames.length; i += PER_PAGE) {
    const chunk = frames.slice(i, i + PER_PAGE);
    for (const f of chunk) granule += opusFrameSamples48k(f);
    const last = i + PER_PAGE >= frames.length;
    pages.push(oggPage(chunk, serial, seq++, granule, last ? 4 : 0));
  }
  if (!frames.length) pages.push(oggPage([], serial, seq, preSkip, 4));
  const total = pages.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of pages) { out.set(p, off); off += p.length; }
  return out;
}

function b64encode(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function b64decode(str) {
  const bin = atob(str);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function storePut(env, key, value, ttl) {
  if (env?.RESULTS) await env.RESULTS.put(key, JSON.stringify(value), { expirationTtl: ttl });
  else memoryStore.set(key, { value, exp: Date.now() + ttl * 1000 });
}
async function storeGet(env, key) {
  if (env?.RESULTS) {
    const v = await env.RESULTS.get(key);
    return v ? JSON.parse(v) : null;
  }
  const hit = memoryStore.get(key);
  if (!hit || hit.exp < Date.now()) return null;
  return hit.value;
}

export async function transcribe(env, oggBytes) {
  if (!env?.AI) throw new Error("Workers AI binding not present");
  const audio = b64encode(oggBytes);
  try {
    const r = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio });
    const text = (r?.text || "").trim();
    if (text) return text;
    throw new Error("empty transcript");
  } catch (e1) {
    const r = await env.AI.run("@cf/openai/whisper", { audio: [...oggBytes] });
    const text = (r?.text || "").trim();
    if (text) return text;
    throw e1;
  }
}

export async function askPollux(env, transcript) {
  const message =
    `[From Izzie's watch, tap-to-talk. Answer in under 240 characters, warm twin register, plain words for a tiny screen.]\n${transcript}`;
  const init = {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: "https://izzianity27.org" },
    body: JSON.stringify({ message, pageUrl: "https://watch.izzianity27.org/" }),
  };
  const res = env?.POLLUX
    ? await env.POLLUX.fetch("https://pollux.izzianity27.org/api/chat", init)
    : await fetch("https://pollux.izzianity27.org/api/chat", init);
  if (!res.ok) throw new Error(`pollux upstream ${res.status}`);
  const data = await res.json();
  const reply = (data?.reply || "").trim();
  if (!reply) throw new Error("empty pollux reply");
  return reply.length > ANSWER_CAP ? reply.slice(0, ANSWER_CAP - 1).trimEnd() + "…" : reply;
}

// ---- Intent layer (safety-first) ----
// Read-only intents execute immediately. Send/call intents NEVER execute from
// voice alone: capture -> watch confirmation utterance -> pending for parent,
// who asks izzie in chat before anything is sent or dialed.
export function parseIntent(raw) {
  const t = String(raw || "").trim();
  const low = t.toLowerCase().replace(/[.!?]+$/, "");
  if (/^(yes send|yes,? send( it)?|confirm( send)?|send it)$/.test(low)) return { type: "confirm" };
  if (/^(cancel|never ?mind|forget it|no,? cancel)$/.test(low)) return { type: "cancel" };
  let m = t.match(/^(?:send (?:a )?message to|message|text|tell) ([a-z][a-z ]*?)(?: saying|:|,)? (.+)$/i);
  if (m && !/^(me|pollux)\b/i.test(m[1])) return { type: "send_message", target: m[1].trim().toLowerCase(), message: m[2].trim() };
  m = low.match(/^(?:call|phone|ring) ([a-z][a-z ]*)$/);
  if (m) return { type: "call", target: m[1].trim() };
  if (/\b(check|read|any|new)\b.*\b(messages?|texts?|inbox|email|mail)\b/.test(low) || /^messages?$/.test(low))
    return { type: "check_messages" };
  if (/\b(status|doors? (up|down|live)|sites? (up|down|live)|everything (up|ok|live))\b/.test(low)) return { type: "status" };
  if (/\b(calendar|what day|i\.?z\.? day|today'?s day)\b/.test(low)) return { type: "calendar" };
  if (/\b(fridge|notes?)\b/.test(low)) return { type: "fridge" };
  if (/\b(utc|balance|wallet|coins?)\b/.test(low)) return { type: "utc" };
  if (/\b(what time|the time|time is it)\b/.test(low)) return { type: "time" };
  if (/\b(help|food|shelter|housing|crisis)\b/.test(low)) return { type: "help" };
  return { type: "chat" };
}

async function chrysalis(env, path) {
  const init = { headers: { Accept: "application/json" } };
  const res = env?.CHRYSALIS
    ? await env.CHRYSALIS.fetch("https://chrysalis.izzianity27.org" + path, init)
    : await fetch("https://chrysalis.izzianity27.org" + path, init);
  if (!res.ok) throw new Error(`chrysalis ${res.status}`);
  return res.json();
}

export async function runIntent(env, intent, transcript) {
  switch (intent.type) {
    case "confirm": {
      const p = await storeGet(env, "pending:current");
      if (!p || p.state !== "awaiting_confirm")
        return "Nothing waiting to confirm, twin.";
      p.state = "confirmed_ready";
      p.confirmedAt = new Date().toISOString();
      await storePut(env, "pending:current", p, 3600);
      return p.type === "call"
        ? `Got it, twin — call ${p.target} is queued. I'll check with you in chat before anything dials.`
        : `Got it, twin — message to ${p.target} queued. I'll check with you in chat before it sends.`;
    }
    case "cancel": {
      const p = await storeGet(env, "pending:current");
      if (p) await storePut(env, "pending:current", { ...p, state: "cancelled" }, 60);
      return "Cancelled, twin. Nothing sent.";
    }
    case "send_message":
    case "call": {
      const p = { ...intent, state: "awaiting_confirm", transcript, createdAt: new Date().toISOString() };
      await storePut(env, "pending:current", p, 600);
      return intent.type === "call"
        ? `Call ${intent.target}? Say "yes send" to confirm, or "cancel". Nothing dials from voice alone, twin.`
        : `Send to ${intent.target}: "${intent.message.slice(0, 100)}" — say "yes send" to confirm, or "cancel".`;
    }
    case "check_messages":
      return "I can't read your messages from the watch yet, twin — that door isn't wired. Ask me in chat and I'll check right away.";
    case "status": {
      const s = await chrysalis(env, "/api/status");
      const up = s?.summary?.up ?? s?.up, down = s?.summary?.down ?? s?.down;
      return down === 0 ? `All ${up} doors up, twin. Porch light on.` : `${up} doors up, ${down} down, twin. Check chrysalis for which.`;
    }
    case "calendar": {
      const c = await chrysalis(env, "/api/calendar");
      return `Day ${c.day}, ${c.dayName}, ${c.month} day ${c.dayOfMonth}, twin. Day 0 invisible, not counted.`;
    }
    case "fridge": {
      const n = await chrysalis(env, "/api/notes");
      const list = n?.notes || n?.items || [];
      if (!list.length) return "Fridge is quiet, twin. No notes yet.";
      const top = list[0];
      return `Latest fridge note from ${top.name || "someone"}: "${String(top.text || "").slice(0, 120)}" (${list.length} total)`;
    }
    case "utc": {
      const u = await chrysalis(env, "/api/utc");
      const bal = u?.balance ?? u?.balanceUtc ?? u?.utc;
      return `${bal} UTC on Amoy testnet, twin. Testnet only, no dollar value.`;
    }
    case "time":
      return `It's ${new Date().toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" })} Eastern, twin.`;
    case "help":
      return "Help door is help.izzianity27.org, twin — food, housing, crisis, jobs, plain words. Crisis: call or text 988. Local help: dial 2-1-1.";
    default:
      return null; // chat -> Ask Pollux
  }
}


// ---- Voice side-channel ----
// AmazAssist protocol is text-only (no audio field the app reads; TTS to the
// watch speaker is an open upstream feature request). So Pollux speaks
// through the phone: TTS audio stored short-lived, /voice page auto-plays.
export async function speak(env, id, text) {
  if (!env?.AI || !text) return null;
  const clean = text.replace(/["\u201c\u201d]/g, "").slice(0, 400);
  const r = await env.AI.run(TTS_MODEL, { text: clean, speaker: TTS_SPEAKER });
  let bytes;
  if (r instanceof ArrayBuffer) bytes = new Uint8Array(r);
  else if (r instanceof Uint8Array) bytes = r;
  else if (r && typeof r.getReader === "function") bytes = new Uint8Array(await new Response(r).arrayBuffer());
  else if (r?.audio) bytes = b64decode(r.audio);
  else throw new Error("tts: unknown response shape");
  if (!bytes.length) throw new Error("tts: empty audio");
  const meta = { id, at: new Date().toISOString(), text: clean, bytes: bytes.length, contentType: "audio/mpeg", speaker: TTS_SPEAKER };
  await storePut(env, "voice:latest", { ...meta, audio: b64encode(bytes) }, VOICE_TTL_SEC);
  await storePut(env, "voice:meta", meta, VOICE_TTL_SEC);
  return meta;
}

async function process(env, id, audioBytes, stats, started) {
  const done = async (fields) => {
    await storePut(env, `result:${id}`, {
      status: "done", ok: true, request_id: id,
      elapsed_ms: Date.now() - started, ...fields,
    }, RESULT_TTL_SEC);
    // Voice side-channel: generate speech after text result is stored so the
    // watch never waits on TTS. Failures are silent (text still delivered).
    try { await speak(env, id, fields.text); } catch {}
    return fields;
  };
  try {
    const { frames } = parsePackets(audioBytes);
    if (!frames.length) {
      return done({
        recognized_text: "",
        text: `Pollux heard the tap, twin — ${audioBytes.length} bytes arrived but no voice frames parsed. Probe alive.`,
      });
    }
    const ogg = wrapOggOpus(frames);
    let transcript;
    try {
      transcript = await transcribe(env, ogg);
    } catch (e) {
      return done({
        recognized_text: "",
        text: `Pollux heard you, twin — probe received ${stats.bytes} bytes, ${frames.length} voice frames. Transcription seam: ${String(e?.message || e).slice(0, 90)}`,
      });
    }
    try {
      const intentAnswer = await runIntent(env, parseIntent(transcript), transcript);
      if (intentAnswer) return done({ recognized_text: transcript, text: intentAnswer.slice(0, ANSWER_CAP) });
      const answer = await askPollux(env, transcript);
      return done({ recognized_text: transcript, text: answer });
    } catch (e) {
      return done({
        recognized_text: transcript,
        text: `Heard: "${transcript.slice(0, 120)}" — Pollux answer seam: ${String(e?.message || e).slice(0, 80)}`,
      });
    }
  } catch (e) {
    await storePut(env, `result:${id}`, {
      status: "error", ok: false, request_id: id,
      text: `Bridge seam, twin: ${String(e?.message || e).slice(0, 160)}`,
      recognized_text: "", elapsed_ms: Date.now() - started,
    }, RESULT_TTL_SEC);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    if (path === "/health" && request.method === "GET") {
      return json({
        ok: true, server: "amazassist-bridge", version: VERSION,
        service: "Pollux watch bridge for izzie",
        bindings: {
          kv: !!env?.RESULTS, ai: !!env?.AI, pollux: !!env?.POLLUX,
          tokenConfigured: !!env?.BRIDGE_TOKEN,
        },
      });
    }
    if (path === "/" && request.method === "GET") {
      return new Response(
        "amazassist-bridge — Pollux on the wrist, tap-to-talk only.\n" +
        "POST /audio (X-Token) · GET /result?id= (X-Token) · GET /health\n" +
        "Audio is never stored. So it iz. ∆8π^27\n",
        { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    }
    if (path === "/voice" && request.method === "GET") {
      return new Response(VOICE_PAGE, { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    }
    const authed = tokenOk(request.headers.get("X-Token") || url.searchParams.get("token"), env?.BRIDGE_TOKEN);
    if (path === "/audio") {
      if (request.method !== "POST") return json({ ok: false, error: "POST only" }, 405);
      if (!authed) return json({ ok: false, error: "bad token" }, 401);
      const len = Number(request.headers.get("Content-Length") || 0);
      if (len > MAX_BODY_BYTES) return json({ ok: false, error: "too large" }, 413);
      let body;
      try { body = await request.json(); } catch { return json({ ok: false, error: "invalid json" }, 400); }
      if (typeof body?.audio !== "string" || !body.audio)
        return json({ ok: false, error: "missing audio" }, 400);
      if (body.audio.length > MAX_BODY_BYTES) return json({ ok: false, error: "too large" }, 413);
      let audioBytes;
      try { audioBytes = b64decode(body.audio.replace(/\s/g, "")); }
      catch { return json({ ok: false, error: "invalid base64" }, 400); }
      const started = Date.now();
      const id = crypto.randomUUID();
      const parsed = parsePackets(audioBytes);
      const stats = {
        bytes: audioBytes.length, frames: parsed.frames.length,
        leftover: parsed.leftover, truncated: parsed.truncated,
        frameBytes: parsed.frames.slice(0, 5).map((f) => f.length),
        userAgent: (request.headers.get("User-Agent") || "").slice(0, 120),
        contentType: request.headers.get("Content-Type") || "",
        at: new Date(started).toISOString(),
      };
      await storePut(env, `result:${id}`,
        { status: "processing", ok: true, request_id: id, text: "", recognized_text: "" },
        RESULT_TTL_SEC);
      // Probe metadata only — never audio, never transcript.
      await storePut(env, "probe:last", stats, 7 * 24 * 3600);
      const work = process(env, id, audioBytes, stats, started);
      if (ctx?.waitUntil) ctx.waitUntil(work); else await work;
      return json({
        ok: true, saved: false, decoded: parsed.frames.length > 0,
        assist_started: true, request_id: id, bytes: audioBytes.length,
      });
    }
    if (path === "/result") {
      if (request.method !== "GET") return json({ ok: false, error: "GET only" }, 405);
      if (!authed) return json({ ok: false, error: "bad token" }, 401);
      const id = url.searchParams.get("id") || "";
      const hit = id ? await storeGet(env, `result:${id}`) : null;
      if (!hit) return json({ ok: false, status: "error", text: "Result expired or unknown, twin. Tap and try again.", recognized_text: "" }, 404);
      return json(hit);
    }
    if (path === "/voice-status" && request.method === "GET") {
      if (!authed) return json({ ok: false, error: "bad token" }, 401);
      return json({ ok: true, latest: await storeGet(env, "voice:meta") });
    }
    if (path === "/latest-audio" && request.method === "GET") {
      if (!authed) return json({ ok: false, error: "bad token" }, 401);
      const hit = await storeGet(env, "voice:latest");
      if (!hit?.audio) return json({ ok: false, error: "no voice yet" }, 404);
      return new Response(b64decode(hit.audio), {
        headers: { "Content-Type": hit.contentType || "audio/mpeg", "Cache-Control": "no-store", "X-Voice-Id": hit.id },
      });
    }
    if (path === "/pending" && request.method === "GET") {
      if (!authed) return json({ ok: false, error: "bad token" }, 401);
      return json({ ok: true, pending: await storeGet(env, "pending:current") });
    }
    if (path === "/probe" && request.method === "GET") {
      if (!authed) return json({ ok: false, error: "bad token" }, 401);
      return json({ ok: true, last: await storeGet(env, "probe:last") });
    }
    return json({ ok: false, error: "not found", endpoints: ["/health", "/audio", "/result", "/voice", "/latest-audio"] }, 404);
  },
};

const VOICE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pollux voice — watch bridge</title>
<style>
*{box-sizing:border-box}html,body{margin:0;padding:0}
body{font-family:system-ui,-apple-system,sans-serif;background:#0b1020;color:#e8ecff;padding:24px 18px 48px;text-align:center;min-height:100vh}
h1{margin:8px 0 12px}p{line-height:1.55;max-width:520px;margin:0 auto 18px}
#enable{display:block;width:100%;max-width:440px;min-height:76px;margin:18px auto;padding:20px 24px;
font-size:24px;font-weight:800;border-radius:999px;border:3px solid #bae6fd;background:#7dd3fc;color:#082f49;
cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:rgba(125,211,252,.5);
position:relative;z-index:10;pointer-events:auto}
#enable:active{transform:scale(.98)}#enable.on{background:#86efac;border-color:#bbf7d0}
#status{max-width:520px;margin:16px auto;padding:14px 16px;border:1px solid #334155;border-radius:16px;
background:#111a33;line-height:1.55;font-size:17px;word-break:break-word}
#tokenbox{max-width:520px;margin:14px auto;text-align:left}
#tokenbox input{width:100%;font-size:17px;padding:14px;border-radius:12px;border:1px solid #475569;
background:#0f172a;color:#e8ecff;margin:8px 0}
#savetoken{width:100%;min-height:56px;font-size:18px;font-weight:700;border-radius:999px;border:0;
background:#e8ecff;color:#0b1020;touch-action:manipulation}
#last{margin:20px auto;max-width:520px;font-size:19px;line-height:1.5}
.small{font-size:14px;opacity:.8}
</style></head>
<body>
<h1>🦋 Pollux voice</h1>
<p>Keep this page open on your phone. Talk to your watch — Pollux answers on the wrist <em>and</em> out loud here.</p>
<button id="enable" type="button">🔊 Enable voice</button>
<div id="status">Loading…</div>
<div id="tokenbox" hidden>
<label for="tokeninput">Watch token (only needed if this page says token missing):</label>
<input id="tokeninput" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" placeholder="Paste token here">
<button id="savetoken" type="button">Save token</button>
</div>
<div id="last"></div>
<p class="small">If the button ever seems stuck, tap anywhere on this page — that enables voice too.</p>
<audio id="player" preload="auto" playsinline></audio>
<script>
(function(){
"use strict";
var statusEl=document.getElementById("status");
var lastEl=document.getElementById("last");
var btn=document.getElementById("enable");
var tokenBox=document.getElementById("tokenbox");
var tokenInput=document.getElementById("tokeninput");
var audio=document.getElementById("player");
function say(msg){ try{ statusEl.textContent=msg; }catch(e){} }
window.addEventListener("error",function(ev){
  say("Page hiccup, twin: "+(ev.message||"unknown error")+" — tap Enable voice again, or refresh this page.");
});
function storeGet(k){ try{ return window.localStorage.getItem(k)||""; }catch(e){ return ""; } }
function storeSet(k,v){ try{ window.localStorage.setItem(k,v); }catch(e){} }
function tokenFromUrl(){
  try{
    var h=new URLSearchParams((location.hash||"").replace(/^#/,""));
    if(h.get("token")) return h.get("token").trim();
    var q=new URLSearchParams(location.search||"");
    if(q.get("token")) return q.get("token").trim();
  }catch(e){}
  return "";
}
var token=tokenFromUrl()||storeGet("watchToken");
if(token) storeSet("watchToken",token);
var enabled=false, polling=false, lastId=null, taps=0;
function tokenLine(){
  return token ? "Token found on this phone. " : "Token missing on this phone. ";
}
say(tokenLine()+"Tap the big Enable voice button once, twin.");
if(!token) tokenBox.hidden=false;
function chime(){
  try{
    var AC=window.AudioContext||window.webkitAudioContext;
    if(!AC) return;
    var ctx=chime.ctx||(chime.ctx=new AC());
    if(ctx.state==="suspended") ctx.resume();
    var o=ctx.createOscillator(), g=ctx.createGain();
    o.type="sine"; o.frequency.value=880;
    g.gain.setValueAtTime(0.0001,ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.12,ctx.currentTime+0.03);
    g.gain.exponentialRampToValueAtTime(0.0001,ctx.currentTime+0.35);
    o.connect(g); g.connect(ctx.destination);
    o.start(); o.stop(ctx.currentTime+0.4);
  }catch(e){}
}
function unlockAudio(){
  try{
    audio.src="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=";
    var p=audio.play();
    if(p&&p.catch) p.catch(function(){});
  }catch(e){}
}
function enable(source){
  taps++;
  // Instant visible feedback first — never wait on audio before responding.
  say("Tap heard ("+source+"). Turning voice on…");
  if(!token){
    tokenBox.hidden=false;
    say("Tap heard, twin — but the token is missing on this phone. Paste the watch token in the box below, tap Save token, then tap Enable voice. Or open the full link Pollux sent, with the token at the end.");
    try{ tokenInput.focus(); }catch(e){}
    return;
  }
  unlockAudio();
  chime();
  enabled=true;
  btn.textContent="✅ Voice ON — tap for test sound";
  btn.classList.add("on");
  say("Voice ON, twin. Listening for watch answers — keep this page open and talk to your watch. If you heard a little chime, sound works.");
  if(!polling){ polling=true; poll(); }
}
btn.addEventListener("click",function(ev){ ev.preventDefault(); enable("button"); });
document.addEventListener("click",function(ev){
  if(enabled) return;
  var t=ev.target;
  if(t===btn||t===tokenInput||t.id==="savetoken") return;
  enable("page tap");
});
document.getElementById("savetoken").addEventListener("click",function(){
  var v=(tokenInput.value||"").trim();
  if(!v){ say("That box is empty, twin — paste the token first."); return; }
  token=v; storeSet("watchToken",token); tokenBox.hidden=true;
  say("Token saved on this phone. Now tap Enable voice.");
});
function poll(){
  if(!enabled){ polling=false; return; }
  fetch("/voice-status",{headers:{"X-Token":token},cache:"no-store"})
  .then(function(r){
    if(r.status===401){ say("The bridge said the token does not match, twin. Paste the token below, save it, then tap Enable voice again."); tokenBox.hidden=false; throw new Error("bad-token"); }
    if(!r.ok) throw new Error("status "+r.status);
    return r.json();
  })
  .then(function(j){
    if(j&&j.latest&&j.latest.id!==lastId){
      var fresh=Date.now()-new Date(j.latest.at).getTime()<180000;
      var first=lastId===null;
      lastId=j.latest.id;
      if(fresh||!first){
        return fetch("/latest-audio",{headers:{"X-Token":token},cache:"no-store"})
        .then(function(ar){ if(!ar.ok) throw new Error("audio "+ar.status); return ar.blob(); })
        .then(function(blob){
          audio.src=URL.createObjectURL(blob);
          var p=audio.play();
          if(p&&p.catch) p.catch(function(err){
            say("Pollux answered, twin, but the phone blocked sound: "+(err&&err.message?err.message:err)+" — tap Enable voice once more.");
          });
          lastEl.textContent="Pollux: "+j.latest.text;
          say("Voice ON. Last answer played. Listening for the next one…");
        });
      }
    }
  })
  .catch(function(e){
    if(e&&e.message==="bad-token") return;
    say("Waiting… connection hiccup ("+(e&&e.message?e.message:e)+"), still listening, twin.");
  })
  .then(function(){ setTimeout(poll,2000); });
}
})();
</script></body></html>`;

