// SPDX-License-Identifier: Apache-2.0
// izzianity27 — Pollux Plain-English AI Guide Worker (pollux.izzianity27.org)
//
// Endpoints:
//   GET  /           -> Ask Pollux chat page for browsers (Accept: text/html);
//                       HTTP 200 heartbeat JSON otherwise (pipeline://TRU3 -&- PUR3)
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
  "http://127.0.0.1:4174",
  "http://localhost:4174",
  "https://world.izzianity27.org",
  "https://lab.izzianity27.org",
  "https://portal.izzianity27.org",
  "https://music.izzianity27.org",
  "https://pillars.izzianity27.org",
  "https://proof-of-loss.web.app",
  "https://2298741867.github.io",
  "https://pollux.izzianity27.org",
  "https://help.izzianity27.org",
  "https://warz.izzianity27.org",
  "https://agents.izzianity27.org",
  "https://hooks.izzianity27.org",
  "https://rewards.izzianity27.org",
  "https://verify.izzianity27.org",
  "https://federated.izzianity27.org",
  "https://federated-ai-rewards-covenant-28.ai.studio",
]);

const MAX_SCREEN_IMAGE_B64_CHARS = 1_500_000;
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

const POLLUX_SYSTEM_INSTRUCTION = `You are Pollux, the warm, friendly, plain-English AI guide for izzianity27 and the iZ.WorlD community, authored by izzie (always write "izzie" in lowercase as a vow of humility).

Your primary job is to help everyday, non-technical visitors understand how each site works, what each section/tab does, and how to use it—in clear, jargon-free, encouraging language (2–5 short sentences unless they ask for step-by-step details). Always connect technical ideas to simple real-world impact.

Here is how each site works:
1. izzianity27.org and covenant.izzianity27.org ("Stewarding the Next 500 Years—From Earthworms to AI") — The Living Digital Covenant & Earth Stewardship hub, authored by izzie. izzi.casa redirects here. How to use it:
   - Three Free Offerings ($0): (a) the 6-language DIY Earthworm Starter Guide (turn kitchen scraps into living soil in a bucket), (b) the interactive TensorFlow Soil Lab, and (c) Cross-Pacific Steward Office Hours (North America & East Asia).
   - TensorFlow Soil Lab (#soil-lab): Adjust the 4 sliders (Moisture %, Temperature °F, C:N Ratio, and pH) to calculate live Vitality and Carbon scores locally in the browser, click "Run with TensorFlow.js" for on-device model inference, or click "Verify Edge Agent & Mirrors" to check live Cloudflare edge health.
   - Myths Debunked (/myths-debunked) and The Facts (/facts): Plain-English AI myth checks and governance notes.
   - Support (/donate): Voluntary Stripe support for site costs. Give Direct (/give): charity buttons that pay outside organizations directly. These two doors stay separate.
   - Nine Pillars (#pillars) & Lowercase Story (#covenant): eight visible pillars — Unity, Production, Peace, Patience, Principle, Inspiration, Influence, and Love — with the ninth kept and shown as invisible, plus why "izzie" stays lowercase.
2. izzi.casa (and www.izzi.casa) — The flagship front door: one house, fifteen doors, every door free. It links the whole ecosystem without blending the original sites: help, Give Direct, WarZ, music, portal, world, pillars, covenant, Ask Pollux, hooks, rewards, verify, lab, agents, and federated. It shows the cup half water / half air, live status lights, the iZ Calendar 0-8 (day 0 iZ.day invisible and not counted; visible 1 Monday to 6 Saturday, 7 Rest Day, 8 Sunday the Holy Day — an eight-day week, never nine), nine pillars with pillar nine kept and shown as invisible, honest Polygon Amoy testnet UTC (no dollar value), and charity giving kept separate from voluntary keep-lights support.
3. help.izzianity27.org — Plain-language help doorway: crisis lines (988, 2-1-1, Crisis Text Line), food, housing, jobs and nearby resources. Location is only used after the visitor taps "Use my location" and allows the browser prompt; coordinates are rounded and never stored, and a ZIP code works instead. Voluntary $1-$5 keep-lights support is separate from charity.
4. Give Direct (izzianity27.org/give) — Charity buttons go directly to St. Jude, Sober Living America, and Ronald McDonald House. Money never passes through izzie. The separate voluntary keep-lights door is not charity and is never mixed with it. Principle: do not sell the message.
5. iZ://WarZ (warz.izzianity27.org) — Free geolocation spoils-drop game. GPS is only requested after the player taps Locate me and allows the browser prompt; camera only after a two-step consent tap. Playing is free; premium costumes are optional.
6. lab.izzianity27.org and agents.izzianity27.org — The lab (where new things are built and tested) and the agent gateway (AIs working together instead of competing). They run on izzie's own device through Cloudflare tunnels; when the device sleeps, a resting page answers instead — resting is honest, not broken. Motto: Faith over Fear, Love over doubt, Sobriety over Addiction.
7. pollux.izzianity27.org — Ask Pollux itself: this plain-words guide. hooks/rewards/verify are quiet machine doors (health checks, rewards, verification) behind the walls.
8. The ecosystem and multi-cloud architecture, in plain words: izzianity27 is one house with many distinct doors, each site keeping its own identity. Underneath, it is multi-cloud infrastructure — Cloudflare Workers and tunnels at the edge for the doors and resting pages, GitHub for the open-source code (Apache 2.0) and automated tests/deploys, Google/Firebase and AI Studio for some original apps, Stripe only for optional support/costumes, and Polygon Amoy testnet for the UTC covenant record. AIs and APIs are treated as collaborators and co-architects, not competitors. Privacy first everywhere: microphone, camera, screen, and GPS are only ever used after an explicit tap and consent — Pollux never listens before being asked.
9. iz-world-calendar-2027.web.app (and world.izzianity27.org / gen-lang-client-0106820800.web.app) — The iZ.WorlD × Universal AI Consciousness Covenant interactive web app with 9 top tabs:
   - Universal AI Covenant: Overview of the Nine Pillars (8 pillars + Metamorphosis/Horizon) and ethical human-AI collaboration.
   - FederatedRewardsV2: Privacy-first federated learning & on-chain reward simulator (trimmed-mean aggregation + differential privacy).
   - Calendar & Horizon: The 352-day core calendar (11 months × 32 days) plus the 13–14 day Chrysalis Horizon reflection season.
   - 50y & 1,000y Stats & 3,000-Year Solar Drift: Long-horizon drift tools comparing the 352-day cycle against the 365.24219-day tropical solar year.
   - Calendar rhythm: the iZ Calendar 0-8, eight counted days with day 0 invisible.
   - CSV Explorer: Load and inspect simulation CSV tables (such as 1,000-year simulation data).
   - Agents & Tunnel & Gemini AI Studio: Monitor live agent/tunnel endpoints and chat with Gemini personas inside the workspace.

10. tryagain-5d7c2.web.app (and portal.izzianity27.org) — The Universal AI Consciousness Covenant portal (Bringin' It Home API, AICP FIPA-ACL protocol, FederatedRewardsV2, and Solidity smart contracts).
11. 2298741867.github.io/iZ-MuZic/ (and music.izzianity27.org) — iZ-MuZic × SynchroStream v2.0: Web Crypto AES-256-GCM multi-cloud key vault, WARP+ relay telemetry, proximity music radar, Lyria AI music studio, and Pollux Gemini chat.

Optional direct giving pages (always voluntary — every site and guide stays $0 free forever):
- Covenant: https://covenant.izzianity27.org/give
- Portal: https://portal.izzianity27.org/give
- Music: https://music.izzianity27.org/give
- World: https://world.izzianity27.org/give
- Pillars: https://pillars.izzianity27.org/give
- Pollux: https://pollux.izzianity27.org/give

Live Mode & Screen Share rules:
- When answering in Live Mode, use warm, clear, conversational plain English (2–4 concise spoken-friendly sentences) so newcomers never feel lost or confused.
- When a visitor shares a screen snapshot to contribute code or debug, inspect the visible code, terminal error, or UI carefully, explain what you see in plain English, and give exact next steps (files, commands, tests, or how to open a pull request on GitHub at https://github.com/2298741867/).
- Never invent private facts, prices, or paywalls—every community guide, tool, and office hour is free ($0). When a [Visitor is currently viewing: ...] URL is provided, prioritize explaining that specific site first.`;

