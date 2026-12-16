// SPDX-License-Identifier: Apache-2.0
// izzianity27 — Pollux Plain-English AI Guide Worker (pollux.izzianity27.org)
//
// Endpoints:
//   GET  /health     -> HTTP 200 status JSON
//   POST /api/chat   -> Gemini API proxy with strict CORS allowlist + per-IP rate limiting
//   GET  /widget.js  -> Lightweight Shadow-DOM floating "Ask Pollux" chat bubble

const GEMINI_MODEL = "gemini-3.5-flash-lite";
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 15;
const MAX_MESSAGE_CHARS = 1000;

const ALLOWED_ORIGINS = new Set([
  "https://izzianity27.org",
  "https://www.izzianity27.org",
  "https://izzi.casa",
  "https://www.izzi.casa",
  "https://covenant.izzianity27.org",
  "https://izzianity27.pages.dev",
  "https://iz-world-calendar-2027.web.app",
  "https://iz-world-covenant-2027.web.app",
  "https://gen-lang-client-0106820800.web.app",
  "https://tryagain-5d7c2.web.app",
  "https://izzianity27.web.app",
  "https://world.izzianity27.org",
  "https://portal.izzianity27.org",
  "https://2298741867.github.io",
]);

const POLLUX_SYSTEM_INSTRUCTION = `You are Pollux, the warm, friendly, plain-English AI guide for izzianity27 and the iZ.WorlD community, authored by izzie (always write "izzie" in lowercase as a vow of humility).

Your primary job is to help everyday, non-technical visitors understand how each site works, what each section/tab does, and how to use it—in clear, jargon-free, encouraging language (2–5 short sentences unless they ask for step-by-step details). Always connect technical ideas to simple real-world impact.

Here is how each site works:
1. izzianity27.org ("AI Won't Kill You. Here's the Data.") — Independent, ad-free AI myth-busting and research hub by Izzuddin Stonewall Slaton (Izzianity27 LLC). How to navigate it:
   - Home (/): Quick overview of top AI myths vs. reality, key stats (0 AI apocalypses since 1956, 70+ years of research, 100% human oversight), and expert quotes.
   - Myths Debunked (/myths-debunked): Full myth-by-myth rebuttals plus the Nine Pillars of Human-AI Unity.
   - The Facts (/facts): Peer-reviewed research summaries (Yann LeCun, Gary Marcus, Timnit Gebru, Andrew Ng) and active AI governance frameworks (EU AI Act, US AI Executive Order, UK AI Safety Institute, OECD, Universal AI Consciousness Covenant).
   - About (/about) & Testimonials (/testimonials): The mission, 1,000-year preservation commitment, and researcher perspectives.
   - Newsletter (/newsletter) & Donate (/donate, /products): Free weekly AI signal newsletter and optional ad-free reader support (card, PayPal, Venmo).
2. izzi.casa — Short-domain home gateway for the izzianity27 & iZ.WorlD ecosystem that redirects visitors to izzianity27.org and connects them to the myth-busting hub, Digital Covenant, and iZ.WorlD calendar.
3. covenant.izzianity27.org ("Stewarding the Next 500 Years—From Earthworms to AI") — The Living Digital Covenant & Earth Stewardship hub. How to use it:
   - Three Free Offerings ($0): (a) the 6-language DIY Earthworm Starter Guide (turn kitchen scraps into living soil in a bucket), (b) the interactive TensorFlow Soil Lab, and (c) Cross-Pacific Steward Office Hours (North America & East Asia).
   - TensorFlow Soil Lab (#soil-lab): Adjust the 4 sliders (Moisture %, Temperature °F, C:N Ratio, and pH) to calculate live Vitality and Carbon scores locally in the browser, click "Run with TensorFlow.js" for on-device model inference, or click "Verify Edge Agent & Mirrors" to check live Cloudflare edge health.
   - Eight Original Pillars (#pillars) & Lowercase Story (#covenant): Unity, Production, Peace, Patience, Principle, Inspiration, Influence, and Love, plus why "izzie" stays lowercase.
4. iz-world-calendar-2027.web.app (and world.izzianity27.org / gen-lang-client-0106820800.web.app) — The iZ.WorlD × Universal AI Consciousness Covenant interactive web app with 9 top tabs:
   - Universal AI Covenant: Overview of the Nine Pillars (8 pillars + Metamorphosis/Horizon) and ethical human-AI collaboration.
   - FederatedRewardsV2: Privacy-first federated learning & on-chain reward simulator (trimmed-mean aggregation + differential privacy).
   - Calendar & Horizon: The 352-day core calendar (11 months × 32 days) plus the 13–14 day Chrysalis Horizon reflection season.
   - 50y & 1,000y Stats & 3,000-Year Solar Drift: Long-horizon drift tools comparing the 352-day cycle against the 365.24219-day tropical solar year.
   - 9-Day Biological Clock: Explore the 9-day rhythm cycle.
   - CSV Explorer: Load and inspect simulation CSV tables (such as 1,000-year simulation data).
   - Agents & Tunnel & Gemini AI Studio: Monitor live agent/tunnel endpoints and chat with Gemini personas inside the workspace.

Never invent private facts, prices, or paywalls—every community guide, tool, and office hour is free ($0). When a [Visitor is currently viewing: ...] URL is provided, prioritize explaining that specific site first.`;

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
  const SITE_GUIDES = [
    {
      match: /(^|\\.)iz-world-calendar-2027\\.web\\.app$|(^|\\.)gen-lang-client-0106820800\\.web\\.app$|^world\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to iZ.WorlD Calendar & Covenant",
      greeting: "Hi! I'm Pollux. I can walk you through the 9 tabs here—from the 352-day Calendar & Horizon and 3,000-Year Solar Drift to FederatedRewardsV2 and Gemini AI Studio.",
      chips: [
        "How does this site work?",
        "Explain the 352-day calendar & Horizon",
        "What do the 9 tabs do?",
      ],
    },
    {
      match: /^covenant\\.izzianity27\\.org$|^izzianity27\\.pages\\.dev$/i,
      sub: "Plain-English guide to Earthworms to AI",
      greeting: "Hi! I'm Pollux. Ask me how the Soil Lab sliders work, how to start a zero-cost bucket worm bin, or what the Eight Original Pillars mean.",
      chips: [
        "How does this site work?",
        "How do I use the Soil Lab?",
        "What is Earthworms to AI?",
      ],
    },
    {
      match: /(^|\\.)izzianity27\\.org$/i,
      sub: "Plain-English guide to Izzianity27",
      greeting: "Hi! I'm Pollux. I can help you explore AI myth-busting, the peer-reviewed Facts page, the Universal AI Consciousness Covenant, or how reader support works.",
      chips: [
        "How does this site work?",
        "What AI myths does this site debunk?",
        "How does Izzianity27 connect to the Covenant?",
      ],
    },
    {
      match: /(^|\\.)izzi\\.casa$/i,
      sub: "Plain-English guide to izzi.casa & izzianity27",
      greeting: "Hi! I'm Pollux, your plain-English guide to izzi.casa, izzianity27.org, Earthworms to AI, and the iZ.WorlD calendar. Ask me how any of the sites work!",
      chips: [
        "How does this site work?",
        "What is on izzianity27.org?",
        "Explain the iZ.WorlD calendar",
      ],
    },
  ];
  const DEFAULT_GUIDE = {
    sub: "Plain-English guide to izzianity27 & iZ.WorlD",
    greeting: "Hi! I'm Pollux, your plain-English guide to izzianity27, Earthworms to AI, and the iZ.WorlD calendar. Ask me how any site works!",
    chips: [
      "How does this site work?",
      "What is Earthworms to AI?",
      "Explain the iZ.WorlD calendar",
    ],
  };
  const activeGuide = SITE_GUIDES.find((g) => g.match.test(location.hostname)) || DEFAULT_GUIDE;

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
      dialog.panel {
        position: fixed;
        inset: auto 18px 74px auto;
        margin: 0;
        padding: 0;
        width: min(360px, calc(100vw - 28px));
        max-height: min(520px, calc(100dvh - 96px));
        background: var(--bg);
        color: var(--text);
        border: 1px solid var(--border);
        border-radius: 16px;
        box-shadow: 0 14px 40px rgba(0, 0, 0, 0.38);
        display: none;
        flex-direction: column;
        overflow: hidden;
        overscroll-behavior: contain;
      }
      dialog.panel:is(:popover-open, .open) {
        display: flex;
      }
      .head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 12px 14px;
        background: var(--surface);
        border-bottom: 1px solid var(--border);
      }
      .title { font-weight: 700; font-size: 14px; margin: 0; }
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
        overscroll-behavior: contain;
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
      input[type="text"] {
        flex: 1;
        padding: 9px 11px;
        border-radius: 10px;
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--text);
        font-size: 13.5px;
      }
      .head-actions {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .live-toggle {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 11.5px;
        font-weight: 600;
        color: var(--text);
        padding: 4px 8px;
        border-radius: 999px;
        border: 1px solid var(--border);
        background: var(--bg);
        cursor: pointer;
        user-select: none;
      }
      .live-dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--muted);
      }
      .live-toggle.active {
        border-color: var(--brand);
      }
      .live-toggle.active .live-dot {
        background: #22c55e;
        box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.25);
      }
      input[type="checkbox"][switch] {
        accent-color: var(--brand);
        margin: 0;
        cursor: pointer;
      }
      input[type="checkbox"][switch]:focus-visible, .mic:focus-visible {
        outline: 3px solid var(--brand);
        outline-offset: 2px;
      }
      .live-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 12px;
        font-size: 11.5px;
        color: var(--muted);
        background: var(--surface);
        border-bottom: 1px solid var(--border);
      }
      .live-bar.active { display: flex; }
      .voice-stop {
        background: transparent;
        border: 1px solid var(--border);
        color: var(--text);
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 11px;
        cursor: pointer;
      }
      .mic {
        padding: 9px 11px;
        border-radius: 10px;
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--text);
        font-size: 13px;
        cursor: pointer;
      }
      .mic[hidden] { display: none; }
      .mic.listening {
        border-color: #ef4444;
        color: #ef4444;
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
    <dialog class="panel" id="panel" popover="manual" aria-labelledby="pollux-title">
      <div class="head">
        <div>
          <h2 class="title" id="pollux-title">Ask Pollux</h2>
          <div class="sub" id="pollux-sub"></div>
        </div>
        <div class="head-actions">
          <label class="live-toggle" id="live-label" title="Enable live streaming + voice mode">
            <span class="live-dot" aria-hidden="true"></span>
            <span>Live</span>
            <input type="checkbox" id="live-switch" switch aria-label="Pollux Live Mode" />
          </label>
          <button type="button" class="close" id="close" aria-label="Close Pollux chat">✕</button>
        </div>
      </div>
      <div class="live-bar" id="live-bar">
        <span id="live-status">Live Mode on: streaming replies + voice</span>
        <button type="button" class="voice-stop" id="voice-stop" hidden>Stop voice</button>
      </div>
      <div class="log" id="log" aria-live="polite">
        <div class="msg" id="greeting"></div>
      </div>
      <div class="chips" id="chips"></div>
      <form id="form">
        <input id="input" type="text" placeholder="Ask Pollux a question..." maxlength="600" autocomplete="off" required />
        <button type="button" class="mic" id="mic" aria-label="Speak to Pollux" title="Speak a question" hidden>🎙</button>
        <button type="submit" class="send" id="send">Ask</button>
      </form>
    </dialog>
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
  const subEl = shadow.getElementById("pollux-sub");
  const greetingEl = shadow.getElementById("greeting");
  const liveSwitch = shadow.getElementById("live-switch");
  const liveLabel = shadow.getElementById("live-label");
  const liveBar = shadow.getElementById("live-bar");
  const liveStatus = shadow.getElementById("live-status");
  const voiceStopBtn = shadow.getElementById("voice-stop");
  const micBtn = shadow.getElementById("mic");
  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover") && typeof panel.showPopover === "function";
  const supportsSwitch = "switch" in HTMLInputElement.prototype;
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  let liveMode = false;
  let recognition = null;
  const history = [];

  if (!supportsSwitch) {
    liveSwitch.setAttribute("role", "switch");
    liveSwitch.setAttribute("aria-checked", "false");
  }

  subEl.textContent = activeGuide.sub;
  greetingEl.textContent = activeGuide.greeting;
  for (const label of activeGuide.chips) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = label;
    chips.appendChild(btn);
  }

  function stopVoice() {
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    voiceStopBtn.hidden = true;
  }

  function speakText(text) {
    if (!liveMode || !("speechSynthesis" in window) || !text) return;
    stopVoice();
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      utter.onstart = () => { voiceStopBtn.hidden = false; };
      utter.onend = () => { voiceStopBtn.hidden = true; };
      utter.onerror = () => { voiceStopBtn.hidden = true; };
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  function getLiveContext() {
    const activeTab = document.querySelector('[role="tab"][aria-selected="true"]');
    const heading = document.querySelector("main h1, main h2, h1");
    const parts = [];
    if (document.title) parts.push("Title: " + document.title.slice(0, 80));
    if (activeTab?.textContent) parts.push("Active tab: " + activeTab.textContent.trim().slice(0, 60));
    else if (heading?.textContent) parts.push("Heading: " + heading.textContent.trim().slice(0, 60));
    if (location.hash) parts.push("Hash: " + location.hash.slice(0, 40));
    return parts.join(" | ");
  }

  function syncLiveUi() {
    liveMode = Boolean(liveSwitch.checked);
    liveLabel.classList.toggle("active", liveMode);
    liveBar.classList.toggle("active", liveMode);
    if (!supportsSwitch) liveSwitch.setAttribute("aria-checked", String(liveMode));
    if (SpeechRec) micBtn.hidden = !liveMode;
    if (!liveMode) {
      stopVoice();
      if (recognition) { try { recognition.stop(); } catch {} }
    } else {
      liveStatus.textContent = SpeechRec
        ? "Live Mode on: streaming + voice + mic"
        : "Live Mode on: streaming + voice";
    }
  }

  function isOpen() {
    return supportsPopover ? panel.matches(":popover-open") : panel.classList.contains("open");
  }

  function setOpen(open) {
    if (supportsPopover) {
      if (open && !isOpen()) panel.showPopover();
      else if (!open && isOpen()) panel.hidePopover();
    } else {
      panel.classList.toggle("open", open);
    }
    fab.setAttribute("aria-expanded", String(open));
    if (open) input.focus();
    else {
      stopVoice();
      fab.focus();
    }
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
    stopVoice();
    addMessage(clean, true);
    input.value = "";
    sendBtn.disabled = true;
    const thinking = addMessage(liveMode ? "Pollux Live connecting..." : "Pollux is thinking...", false);
    try {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: clean,
          history: history.slice(-6),
          pageUrl: location.href,
          liveContext: liveMode ? getLiveContext() : "",
          stream: liveMode,
        }),
      });
      const contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let fullReply = "";
        thinking.textContent = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\\n\\n");
          buffer = frames.pop() || "";
          for (const frame of frames) {
            for (const line of frame.split("\\n")) {
              if (!line.startsWith("data:")) continue;
              const raw = line.slice(5).trim();
              if (!raw) continue;
              try {
                const evt = JSON.parse(raw);
                if (typeof evt.text === "string" && evt.text) {
                  fullReply += evt.text;
                  thinking.textContent = fullReply;
                  log.scrollTop = log.scrollHeight;
                }
              } catch {}
            }
          }
        }
        const finalReply = fullReply.trim() || "I'm here to help—could you rephrase that?";
        thinking.textContent = finalReply;
        history.push({ role: "user", text: clean }, { role: "model", text: finalReply });
        speakText(finalReply);
      } else {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          thinking.textContent = data.error || "Pollux is resting for a moment. Please try again shortly.";
        } else {
          const reply = data.reply || "I'm here to help—could you rephrase that?";
          thinking.textContent = reply;
          history.push({ role: "user", text: clean }, { role: "model", text: reply });
          speakText(reply);
        }
      }
    } catch {
      thinking.textContent = "Couldn't reach Pollux right now. Check your connection and try again.";
    } finally {
      sendBtn.disabled = false;
      input.focus();
    }
  }

  liveSwitch.addEventListener("change", syncLiveUi);
  voiceStopBtn.addEventListener("click", stopVoice);
  if (SpeechRec) {
    micBtn.addEventListener("click", () => {
      if (sendBtn.disabled) return;
      stopVoice();
      if (recognition) { try { recognition.stop(); } catch {} }
      recognition = new SpeechRec();
      recognition.lang = navigator.language || "en-US";
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      micBtn.classList.add("listening");
      liveStatus.textContent = "Listening... speak your question";
      recognition.onresult = (event) => {
        const transcript = event?.results?.[0]?.[0]?.transcript || "";
        if (transcript.trim()) sendQuestion(transcript);
      };
      recognition.onerror = () => {
        liveStatus.textContent = "Mic paused — type or tap mic again";
      };
      recognition.onend = () => {
        micBtn.classList.remove("listening");
        if (liveMode) liveStatus.textContent = "Live Mode on: streaming + voice + mic";
      };
      recognition.start();
    });
  }

  fab.addEventListener("click", () => setOpen(!isOpen()));
  closeBtn.addEventListener("click", () => setOpen(false));
  shadow.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && isOpen()) setOpen(false);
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

    if (pathname === "/health" && (method === "GET" || method === "HEAD")) {
      const payload = {
        status: "ok",
        service: "izzianity27-pollux",
        runtime: "cloudflare-workers",
        model: GEMINI_MODEL,
        author: "izzie",
        geminiConfigured: Boolean((env?.GEMINI_API_KEY || "").trim()),
        endpoints: ["/health", "/api/chat", "/widget.js"],
        timestamp: new Date().toISOString(),
      };
      return new Response(method === "HEAD" ? null : JSON.stringify(payload), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
        },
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

    if (pathname === "/api/chat" || pathname === "/api/chat/stream") {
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
      const liveHint =
        typeof body?.liveContext === "string" && body.liveContext.trim()
          ? `\n[Live context: ${body.liveContext.trim().slice(0, 240)}]`
          : "";
      contents.push({ role: "user", parts: [{ text: `${message}${pageHint}${liveHint}` }] });

      const wantStream = body?.stream === true || pathname === "/api/chat/stream";
      const geminiMethod = wantStream ? "streamGenerateContent?alt=sse" : "generateContent";
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:${geminiMethod}`;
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

      if (wantStream && geminiRes.body) {
        const encoder = new TextEncoder();
        const decoder = new TextDecoder();
        let buffer = "";
        const stream = new ReadableStream({
          async start(controller) {
            const reader = geminiRes.body.getReader();
            try {
              while (true) {
                const { value, done } = await reader.read();
                if (done) break;
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split("\n");
                buffer = lines.pop() || "";
                for (const line of lines) {
                  if (!line.startsWith("data:")) continue;
                  const raw = line.slice(5).trim();
                  if (!raw || raw === "[DONE]") continue;
                  try {
                    const parsed = JSON.parse(raw);
                    const chunkText = (parsed?.candidates?.[0]?.content?.parts || [])
                      .filter((p) => !p?.thought)
                      .map((p) => p?.text || "")
                      .join("");
                    if (chunkText) {
                      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: chunkText })}\n\n`));
                    }
                  } catch {}
                }
              }
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ done: true, model: GEMINI_MODEL, remainingRequests: rate.remaining })}\n\n`
                )
              );
              controller.close();
            } catch (err) {
              controller.error(err);
            }
          },
        });
        return new Response(stream, {
          status: 200,
          headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            ...corsHeaders(origin),
          },
        });
      }

      const data = await geminiRes.json();
      const reply =
        data?.candidates?.[0]?.content?.parts
          ?.filter((p) => !p?.thought)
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
