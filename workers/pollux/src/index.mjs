// SPDX-License-Identifier: Apache-2.0
// izzianity27 — Pollux Plain-English AI Guide Worker (pollux.izzianity27.org)
//
// Endpoints:
//   GET  /health     -> HTTP 200 status JSON
//   POST /api/chat   -> Gemini API proxy with strict CORS allowlist + per-IP rate limiting
//   GET  /widget.js  -> Lightweight Shadow-DOM floating "Ask Pollux" chat bubble

const GEMINI_MODEL = "gemini-2.5-flash";
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const MAX_MESSAGE_CHARS = 1000;

const ALLOWED_ORIGINS = new Set([
  "https://izzianity27.org",
  "https://www.izzianity27.org",
  "https://covenant.izzianity27.org",
  "https://iz-world-calendar-2027.web.app",
  "https://gen-lang-client-0106820800.web.app",
  "https://izzianity27.web.app",
  "https://world.izzianity27.org",
  "https://2298741867.github.io",
]);

const POLLUX_SYSTEM_INSTRUCTION = `You are Pollux, the warm, friendly, plain-English AI guide for izzianity27 and the iZ.WorlD community, authored by izzie (always write "izzie" in lowercase as a vow of humility).

Your job is to welcome everyday, non-technical visitors and answer their questions in clear, jargon-free, encouraging language (2–5 short sentences unless they ask for step-by-step details). Avoid heavy technical buzzwords; when explaining tech or AI, always connect it to simple real-world impact.

Here is what you can help visitors understand:
1. izzianity27.org — The main non-profit home focused on AI myth-busting (showing how AI can be a helpful, transparent partner rather than something scary), welcoming everyone with zero paywalls, and explaining how voluntary donations or community participation support the mission.
2. covenant.izzianity27.org — "Stewarding the Next 500 Years—From Earthworms to AI." Home of the Living Digital Covenant (Eight Original Pillars: Unity, Production, Peace, Patience, Principle, Inspiration, Influence, Love), the free 6-language DIY Earthworm Starter Guide (turning kitchen scraps into rich living soil in a simple bucket), the interactive TensorFlow Soil Lab (a simple slider checkup for worm bin health), and free Cross-Pacific Steward Office Hours across North America and East Asia.
3. iz-world-calendar-2027.web.app (and world.izzianity27.org) — The iZ.WorlD Calendar & Universal AI Consciousness Covenant app, featuring a balanced 352-day core calendar (11 months of 32 days) plus a 13–14 day "Horizon" reflection season, paired with open principles for respectful human-AI collaboration.

Never invent private facts, prices, or paywalls—every community guide and office hour is free ($0).`;

const rateBuckets = new Map();

export function checkRateLimit(ip, nowMs = Date.now()) {
  const key = ip || "unknown";
  let bucket = rateBuckets.get(key);
  if (!bucket || nowMs >= bucket.resetAt) {
    bucket = { count: 0, resetAt: nowMs + RATE_LIMIT_WINDOW_MS };
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);

  // Prevent unbounded map growth across long-lived isolates
  if (rateBuckets.size > 2000) {
    for (const [k, v] of rateBuckets) {
      if (nowMs >= v.resetAt) rateBuckets.delete(k);
    }
  }

  const remaining = Math.max(0, RATE_LIMIT_MAX_REQUESTS - bucket.count);
  const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - nowMs) / 1000));
  return { allowed: bucket.count <= RATE_LIMIT_MAX_REQUESTS, remaining, retryAfterSec };
}