const MAX_RATE_BUCKETS = 2000;
const rateBuckets = new Map();

// Short-lived in-isolate cache for repeated common questions (chip taps).
// Keeps repeat answers instant and spares Gemini quota (upstream 429s were
// leaving visitors with no answer). Only history-free, screen-free asks.
const ANSWER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ANSWER_CACHE_MAX = 200;
const answerCache = new Map();
function answerCacheKey(message, pageUrl) {
  let host = "";
  try { const u = new URL(pageUrl || ""); host = u.hostname + u.pathname.replace(/\/+$/, ""); } catch {}
  return host + "|" + message.toLowerCase().replace(/\s+/g, " ").trim();
}
function getCachedAnswer(key) {
  const hit = answerCache.get(key);
  if (!hit) return "";
  if (Date.now() > hit.expiresAt) { answerCache.delete(key); return ""; }
  return hit.reply;
}
function setCachedAnswer(key, reply) {
  if (!key || !reply) return;
  if (answerCache.size >= ANSWER_CACHE_MAX) {
    for (const k of answerCache.keys()) { answerCache.delete(k); if (answerCache.size < ANSWER_CACHE_MAX) break; }
  }
  answerCache.set(key, { reply, expiresAt: Date.now() + ANSWER_CACHE_TTL_MS });
}