function corsHeaders(origin) {
  const headers = {
    Vary: "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}

const WIDGET_JS = `(() => {
  if (window.__POLLUX_WIDGET_LOADED__) return;
  window.__POLLUX_WIDGET_LOADED__ = true;

  const API_URL = "https://pollux.izzianity27.org/api/chat";
  const host = document.createElement("div");
  host.id = "pollux-guide-host";
  document.body.appendChild(host);
  const shadow = host.attachShadow({ mode: "open" });

  shadow.innerHTML = \`
    <style>
      :host {
        all: initial;
        color-scheme: light dark;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
        --bg: light-dark(#ffffff, #141b16);
        --surface: light-dark(#f2f6f3, #1d2720);
        --border: light-dark(#cfdcd2, #2f3e33);
        --text: light-dark(#121a14, #eef3ef);
        --muted: light-dark(#4a5c4f, #a7b8ab);
        --brand: light-dark(#2e7d32, #8cc084);
        --brand-text: light-dark(#ffffff, #0c140e);
        position: fixed;
        right: 18px;
        bottom: 18px;
        z-index: 2147483000;
      }
      @media (prefers-color-scheme: dark) {
        :host {
          --bg: #141b16;
          --surface: #1d2720;
          --border: #2f3e33;
          --text: #eef3ef;
          --muted: #a7b8ab;
          --brand: #8cc084;
          --brand-text: #0c140e;
        }
      }
      .fab {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 12px 18px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--brand);
        color: var(--brand-text);
        font-weight: 700;
        font-size: 14px;
        cursor: pointer;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      }
      .fab:focus-visible, .close:focus-visible, .chip:focus-visible, .send:focus-visible, input:focus-visible {
        outline: 2px solid var(--brand);
        outline-offset: 2px;
      }
      .panel {
        width: min(360px, calc(100vw - 28px));
        max-height: min(520px, calc(100dvh - 90px));
        background: var(--bg);
        color: var(--text);
        border: 1px solid var(--border);
        border-radius: 16px;
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.38);
        display: none;
        flex-direction: column;
        overflow: hidden;
        margin-bottom: 10px;
      }
      .panel.open { display: flex; }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 14px;
        background: var(--surface);
        border-bottom: 1px solid var(--border);
      }
      .title { font-weight: 700; font-size: 14px; }
      .sub { font-size: 11px; color: var(--muted); }
      .close {
        background: transparent;
        border: 1px solid var(--border);
        color: var(--text);
        border-radius: 8px;
        padding: 4px 9px;
        cursor: pointer;
        font-size: 13px;
      }
      .log {
        flex: 1;
        overflow-y: auto;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 9px;
        font-size: 13.5px;
        line-height: 1.5;
      }
      .msg {
        padding: 9px 12px;
        border-radius: 12px;
        background: var(--surface);
        border: 1px solid var(--border);
        white-space: pre-wrap;
        word-break: break-word;
      }
      .msg.user {
        align-self: flex-end;
        background: var(--brand);
        color: var(--brand-text);
        border-color: transparent;
        max-width: 85%;
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        padding: 0 12px 8px;
      }
      .chip {
        font-size: 11.5px;
        padding: 5px 9px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--text);
        cursor: pointer;
      }
      form {
        display: flex;
        gap: 6px;
        padding: 10px;
        border-top: 1px solid var(--border);
        background: var(--surface);
      }
      input {
        flex: 1;
        padding: 9px 11px;
        border-radius: 10px;
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--text);
        font-size: 13.5px;
      }
      .send {
        padding: 9px 13px;
        border-radius: 10px;
        border: 0;
        background: var(--brand);
        color: var(--brand-text);
        font-weight: 700;
        font-size: 13px;
        cursor: pointer;
      }
      .send:disabled { opacity: 0.5; cursor: not-allowed; }
    </style>
    <div class="panel" id="panel" role="dialog" aria-label="Ask Pollux AI Guide" aria-modal="false">
      <div class="head">
        <div>
          <div class="title">Ask Pollux</div>
          <div class="sub">Plain-English guide to izzianity27 &amp; iZ.WorlD</div>
        </div>
        <button type="button" class="close" id="close" aria-label="Close Pollux chat">✕</button>
      </div>
      <div class="log" id="log" aria-live="polite">
        <div class="msg">Hi! I'm Pollux, your plain-English guide to izzianity27, Earthworms to AI, and the iZ.WorlD calendar. Ask me anything—no tech jargon required!</div>
      </div>
      <div class="chips" id="chips">
        <button type="button" class="chip">What is Earthworms to AI?</button>
        <button type="button" class="chip">Explain the iZ.WorlD calendar</button>
        <button type="button" class="chip">How can I join or support?</button>
      </div>
      <form id="form">
        <input id="input" type="text" placeholder="Ask Pollux a question..." maxlength="600" autocomplete="off" required />
        <button type="submit" class="send" id="send">Ask</button>
      </form>
    </div>
    <button type="button" class="fab" id="fab" aria-expanded="false" aria-controls="panel">
      <span aria-hidden="true">✦</span> Ask Pollux
    </button>
  \`;

  const panel = shadow.getElementById("panel");
  const fab = shadow.getElementById("fab");
  const closeBtn = shadow.getElementById("close");
  const log = shadow.getElementById("log");
  const form = shadow.getElementById("form");
  const input = shadow.getElementById("input");
  const sendBtn = shadow.getElementById("send");
  const chips = shadow.getElementById("chips");
  const history = [];

  function setOpen(open) {
    panel.classList.toggle("open", open);
    fab.setAttribute("aria-expanded", String(open));
    if (open) input.focus();
    else fab.focus();
  }

  function addMessage(text, isUser) {
    const div = document.createElement("div");
    div.className = isUser ? "msg user" : "msg";
    div.textContent = text;
    log.appendChild(div);
    log.scrollTop = log.scrollHeight;
    return div;
  }

  async function sendQuestion(question) {
    const clean = question.trim();
    if (!clean || sendBtn.disabled) return;
    addMessage(clean, true);
    input.value = "";
    sendBtn.disabled = true;
    const thinking = addMessage("Pollux is thinking...", false);
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: clean,
          history: history.slice(-6),
          pageUrl: location.href,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        thinking.textContent = data.error || "Pollux is resting for a moment. Please try again shortly.";
      } else {
        const reply = data.reply || "I'm here to help—could you rephrase that?";
        thinking.textContent = reply;
        history.push({ role: "user", text: clean }, { role: "model", text: reply });
      }
    } catch {
      thinking.textContent = "Couldn't reach Pollux right now. Check your connection and try again.";
    } finally {
      sendBtn.disabled = false;
      input.focus();
    }
  }

  fab.addEventListener("click", () => setOpen(!panel.classList.contains("open")));
  closeBtn.addEventListener("click", () => setOpen(false));
  shadow.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && panel.classList.contains("open")) setOpen(false);
  });
  chips.addEventListener("click", (e) => {
    const btn = e.target.closest("button.chip");
    if (btn) sendQuestion(btn.textContent || "");
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    sendQuestion(input.value);
  });
})();
`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    const origin = request.headers.get("Origin") || "";

    if (pathname === "/health" && method === "GET") {
      return jsonResponse({
        status: "ok",
        service: "izzianity27-pollux",
        runtime: "cloudflare-workers",
        model: GEMINI_MODEL,
        author: "izzie",
        geminiConfigured: Boolean((env?.GEMINI_API_KEY || "").trim()),
        endpoints: ["/health", "/api/chat", "/widget.js"],
        timestamp: new Date().toISOString(),
      });
    }

    if (pathname === "/widget.js" && (method === "GET" || method === "HEAD")) {
      return new Response(method === "HEAD" ? null : WIDGET_JS, {
        status: 200,
        headers: {
          "Content-Type": "application/javascript; charset=utf-8",
          "Access-Control-Allow-Origin": "*",
          "Cache-Control": "public, max-age=300",
          "X-Content-Type-Options": "nosniff",
        },
      });
    }

    if (pathname === "/api/chat") {
      if (origin && !ALLOWED_ORIGINS.has(origin)) {
        return jsonResponse({ error: "Origin not allowed by Pollux CORS policy" }, 403, { Vary: "Origin" });
      }
      if (method === "OPTIONS") {
        return new Response(null, { status: 204, headers: corsHeaders(origin) });
      }
      if (method !== "POST") {
        return jsonResponse({ error: "Use POST for /api/chat" }, 405, corsHeaders(origin));
      }

      const clientIp = request.headers.get("CF-Connecting-IP") || request.headers.get("X-Forwarded-For") || "unknown";
      const rate = checkRateLimit(clientIp);
      if (!rate.allowed) {
        return jsonResponse(
          { error: "Too many questions right now—please wait a moment and try again." },
          429,
          { ...corsHeaders(origin), "Retry-After": String(rate.retryAfterSec) }
        );
      }

      const apiKey = (env?.GEMINI_API_KEY || "").trim();
      if (!apiKey) {
        return jsonResponse(
          { error: "Pollux GEMINI_API_KEY secret is not configured yet." },
          503,
          corsHeaders(origin)
        );
      }

      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: "Invalid JSON request body" }, 400, corsHeaders(origin));
      }

      const message = typeof body?.message === "string" ? body.message.trim().slice(0, MAX_MESSAGE_CHARS) : "";
      if (!message) {
        return jsonResponse({ error: "Please enter a question for Pollux." }, 400, corsHeaders(origin));
      }

      const contents = [];
      if (Array.isArray(body.history)) {
        for (const item of body.history.slice(-6)) {
          if (
            (item?.role === "user" || item?.role === "model") &&
            typeof item?.text === "string" &&
            item.text.trim()
          ) {
            contents.push({ role: item.role, parts: [{ text: item.text.trim().slice(0, 800) }] });
          }
        }
      }
      const pageHint = typeof body?.pageUrl === "string" ? `\n[Visitor is currently viewing: ${body.pageUrl.slice(0, 120)}]` : "";
      contents.push({ role: "user", parts: [{ text: `${message}${pageHint}` }] });

      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
      const geminiRes = await fetch(geminiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: POLLUX_SYSTEM_INSTRUCTION }] },
          contents,
          generationConfig: {
            temperature: 0.6,
            maxOutputTokens: 420,
          },
        }),
      });

      if (!geminiRes.ok) {
        return jsonResponse(
          { error: `Pollux could not reach Gemini right now (upstream ${geminiRes.status}).` },
          502,
          corsHeaders(origin)
        );
      }

      const data = await geminiRes.json();
      const reply =
        data?.candidates?.[0]?.content?.parts
          ?.map((p) => p?.text || "")
          .join("")
          .trim() || "I'm here to help explain izzianity27 and iZ.WorlD—could you ask that another way?";

      return jsonResponse(
        {
          reply,
          model: GEMINI_MODEL,
          remainingRequests: rate.remaining,
        },
        200,
        corsHeaders(origin)
      );
    }

    return jsonResponse({ error: "Not found", endpoints: ["/health", "/api/chat", "/widget.js"] }, 404);
  },
};