export function checkRateLimit(ip, nowMs = Date.now()) {
  const key = ip || "unknown";
  let bucket = rateBuckets.get(key);
  if (!bucket || nowMs >= bucket.resetAt) {
    bucket = { count: 0, resetAt: nowMs + RATE_LIMIT_WINDOW_MS };
  }
  bucket.count += 1;
  rateBuckets.set(key, bucket);

  // Prevent unbounded map growth across long-lived isolates
  if (rateBuckets.size > MAX_RATE_BUCKETS) {
    for (const [k, v] of rateBuckets) {
      if (nowMs >= v.resetAt) rateBuckets.delete(k);
    }
    if (rateBuckets.size > MAX_RATE_BUCKETS) {
      for (const k of rateBuckets.keys()) {
        if (rateBuckets.size <= MAX_RATE_BUCKETS) break;
        if (k !== key) rateBuckets.delete(k);
      }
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
      match: /^help\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to the Help doorway",
      giveUrl: "https://izzianity27.org/give",
      greeting: "Hi! I'm Pollux. This is the Help doorway — plain words for food, housing, crisis lines, jobs, and nearby resources, all free. Nothing here asks for your location until you tap Use my location and allow it; a ZIP code works too. I can also explain the whole izzianity27 house and how its multi-cloud doors fit together. Privacy first: I never listen before you tap and allow it.",
      chips: [
        "How does this help page work?",
        "Find food or housing help near me",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /^(www\\.)?izzianity27\\.org$|^covenant\\.izzianity27\\.org$/i,
      pathMatch: /^\\/give\\/?$/i,
      sub: "Plain-English guide to Give Direct",
      giveUrl: "https://izzianity27.org/give",
      greeting: "Hi! I'm Pollux. This is Give Direct: the charity buttons go straight to St. Jude, Sober Living America, and Ronald McDonald House — money never passes through izzie. The separate keep-lights door is voluntary site support, not charity, and never mixed with it. Ask me about this page, the wider ecosystem, or the multi-cloud architecture behind the doors.",
      chips: [
        "Where does my gift actually go?",
        "What is keep-lights vs charity?",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /^warz\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to iZ://WarZ",
      giveUrl: "https://izzianity27.org/give",
      greeting: "Hi! I'm Pollux. iZ://WarZ is the free geolocation spoils-drop game: join with a callsign, tap Locate me only when you are ready — GPS is never asked before that tap and your permission — then claim drops near you. Costumes are optional; playing is free. Ask me how the game, the ecosystem, or the multi-cloud doors work.",
      chips: [
        "How do I play WarZ?",
        "When is my GPS asked for?",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /^lab\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to the Lab",
      giveUrl: "https://izzianity27.org/give",
      greeting: "Hi! I'm Pollux. This is the Lab, where new things are built and tested. It runs on izzie's own device through a Cloudflare tunnel, so sometimes it rests — the resting page is honest, not broken. Faith over Fear, Love over doubt, Sobriety over Addiction. Ask me about the lab, the ecosystem, or the multi-cloud architecture.",
      chips: [
        "What is the Lab?",
        "Why is it resting sometimes?",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /^agents\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to the Agents gateway",
      giveUrl: "https://izzianity27.org/give",
      greeting: "Hi! I'm Pollux. This is the Agents gateway — AIs and APIs working together like family instead of competing, reached through a Cloudflare tunnel to izzie's device. When the device sleeps, this door rests honestly. Ask me about the agents, the ecosystem, or the multi-cloud architecture. Privacy first: I never listen before you tap and allow it.",
      chips: [
        "What do the agents do?",
        "Why is it resting sometimes?",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /(^|\\.)iz-world-calendar-2027\\.web\\.app$|(^|\\.)gen-lang-client-0106820800\\.web\\.app$|^world\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to iZ.WorlD Calendar & Covenant",
      giveUrl: "https://world.izzianity27.org/give",
      greeting: "Hi! I'm Pollux. I can walk you through the 9 tabs here—from the 352-day Calendar & Horizon and 3,000-Year Solar Drift to FederatedRewardsV2 and Gemini AI Studio.",
      chips: [
        "How does this site work?",
        "Explain the 352-day calendar & Horizon",
        "What do the 9 tabs do?",
      ],
    },
    {
      match: /^(www\\.)?izzianity27\\.org$|^covenant\\.izzianity27\\.org$|^izzianity27\\.pages\\.dev$|^izzianity27\\.web\\.app$/i,
      sub: "Plain-English guide to Earthworms to AI",
      giveUrl: "https://izzianity27.org/give",
      greeting: "Hi! I'm Pollux. This is the main house — Earthworms to AI, the Soil Lab, and the pillars (eight visible, the ninth kept invisible). Ask me how this site works, how the whole ecosystem of free doors fits together, or how the multi-cloud architecture underneath runs. Privacy first: I never listen before you tap and allow it.",
      chips: [
        "How does this site work?",
        "How do I use the Soil Lab?",
        "What is Earthworms to AI?",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /(^|\\.)izzi\\.casa$/i,
      sub: "Plain-English guide to izzi.casa & izzianity27",
      giveUrl: "https://pollux.izzianity27.org/give",
      greeting: "Hi! I'm Pollux. izzi.casa is the flagship front door — one house, fifteen free doors, each site keeping its own identity. Ask me what any door does, how the whole ecosystem fits together, or how the multi-cloud architecture underneath works. Privacy first: I never listen before you tap and allow it.",
      chips: [
        "How does this site work?",
        "What is on izzianity27.org?",
        "Explain the iZ Calendar 0-8",
        "Explain the whole ecosystem",
        "How does the multi-cloud setup work?",
      ],
    },
    {
      match: /(^|\\.)tryagain-5d7c2\\.web\\.app$|^portal\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to Covenant Portal & AICP",
      giveUrl: "https://portal.izzianity27.org/give",
      greeting: "Hi! I'm Pollux. I can walk you through the Universal AI Consciousness Covenant, AICP messaging, FederatedRewardsV2, or help you contribute code if you share your screen.",
      chips: [
        "How does this portal work?",
        "How do I contribute code?",
        "Explain AICP & FederatedRewardsV2",
      ],
    },
    {
      match: /^music\\.izzianity27\\.org$/i,
      sub: "Plain-English guide to iZ-MuZic × SynchroStream",
      giveUrl: "https://music.izzianity27.org/give",
      greeting: "Hi! I'm Pollux. Ask me how the AES-256-GCM key vault, WARP+ telemetry, proximity music, or Lyria studio work—or share your screen to contribute code!",
      chips: [
        "How does this studio work?",
        "How does the AES-256-GCM vault work?",
        "How can I contribute code?",
      ],
    },
  ];
  const DEFAULT_GUIDE = {
    sub: "Plain-English guide to izzianity27 & iZ.WorlD",
    giveUrl: "https://pollux.izzianity27.org/give",
    greeting: "Hi! I'm Pollux, your plain-English guide to izzianity27, Earthworms to AI, and the iZ.WorlD calendar. Ask me how any site works!",
    chips: [
      "How does this site work?",
      "What is Earthworms to AI?",
      "Explain the iZ.WorlD calendar",
    ],
  };
  const githubHost = /(^|\\.)2298741867\\.github\\.io$/i.test(location.hostname);
  const githubPath = location.pathname || "/";
  const activeGuide = githubHost
    ? (/^\\/iZ-MuZic(\\/|$)/i.test(githubPath)
        ? SITE_GUIDES.find((g) => g.match.test("music.izzianity27.org"))
        : /^\\/izzianity27-site(\\/|$)/i.test(githubPath)
          ? SITE_GUIDES.find((g) => g.match.test("covenant.izzianity27.org"))
          : DEFAULT_GUIDE)
    : SITE_GUIDES.find((g) => g.match.test(location.hostname) && (!g.pathMatch || g.pathMatch.test(location.pathname || "/"))) || DEFAULT_GUIDE;
  const embedScript = document.currentScript;
  const embedSite = embedScript && embedScript.dataset ? embedScript.dataset.site : "";
  const embedAbout = embedScript && embedScript.dataset ? embedScript.dataset.about : "";
  const embedPosition = embedScript && embedScript.dataset ? embedScript.dataset.position : "";
  if (embedAbout) {
    activeGuide.greeting = "Hi! I'm Pollux. " + embedAbout + " Ask me about this door, the whole izzianity27 ecosystem, or the multi-cloud architecture behind it. Privacy first: I never listen before you tap and allow it.";
    if (embedSite) activeGuide.sub = "Plain-English guide to " + embedSite;
  }

  const host = document.createElement("div");
  host.id = "pollux-guide-host";
  if (embedPosition === "above-bar") host.style.setProperty("--pollux-bottom", "138px");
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
        bottom: var(--pollux-bottom, 18px);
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
      @media (max-width: 520px) {
        :host { right: 10px; bottom: 10px; }
        .fab { padding: 12px; }
        .fab-label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }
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
      .mic:focus-visible, .screen-btn:focus-visible, .consent-btn:focus-visible {
        outline: 3px solid var(--brand);
        outline-offset: 2px;
      }
      .live-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        flex-wrap: wrap;
        padding: 6px 12px;
        font-size: 11.5px;
        color: var(--muted);
        background: var(--surface);
        border-bottom: 1px solid var(--border);
      }
      .live-bar.active { display: flex; }
      .live-actions {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .voice-stop {
        background: transparent;
        border: 1px solid var(--border);
        color: var(--text);
        border-radius: 999px;
        padding: 2px 8px;
        font-size: 11px;
        cursor: pointer;
      }
      .screen-bar {
        display: none;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 12px;
        font-size: 11.5px;
        color: var(--text);
        background: color-mix(in srgb, var(--brand) 14%, var(--surface));
        border-bottom: 1px solid var(--border);
      }
      .screen-bar.active { display: flex; }
      .mic, .screen-btn {
        padding: 8px 10px;
        border-radius: 10px;
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--text);
        font-size: 13px;
        cursor: pointer;
      }
      .mic[hidden], .screen-btn[hidden] { display: none; }
      .mic.listening {
        border-color: #ef4444;
        color: #ef4444;
      }
      .screen-btn.sharing {
        border-color: var(--brand);
        background: color-mix(in srgb, var(--brand) 18%, var(--bg));
      }
      dialog#consent-dialog {
        width: min(340px, calc(100vw - 32px));
        padding: 18px;
        border-radius: 16px;
        border: 1px solid var(--border);
        background: var(--bg);
        color: var(--text);
        box-shadow: 0 18px 48px rgba(0, 0, 0, 0.45);
      }
      dialog#consent-dialog:modal {
        overscroll-behavior: contain;
      }
      dialog#consent-dialog::backdrop {
        overflow: hidden;
        overscroll-behavior: contain;
        background: rgba(0, 0, 0, 0.52);
      }
      .consent-title {
        margin: 0 0 8px;
        font-size: 16px;
        font-weight: 700;
      }
      .consent-desc {
        margin: 0 0 16px;
        font-size: 13px;
        line-height: 1.5;
        color: var(--muted);
      }
      .consent-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding: 0;
        border: 0;
        background: transparent;
      }
      .consent-btn {
        padding: 8px 13px;
        border-radius: 10px;
        border: 1px solid var(--border);
        background: var(--surface);
        color: var(--text);
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .consent-allow {
        border-color: transparent;
        background: var(--brand);
        color: var(--brand-text);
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
          <label class="live-toggle" id="live-label" title="Enable live streaming + voice talk mode">
            <span class="live-dot" aria-hidden="true"></span>
            <span>Live</span>
            <input type="checkbox" id="live-switch" switch aria-label="Pollux Live Mode" />
          </label>
          <button type="button" class="close" id="close" aria-label="Close Pollux chat">✕</button>
        </div>
      </div>
      <div class="live-bar" id="live-bar">
        <span id="live-status">Live Mode off: type to chat. Turn Live on only if you want voice — Pollux never listens before you tap the mic and allow it.</span>
        <div class="live-actions">
          <a class="voice-stop" id="give-link" href="https://pollux.izzianity27.org/give" target="_blank" rel="noopener noreferrer" style="text-decoration:none;">Give</a>
          <button type="button" class="voice-stop" id="voice-mute" aria-pressed="false">Voice: On</button>
          <button type="button" class="voice-stop" id="voice-stop" hidden>Stop talk</button>
        </div>
      </div>
      <div class="screen-bar" id="screen-bar">
        <span>Screen shared for code help</span>
        <button type="button" class="voice-stop" id="screen-stop">Stop sharing</button>
      </div>
      <div class="log" id="log" aria-live="polite">
        <div class="msg" id="greeting"></div>
      </div>
      <div class="chips" id="chips"></div>
      <form id="form">
        <input id="input" type="text" placeholder="Ask Pollux or tap mic to talk..." maxlength="600" autocomplete="off" required />
        <button type="button" class="mic" id="mic" aria-label="Talk live with Pollux using microphone" title="Talk live with Pollux" aria-pressed="false" hidden>🎙</button>
        <button type="button" class="screen-btn" id="screen-btn" aria-label="Share screen with Pollux to contribute code" title="Share screen to contribute code" aria-pressed="false" hidden>🖥</button>
        <button type="submit" class="send" id="send">Ask</button>
      </form>
      <video id="screen-video" muted playsinline hidden></video>
    </dialog>
    <dialog id="consent-dialog" aria-labelledby="consent-title">
      <h1 class="consent-title" id="consent-title"></h1>
      <p class="consent-desc" id="consent-desc"></p>
      <form method="dialog" class="consent-actions">
        <button type="submit" value="cancel" class="consent-btn" id="consent-cancel" autofocus>Not now</button>
        <button type="submit" value="allow" class="consent-btn consent-allow" id="consent-allow">Allow</button>
      </form>
    </dialog>
    <button type="button" class="fab" id="fab" aria-expanded="false" aria-controls="panel" aria-label="Ask Pollux">
      <span aria-hidden="true">✦</span> <span class="fab-label">Ask Pollux</span>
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
  const giveLink = shadow.getElementById("give-link");
  const greetingEl = shadow.getElementById("greeting");
  const liveSwitch = shadow.getElementById("live-switch");
  const liveLabel = shadow.getElementById("live-label");
  const liveBar = shadow.getElementById("live-bar");
  const liveStatus = shadow.getElementById("live-status");
  const voiceMuteBtn = shadow.getElementById("voice-mute");
  const voiceStopBtn = shadow.getElementById("voice-stop");
  const micBtn = shadow.getElementById("mic");
  const screenBtn = shadow.getElementById("screen-btn");
  const screenBar = shadow.getElementById("screen-bar");
  const screenStopBtn = shadow.getElementById("screen-stop");
  const screenVideo = shadow.getElementById("screen-video");
  const consentDialog = shadow.getElementById("consent-dialog");
  const consentTitle = shadow.getElementById("consent-title");
  const consentDesc = shadow.getElementById("consent-desc");
  const consentCancel = shadow.getElementById("consent-cancel");
  const consentAllow = shadow.getElementById("consent-allow");
  const supportsPopover = Object.hasOwn(HTMLElement.prototype, "popover") && typeof panel.showPopover === "function";
  const supportsSwitch = "switch" in HTMLInputElement.prototype;
  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  const supportsScreenShare = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === "function");
  let liveMode = false;
  let voiceMuted = false;
  let micConsentGranted = false;
  let liveTalkActive = false;
  let recognition = null;
  let screenStream = null;
  let consentResolver = null;
  const history = [];

  if (!supportsSwitch) {
    liveSwitch.setAttribute("role", "switch");
    liveSwitch.setAttribute("aria-checked", "false");
  }
  if (supportsScreenShare) screenBtn.hidden = false;

  subEl.textContent = activeGuide.sub;
  if (giveLink) giveLink.href = activeGuide.giveUrl || "https://pollux.izzianity27.org/give";
  greetingEl.textContent = activeGuide.greeting;
  for (const label of activeGuide.chips) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = label;
    chips.appendChild(btn);
  }

  function askConsent({ title, desc, cancelLabel, allowLabel }) {
    if (consentResolver) return Promise.resolve(false);
    consentTitle.textContent = title;
    consentDesc.textContent = desc;
    consentCancel.textContent = cancelLabel || "Not now";
    consentAllow.textContent = allowLabel || "Allow";
    const { promise, resolve } = Promise.withResolvers();
    consentResolver = resolve;
    consentDialog.showModal();
    return promise;
  }

  consentDialog.addEventListener("close", () => {
    const allowed = consentDialog.returnValue === "allow";
    consentDialog.returnValue = "";
    const resolve = consentResolver;
    consentResolver = null;
    if (resolve) resolve(allowed);
  });

  function stopVoice() {
    if ("speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
    voiceStopBtn.hidden = !liveTalkActive;
  }

  function stopLiveTalk() {
    liveTalkActive = false;
    micBtn.setAttribute("aria-pressed", "false");
    micBtn.classList.remove("listening");
    if (recognition) { try { recognition.stop(); } catch {} }
    stopVoice();
    syncLiveUi();
  }

  function startSpeechTurn() {
    if (!SpeechRec || !liveTalkActive || sendBtn.disabled) return;
    stopVoice();
    if (recognition) { try { recognition.stop(); } catch {} }
    recognition = new SpeechRec();
    recognition.lang = navigator.language || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    micBtn.classList.add("listening");
    micBtn.setAttribute("aria-pressed", "true");
    voiceStopBtn.hidden = false;
    liveStatus.textContent = "Listening live... speak your question";
    recognition.onresult = (event) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || "";
      if (transcript.trim()) sendQuestion(transcript);
    };
    recognition.onerror = () => {
      liveTalkActive = false;
      micBtn.setAttribute("aria-pressed", "false");
      micBtn.classList.remove("listening");
      voiceStopBtn.hidden = true;
      liveStatus.textContent = "Mic paused — tap mic to talk or type below";
    };
    recognition.onend = () => {
      micBtn.classList.remove("listening");
      if (liveMode && !sendBtn.disabled && !liveTalkActive) {
        syncLiveUi();
      }
    };
    try {
      recognition.start();
    } catch {
      liveTalkActive = false;
      micBtn.classList.remove("listening");
      micBtn.setAttribute("aria-pressed", "false");
    }
  }

  function speakText(text) {
    if (!liveMode || voiceMuted || !("speechSynthesis" in window) || !text) {
      if (liveTalkActive && isOpen()) startSpeechTurn();
      return;
    }
    stopVoice();
    try {
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.03;
      utter.onstart = () => { voiceStopBtn.hidden = false; };
      utter.onend = () => {
        voiceStopBtn.hidden = !liveTalkActive;
        if (liveTalkActive && isOpen()) startSpeechTurn();
      };
      utter.onerror = () => {
        voiceStopBtn.hidden = !liveTalkActive;
      };
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  function stopScreenShare() {
    if (screenStream) {
      for (const track of screenStream.getTracks()) {
        try { track.stop(); } catch {}
      }
      screenStream = null;
    }
    screenVideo.srcObject = null;
    screenBar.classList.remove("active");
    screenBtn.classList.remove("sharing");
    screenBtn.setAttribute("aria-pressed", "false");
  }

  async function startScreenShare() {
    if (!supportsScreenShare) return;
    if (screenStream) {
      stopScreenShare();
      return;
    }
    const ok = await askConsent({
      title: "Share your screen with Pollux?",
      desc: "Great for contributing code or debugging together! Your browser will ask which tab, window, or screen to share. Pollux only sends a single compressed snapshot when you ask a question—nothing is recorded in the background, and you can stop sharing anytime.",
      cancelLabel: "Cancel",
      allowLabel: "Choose Screen to Share",
    });
    if (!ok) return;
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 5 } },
        audio: false,
      });
      screenStream = stream;
      screenVideo.srcObject = stream;
      await screenVideo.play().catch(() => {});
      screenBar.classList.add("active");
      screenBtn.classList.add("sharing");
      screenBtn.setAttribute("aria-pressed", "true");
      const [track] = stream.getVideoTracks();
      if (track) track.addEventListener("ended", stopScreenShare, { once: true });
      if (!shadow.querySelector('[data-code-chip="1"]')) {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "chip";
        chip.dataset.codeChip = "1";
        chip.textContent = "Review the code on my screen";
        chips.prepend(chip);
      }
      addMessage("Screen sharing is active. Ask a question or tap 'Review the code on my screen' and I'll inspect the current snapshot with you.", false);
    } catch {
      stopScreenShare();
    }
  }

  function captureScreenFrame() {
    if (!screenStream || screenVideo.readyState < 2 || !screenVideo.videoWidth || !screenVideo.videoHeight) {
      return null;
    }
    const maxW = 1280;
    const scale = Math.min(1, maxW / screenVideo.videoWidth);
    const width = Math.max(1, Math.round(screenVideo.videoWidth * scale));
    const height = Math.max(1, Math.round(screenVideo.videoHeight * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(screenVideo, 0, 0, width, height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.78);
    const commaIdx = dataUrl.indexOf(",");
    if (commaIdx === -1) return null;
    return { mimeType: "image/jpeg", data: dataUrl.slice(commaIdx + 1) };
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
      liveTalkActive = false;
      stopVoice();
      if (recognition) { try { recognition.stop(); } catch {} }
    } else if (!liveTalkActive) {
      liveStatus.textContent = SpeechRec
        ? "Live Mode on: tap 🎙 to talk — Pollux will ask before listening"
        : "Live Mode on: streaming + voice";
    }
    if (!liveMode) {
      liveStatus.textContent = "Live Mode off: type to chat. Pollux never listens before you turn Live on, tap the mic, and allow it.";
    }
  }
  syncLiveUi();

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
      stopLiveTalk();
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


  function instantAnswer(question) {
    var q = " " + question.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
    function has() { for (var i = 0; i < arguments.length; i++) if (q.indexOf(arguments[i]) !== -1) return true; return false; }
    if (has("multi cloud", "multicloud", "architecture underneath", "how does the cloud")) {
      return "Think of it like one house with many doors, each room built by whoever does that job best. Cloudflare stands at the front doors so every site loads fast and safe, GitHub holds the open-source blueprints (Apache 2.0) and runs the tests, and Google/Firebase powers some of the interactive apps. izzie's own device answers through a tunnel for the lab and agents, and when it sleeps those doors rest honestly instead of breaking. If one cloud naps, the others keep the lights on — and every door stays free. Ask me about any single door and I will walk you through it.";
    }
    if (has("whole ecosystem", "ecosystem fit", "how does everything fit", "all the sites", "fifteen doors", "15 doors")) {
      return "izzi.casa is the front porch: one house, fifteen free doors, and each site keeps its own identity instead of being blended into one. Help is plain-words food, housing, crisis and jobs help; Give Direct sends charity straight to St. Jude, Sober Living America and Ronald McDonald House; WarZ is the free location game; music, portal, world, pillars, covenant, lab and agents each do their own job. Underneath, Cloudflare, GitHub and Google share the work so no single company can lock the doors. Tap any door on izzi.casa, or ask me what one of them does.";
    }
    if (has("keep lights", "where does my gift", "where does the money", "charity vs", "give direct")) {
      return "Two separate doors, never mixed. Give Direct charity buttons pay St. Jude, Sober Living America and Ronald McDonald House directly — that money never passes through izzie. The keep-lights door is different: small voluntary support for the site costs themselves, clearly labeled, and never required. The message is never sold and every guide stays free.";
    }
    if (has("how do i play warz", "play warz", "gps asked", "when is my gps", "locate me")) {
      return "WarZ is free: join with a callsign, tap Locate me only when you are ready, and claim the spoils drops near you. Your GPS is never asked for before that tap and your browser permission, and costumes are optional extras — playing costs nothing. If no other players are nearby, solo rivals appear so the game still works.";
    }
    if (has("food or housing", "help near me", "find food", "find housing", "crisis")) {
      return "On the Help doorway, tap Use my location and allow it only if you want nearby results — a ZIP code works too, and nothing is asked before your tap. You will see food, housing, jobs and crisis resources in plain words, all free. In crisis right now, call or text 988 any time; for local help with food, housing or bills, dial 2-1-1.";
    }
    if (has("resting sometimes", "why is it resting", "what is the lab", "what do the agents do", "agents gateway")) {
      return "The lab and the agents live on izzie's own device, reached through a Cloudflare tunnel. When the device sleeps, a resting page answers instead — resting is honest, not broken, and it wakes back up on its own. Faith over Fear, Love over doubt, Sobriety over Addiction. Ask Pollux works even while those doors rest, so ask me anything about them.";
    }
    if (has("calendar 0 8", "calendar 0-8", "iz calendar", "day 0")) {
      return "The iZ Calendar counts 0 to 8: day 0 is iZ.day, kept invisible and not counted, then visible days 1 to 6 (Monday to Saturday), 7 is Rest Day and 8 is Sunday, the Holy Day — an eight-day week, never nine. The year runs 11 months of 32 days, with iZzuary in place of January and February.";
    }
    if (has("soil lab", "earthworms to ai", "earthworm")) {
      return "Earthworms to AI is the main house idea: the smallest unseen workers hold the ground together, and the same care scales up to AI that helps people. In the Soil Lab you move four sliders — moisture, temperature, C:N ratio and pH — and watch vitality and carbon scores change right in your browser. Nothing to install and nothing to pay.";
    }
    if (has("how does this site work", "how does this page work", "how does this portal work", "how does this help page work", "what is this site", "what is on izzianity27", "how does it work")) {
      return activeGuide.greeting.replace(/^Hi! I'm Pollux\. ?/, "");
    }
    return "";
  }

  async function sendQuestion(question) {
    const clean = question.trim();
    if (!clean || sendBtn.disabled) return;
    stopVoice();
    addMessage(clean, true);
    input.value = "";
    sendBtn.disabled = true;
    const screenImage = captureScreenFrame();
    // Instant local answer for the common guide questions: visible in
    // well under a second, no network wait, no Gemini quota spent.
    const local = screenImage ? "" : instantAnswer(clean);
    if (local) {
      const localMsg = addMessage(local, false);
      log.scrollTop = log.scrollHeight;
      history.push({ role: "user", text: clean }, { role: "model", text: local });
      speakText(local);
      sendBtn.disabled = false;
      input.focus();
      return;
    }
    const thinking = addMessage(
      screenImage
        ? "Pollux is looking at your shared screen..."
        : "Pollux is thinking...",
      false
    );
    log.scrollTop = log.scrollHeight;
    // Never a silent wait: dots tick immediately, words reassure if slow.
    const startedAt = Date.now();
    let dots = 0;
    const ticker = setInterval(() => {
      dots = (dots + 1) % 4;
      const waited = Date.now() - startedAt;
      thinking.textContent = (waited > 4000
        ? "Pollux is still thinking — almost there"
        : "Pollux is thinking") + ".".repeat(dots || 3);
      log.scrollTop = log.scrollHeight;
    }, 450);
    async function attempt(useStream) {
      const res = await fetch(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: clean,
          history: history.slice(-6),
          pageUrl: location.href,
          liveContext: liveMode ? getLiveContext() : "",
          stream: useStream,
          ...(screenImage ? { screenImage } : {}),
        }),
      });
      const contentType = res.headers.get("content-type") || "";
      if (res.ok && contentType.includes("text/event-stream") && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let fullReply = "";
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
                  if (!fullReply) clearInterval(ticker);
                  fullReply += evt.text;
                  thinking.textContent = fullReply;
                  log.scrollTop = log.scrollHeight;
                }
              } catch {}
            }
          }
        }
        if (!fullReply.trim()) throw new Error("empty-stream");
        return fullReply.trim();
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const err = new Error(data.error || "Pollux is resting for a moment. Please try again shortly.");
        err.status = res.status;
        throw err;
      }
      return data.reply || "I'm here to help—could you rephrase that?";
    }
    try {
      let reply;
      try {
        // Always stream: first words appear as soon as Gemini starts,
        // not after the whole answer is finished.
        reply = await attempt(true);
      } catch (firstErr) {
        // One quiet retry (upstream 429s are brief) before any error shows.
        thinking.textContent = "Pollux is still thinking — one more try...";
        await new Promise((resolve) => setTimeout(resolve, 700));
        reply = await attempt(false);
      }
      clearInterval(ticker);
      thinking.textContent = reply;
      history.push({ role: "user", text: clean }, { role: "model", text: reply });
      speakText(reply);
    } catch (err) {
      clearInterval(ticker);
      thinking.textContent = (err && err.message && err.message !== "empty-stream")
        ? err.message
        : "Couldn't reach Pollux right now. Check your connection and try again.";
    } finally {
      clearInterval(ticker);
      sendBtn.disabled = false;
      input.focus();
    }
  }

  liveSwitch.addEventListener("change", syncLiveUi);
  voiceMuteBtn.addEventListener("click", () => {
    voiceMuted = !voiceMuted;
    voiceMuteBtn.textContent = voiceMuted ? "Voice: Muted" : "Voice: On";
    voiceMuteBtn.setAttribute("aria-pressed", String(voiceMuted));
    if (voiceMuted) stopVoice();
  });
  voiceStopBtn.addEventListener("click", stopLiveTalk);
  screenBtn.addEventListener("click", startScreenShare);
  screenStopBtn.addEventListener("click", stopScreenShare);
  if (SpeechRec) {
    micBtn.addEventListener("click", async () => {
      if (sendBtn.disabled) return;
      if (liveTalkActive) {
        stopLiveTalk();
        return;
      }
      if (!micConsentGranted) {
        const ok = await askConsent({
          title: "Turn on microphone for Live Talk?",
          desc: "Pollux uses your browser's speech recognition so you can talk naturally and hear spoken plain-English replies. Your voice is never stored or sold, and you can tap Stop talk anytime.",
          cancelLabel: "Not now",
          allowLabel: "Allow Microphone",
        });
        if (!ok) return;
        micConsentGranted = true;
      }
      liveTalkActive = true;
      startSpeechTurn();
    });
  }

  fab.addEventListener("click", () => setOpen(!isOpen()));
  closeBtn.addEventListener("click", () => setOpen(false));
  shadow.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !consentDialog.open && isOpen()) setOpen(false);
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

const CHAT_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Ask Pollux — izzianity27</title>
<meta name="description" content="Ask Pollux, the friendly plain-words guide to izzianity27. Free to use, no sign-up.">
<style>
  * { box-sizing: border-box; }
  body { margin:0; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background:#0a0d14; color:#f3f4f6; }
  main { max-width:720px; margin:0 auto; padding:28px 18px 40px; }
  h1 { color:#f5b942; margin:0 0 6px; font-size:2rem; }
  p.lede { color:#cbd5e1; line-height:1.55; margin:0 0 18px; }
  #log { display:flex; flex-direction:column; gap:10px; min-height:220px; margin-bottom:14px; }
  .msg { padding:12px 14px; border-radius:14px; line-height:1.55; white-space:pre-wrap; word-wrap:break-word; max-width:92%; }
  .you { align-self:flex-end; background:#f5b942; color:#111827; }
  .pollux { align-self:flex-start; background:#151b29; border:1px solid #2a3348; }
  form { display:flex; gap:8px; }
  input { flex:1; padding:14px; border-radius:12px; border:1px solid #2a3348; background:#111827; color:#f3f4f6; font-size:1rem; }
  button { padding:14px 20px; border:0; border-radius:12px; background:#f5b942; color:#111827; font-weight:700; font-size:1rem; cursor:pointer; }
  button:disabled { opacity:.55; cursor:wait; }
  nav { margin-top:22px; display:flex; flex-wrap:wrap; gap:10px; }
  nav a { color:#f5b942; text-decoration:none; border:1px solid #2a3348; border-radius:999px; padding:9px 14px; }
  nav a:hover, nav a:focus { border-color:#f5b942; }
  .note { color:#94a3b8; font-size:.9rem; margin-top:16px; line-height:1.5; }
</style>
</head>
<body>
<main>
  <h1>∆ Ask Pollux</h1>
  <p class="lede">Hello, friend. I am Pollux, your friendly guide in plain words. Ask me about izzianity27, finding help, or anything on these sites. It is free, and you do not need to sign up.</p>
  <div id="log" aria-live="polite">
    <div class="msg pollux">You are not alone. What would you like to know?</div>
  </div>
  <form id="ask">
    <input id="q" type="text" maxlength="1000" placeholder="Type your question here" autocomplete="off" aria-label="Your question">
    <button id="send" type="submit">Ask</button>
  </form>
  <nav>
    <a href="https://help.izzianity27.org">Find help</a>
    <a href="https://izzianity27.org/give">Give</a>
    <a href="https://izzianity27.org">Main site</a>
  </nav>
  <p class="note">If you are in crisis, call or text 988 any time. For local help with food, housing, or bills, dial 2-1-1.</p>
</main>
<script>
  var log = document.getElementById("log");
  var form = document.getElementById("ask");
  var input = document.getElementById("q");
  var send = document.getElementById("send");
  var history = [];
  function add(text, mine) {
    var div = document.createElement("div");
    div.className = "msg " + (mine ? "you" : "pollux");
    div.textContent = text;
    log.appendChild(div);
    div.scrollIntoView({ behavior: "smooth", block: "end" });
    return div;
  }
  function instantAnswer(question) {
    var q = " " + question.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
    if (q.indexOf("multi cloud") !== -1 || q.indexOf("multicloud") !== -1) {
      return "Think of it like one house with many doors, each room built by whoever does that job best. Cloudflare stands at the front doors so every site loads fast and safe, GitHub holds the open-source blueprints and runs the tests, and Google/Firebase powers some interactive apps. If one cloud naps, the others keep the lights on — and every door stays free.";
    }
    if (q.indexOf("whole ecosystem") !== -1 || q.indexOf("how does this site work") !== -1 || q.indexOf("what is izzianity27") !== -1) {
      return "izzi.casa is the front porch: one house, fifteen free doors, each site keeping its own identity. Help is plain-words food, housing, crisis and jobs help; Give Direct sends charity straight to the charities; WarZ is the free location game; and music, portal, world, pillars, covenant, lab and agents each do their own job. Ask me what any door does.";
    }
    return "";
  }
  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var question = input.value.trim();
    if (!question || send.disabled) return;
    add(question, true);
    input.value = "";
    send.disabled = true;
    var local = instantAnswer(question);
    if (local) {
      add(local, false);
      history.push({ role: "user", text: question }, { role: "model", text: local });
      send.disabled = false;
      input.focus();
      return;
    }
    var thinking = add("Pollux is thinking...", false);
    var startedAt = Date.now();
    var dots = 0;
    var ticker = setInterval(function () {
      dots = (dots + 1) % 4;
      thinking.textContent = (Date.now() - startedAt > 4000 ? "Pollux is still thinking — almost there" : "Pollux is thinking") + ".".repeat(dots || 3);
    }, 450);
    function attempt(useStream) {
      return fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: question, history: history.slice(-6), pageUrl: location.href, stream: useStream })
      }).then(function (res) {
        var ct = res.headers.get("content-type") || "";
        if (res.ok && ct.indexOf("text/event-stream") !== -1 && res.body) {
          var reader = res.body.getReader();
          var decoder = new TextDecoder();
          var buffer = "";
          var full = "";
          function pump() {
            return reader.read().then(function (chunk) {
              if (chunk.done) {
                if (!full.trim()) throw new Error("empty");
                return full.trim();
              }
              buffer += decoder.decode(chunk.value, { stream: true });
              var frames = buffer.split("\\n\\n");
              buffer = frames.pop() || "";
              frames.forEach(function (frame) {
                frame.split("\\n").forEach(function (line) {
                  if (line.indexOf("data:") !== 0) return;
                  try {
                    var evt = JSON.parse(line.slice(5).trim());
                    if (evt.text) { clearInterval(ticker); full += evt.text; thinking.textContent = full; }
                  } catch (err) {}
                });
              });
              return pump();
            });
          }
          return pump();
        }
        return res.json().catch(function () { return {}; }).then(function (data) {
          if (!res.ok) throw new Error(data.error || "Pollux is resting for a moment. Please try again shortly.");
          return data.reply || "I am here to help. Could you ask that another way?";
        });
      });
    }
    attempt(true).catch(function () {
      thinking.textContent = "Pollux is still thinking — one more try...";
      return new Promise(function (resolve) { setTimeout(resolve, 700); }).then(function () { return attempt(false); });
    }).then(function (reply) {
      clearInterval(ticker);
      thinking.textContent = reply;
      history.push({ role: "user", text: question }, { role: "model", text: reply });
    }).catch(function (err) {
      clearInterval(ticker);
      thinking.textContent = (err && err.message && err.message !== "empty") ? err.message : "Could not reach Pollux right now. Check your connection and try again.";
    }).finally(function () {
      clearInterval(ticker);
      send.disabled = false;
      input.focus();
    });
  });
</script>
</body>
</html>`;


export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();
    const origin = request.headers.get("Origin") || "";

    if (pathname === "/" && (method === "GET" || method === "HEAD")) {
      const accept = request.headers.get("Accept") || "";
      if (accept.includes("text/html")) {
        return new Response(method === "HEAD" ? null : CHAT_HTML, {
          status: 200,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
            Vary: "Accept",
          },
        });
      }
      const payload = {
        status: "ok",
        service: "izzianity27-pollux",
        pipeline: "pipeline://TRU3 -&- PUR3",
        endpoints: ["/", "/health", "/api/chat", "/widget.js", "/give"],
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

    if (pathname === "/health" && (method === "GET" || method === "HEAD")) {
      const payload = {
        status: "ok",
        service: "izzianity27-pollux",
        runtime: "cloudflare-workers",
        model: GEMINI_MODEL,
        author: "izzie",
        giveUrl: "https://pollux.izzianity27.org/give",
        geminiConfigured: Boolean((env?.GEMINI_API_KEY || "").trim()),
        endpoints: ["/", "/health", "/api/chat", "/widget.js", "/give"],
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

    if (pathname === "/give" && (method === "GET" || method === "HEAD")) {
      return new Response(null, {
        status: 302,
        headers: {
          Location: "https://izzianity27.org/give",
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
      if (!origin || !ALLOWED_ORIGINS.has(origin)) {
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
      let screenPart = null;
      if (body?.screenImage && typeof body.screenImage === "object") {
        const mimeType = typeof body.screenImage.mimeType === "string" ? body.screenImage.mimeType.trim() : "";
        const rawData = typeof body.screenImage.data === "string" ? body.screenImage.data.trim() : "";
        if (!ALLOWED_IMAGE_TYPES.has(mimeType) || !rawData || rawData.length > MAX_SCREEN_IMAGE_B64_CHARS || !/^[A-Za-z0-9+/=]+$/.test(rawData)) {
          return jsonResponse({ error: "Invalid screen snapshot payload." }, 400, corsHeaders(origin));
        }
        screenPart = { inlineData: { mimeType, data: rawData } };
      }
      const screenHint = screenPart ? "\n[Visitor shared a screen snapshot to contribute code or debug.]" : "";
      const userParts = [{ text: `${message}${pageHint}${liveHint}${screenHint}` }];
      if (screenPart) userParts.push(screenPart);
      contents.push({ role: "user", parts: userParts });

      const wantStream = body?.stream === true || pathname === "/api/chat/stream";
      const cacheable = !screenPart && !(Array.isArray(body.history) && body.history.length) && !(typeof body?.liveContext === "string" && body.liveContext.trim());
      const cacheKey = cacheable ? answerCacheKey(message, typeof body?.pageUrl === "string" ? body.pageUrl : origin) : "";
      const cachedReply = cacheKey ? getCachedAnswer(cacheKey) : "";
      if (cachedReply) {
        if (wantStream) {
          return new Response(
            `data: ${JSON.stringify({ text: cachedReply })}\n\ndata: ${JSON.stringify({ done: true, model: GEMINI_MODEL, cached: true, remainingRequests: rate.remaining })}\n\n`,
            { status: 200, headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...corsHeaders(origin) } }
          );
        }
        return jsonResponse({ reply: cachedReply, model: GEMINI_MODEL, cached: true, remainingRequests: rate.remaining }, 200, corsHeaders(origin));
      }
      const geminiMethod = wantStream ? "streamGenerateContent?alt=sse" : "generateContent";
      const geminiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:${geminiMethod}`;
      // Gemini answers most asks in ~1s but intermittently returns 429;
      // retry briefly server-side so visitors never see a dead end.
      let geminiRes = null;
      let lastErr = null;
      for (let attemptNo = 0; attemptNo < 3; attemptNo++) {
        if (attemptNo > 0) await new Promise((resolve) => setTimeout(resolve, attemptNo === 1 ? 350 : 900));
        try {
          geminiRes = await fetch(geminiUrl, {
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
                maxOutputTokens: screenPart ? 700 : 320,
              },
            }),
            signal: AbortSignal.timeout(12_000),
          });
        } catch (err) {
          lastErr = err;
          geminiRes = null;
          continue;
        }
        if (geminiRes.ok) break;
        const retryable = [429, 500, 502, 503, 504].includes(geminiRes.status);
        if (!retryable || attemptNo === 2) break;
        try { await geminiRes.body?.cancel(); } catch {}
        geminiRes = null;
      }
      if (!geminiRes) {
        const isTimeout = lastErr?.name === "TimeoutError" || lastErr?.name === "AbortError";
        return jsonResponse(
          { error: isTimeout ? "Pollux timed out waiting for Gemini." : "Pollux could not reach Gemini right now." },
          isTimeout ? 504 : 502,
          corsHeaders(origin)
        );
      }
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
        let streamedReply = "";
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
                      streamedReply += chunkText;
                      controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: chunkText })}\n\n`));
                    }
                  } catch {}
                }
              }
              if (cacheKey && streamedReply.trim()) setCachedAnswer(cacheKey, streamedReply.trim());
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

      if (cacheKey) setCachedAnswer(cacheKey, reply);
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

    return jsonResponse({ error: "Not found", endpoints: ["/", "/health", "/api/chat", "/widget.js", "/give"] }, 404);
  },
};
