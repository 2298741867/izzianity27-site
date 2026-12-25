import { MODEL_WEIGHTS } from "./weights.mjs";

const ALLOWED_ORIGINS = new Set([
  "https://izzianity27.org",
  "https://www.izzianity27.org",
  "https://covenant.izzianity27.org",
  "https://agents.izzianity27.org",
  "https://izzianity27.pages.dev",
  "https://izzianity27.web.app",
  "https://izzianity27.firebaseapp.com",
  "https://2298741867.github.io",
  "http://127.0.0.1:4174",
  "http://localhost:4174",
]);

const MIRRORS = [
  { name: "Primary Site (GoDaddy Airo)", url: "https://izzianity27.org/" },
  { name: "Covenant Domain", url: "https://covenant.izzianity27.org/" },
  { name: "Cloudflare Pages", url: "https://izzianity27.pages.dev/" },
  { name: "GitHub Pages", url: "https://2298741867.github.io/izzianity27-site/" },
  { name: "Firebase Hosting", url: "https://izzianity27.web.app/" },
];

const PILLARS = [
  "Unity",
  "Production",
  "Peace",
  "Patience",
  "Principle",
  "Inspiration",
  "Influence",
  "Love",
];

function isAllowedOrigin(origin) {
  return Boolean(origin && (ALLOWED_ORIGINS.has(origin) || origin.endsWith(".izzianity27.pages.dev")));
}

function corsHeaders(req, includeJsonContentType = true) {
  const origin = req.headers.get("Origin");
  const headers = {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Cache-Control": "no-store",
  };
  if (includeJsonContentType) {
    headers["Content-Type"] = "application/json; charset=utf-8";
  }
  if (isAllowedOrigin(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Vary"] = "Origin";
    headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
  }
  return headers;
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finiteOr(value, fallback) {
  if (value === null || value === undefined || value === "" || typeof value === "boolean") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function sigmoid(x) {
  return 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
}

function inferSoilHealth({ moisture, temp, cn, ph }) {
  const m = clamp(finiteOr(moisture, 75), 30, 100);
  const t = clamp(finiteOr(temp, 67), 40, 95);
  const c = clamp(finiteOr(cn, 30), 10, 60);
  const p = clamp(finiteOr(ph, 6.8), 4.5, 9.0);

  let vec = [(m - 30) / 70, (t - 40) / 55, (c - 10) / 50, (p - 4.5) / 4.5];
  for (const layer of MODEL_WEIGHTS.layers) {
    const next = layer.bias.map((b, j) => {
      let sum = b;
      for (let i = 0; i < vec.length; i++) sum += vec[i] * layer.kernel[i][j];
      return layer.activation === "relu" ? Math.max(0, sum) : sigmoid(sum);
    });
    vec = next;
  }

  const vitalityScore = Math.round(vec[0] * 100);
  const carbonOutlook = Math.round(vec[1] * 100);

  const tips = [];
  if (m < 65) tips.push("Mist bedding with unchlorinated water until it feels like a wrung-out sponge (70–80%).");
  else if (m > 84) tips.push("Mix in dry shredded cardboard or coconut coir to prevent anaerobic pockets.");
  if (t < 55) tips.push("Move the bin to a sheltered spot (55–77°F) so earthworms stay active.");
  else if (t > 80) tips.push("Shade the bin and reduce nitrogen-heavy scraps to cool bedding toward 65–75°F.");
  if (c < 22) tips.push("Add brown carbon bedding (shredded cardboard, dry leaves) to raise C:N toward 30:1.");
  else if (c > 40) tips.push("Add small amounts of chopped vegetable scraps or coffee grounds to energize microbes.");
  if (p < 6.0) tips.push("Dust a tablespoon of crushed eggshells or agricultural lime to lift pH near 6.5–7.2.");
  else if (p > 7.6) tips.push("Fold in mild acidic inputs like used coffee grounds and leaf mold to soften pH.");

  const status =
    vitalityScore >= 80
      ? "Thriving Worm Habitat"
      : vitalityScore >= 55
        ? "Balanced — Minor Tune-Up Needed"
        : "Stressed Bin — Adjust Bedding Today";

  return {
    model: MODEL_WEIGHTS.model,
    engine: "cloudflare-edge-tf-weights",
    inputs: { moisture_pct: m, temp_f: t, cn_ratio: c, ph: p },
    vitalityScore,
    carbonOutlook,
    status,
    nextStep: tips[0] || "Conditions are ideal—harvest dark castings gently and keep feeding small buried scraps.",
    allSteps: tips.length ? tips : ["Keep maintaining steady moisture (70–80%) and balanced brown-to-green scraps."],
  };
}

function answerStewardQuestion(message) {
  const q = String(message || "").trim().toLowerCase();
  if (!q) {
    return {
      reply:
        "Welcome to the izzianity27 Edge Stewardship Agent (authored by izzie). Ask about earthworm bins, the Eight Original Pillars, First Mirroring, or send moisture/temp/C:N/pH readings for a TensorFlow soil score.",
      nextStep: "Download the free 1-page Earthworm Starter Guide or test your bin readings in the Soil Lab.",
    };
  }
  if (q.includes("pillar") || q.includes("covenant") || q.includes("izzie")) {
    return {
      reply: `izzianity27 is a non-profit covenant authored by izzie (always lowercase as a vow of humility), grounded in Eight Original Pillars: ${PILLARS.join(", ")}.`,
      nextStep: "Fork the open repository and mirror it freely without paywalls or alteration of core principles.",
    };
  }
  if (q.includes("hour") || q.includes("pacific") || q.includes("schedule") || q.includes("meet")) {
    return {
      reply:
        "Cross-Pacific Steward Office Hours (Primary: PT) run Tue & Thu 6:00–9:00 PM PT (Wed & Fri 10:00 AM–1:00 PM UTC+8 China/Taiwan, 11:00 AM–2:00 PM UTC+9 Japan/S. Korea), Wed 10:00 AM–2:00 PM PT, and Sat 5:00–8:00 PM PT (Sun 9:00 AM–12:00 PM UTC+8, 10:00 AM–1:00 PM UTC+9). Mon, Fri & Sun remain open 24/7 for async inquiries and guides.",
      nextStep: "Join the next circle or grab the 24/7 multilingual Earthworm Starter Guides (EN, ES, JA, KO, ZH).",
    };
  }
  if (q.includes("worm") || q.includes("soil") || q.includes("compost") || q.includes("bin")) {
    return {
      reply:
        "Healthy apartment worm bins thrive around 70–80% moisture (wrung-out sponge), 55–77°F, a 30:1 carbon-to-nitrogen ratio, and pH 6.0–7.5. Avoid meat, dairy, and citrus.",
      nextStep: "Use the Soil & Vermiculture Vitality Predictor on the page to score your bin with our TensorFlow model.",
    };
  }
  return {
    reply:
      "izzianity27 unites humans, ethical AIs, and grassroots soil stewards to extend Mother Earth's flourishing by 500+ years through open mirrors and living soil.",
    nextStep: "Start a small repurposed-bucket worm bin this week and mirror the open guides across your community.",
  };
}

export default {
  async fetch(request) {
    const origin = request.headers.get("Origin");
    if (origin && !isAllowedOrigin(origin)) {
      return new Response(JSON.stringify({ error: "Origin not allowed by CORS policy" }), {
        status: 403,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "X-Content-Type-Options": "nosniff",
          Vary: "Origin",
        },
      });
    }
    const headers = corsHeaders(request);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request, false) });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";

    if (pathname === "/" || pathname === "/api/health") {
      return new Response(
        JSON.stringify({
          status: "ok",
          agent: "izzianity27-edge-agent",
          organization: "izzianity27",
          author: "izzie",
          mission: "Stewarding the Next 500 Years—From Earthworms to AI.",
          model: MODEL_WEIGHTS.model,
          tunnelEndpoint: "https://agents.izzianity27.org",
          endpoints: ["/api/health", "/api/mirrors", "/api/soil-score", "/api/agent"],
          timestamp: new Date().toISOString(),
        }),
        { status: 200, headers }
      );
    }

    if (pathname === "/api/mirrors") {
      const checks = await Promise.all(
        MIRRORS.map(async (m) => {
          const started = Date.now();
          try {
            const res = await fetch(m.url, {
              method: "HEAD",
              redirect: "follow",
              signal: AbortSignal.timeout(10_000),
            });
            return {
              name: m.name,
              url: m.url,
              ok: res.ok,
              status: res.status,
              latencyMs: Date.now() - started,
            };
          } catch (err) {
            return {
              name: m.name,
              url: m.url,
              ok: false,
              status: 0,
              error: err.message,
              latencyMs: Date.now() - started,
            };
          }
        })
      );
      return new Response(
        JSON.stringify({
          checkedAt: new Date().toISOString(),
          healthyCount: checks.filter((c) => c.ok).length,
          totalCount: checks.length,
          mirrors: checks,
        }),
        { status: 200, headers }
      );
    }

    if (pathname === "/api/soil-score") {
      let input = {};
      if (request.method === "POST") {
        try {
          input = await request.json();
        } catch {
          return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400, headers });
        }
        if (!isPlainObject(input)) {
          return new Response(JSON.stringify({ error: "JSON body must be a plain object" }), { status: 400, headers });
        }
      } else {
        input = {
          moisture: url.searchParams.get("moisture") ?? 75,
          temp: url.searchParams.get("temp") ?? 67,
          cn: url.searchParams.get("cn") ?? 30,
          ph: url.searchParams.get("ph") ?? 6.8,
        };
      }
      return new Response(JSON.stringify(inferSoilHealth(input)), { status: 200, headers });
    }

    if (pathname === "/api/agent" && request.method === "POST") {
      let body = {};
      try {
        body = await request.json();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid JSON body" }), { status: 400, headers });
      }
      if (!isPlainObject(body)) {
        return new Response(JSON.stringify({ error: "JSON body must be a plain object" }), { status: 400, headers });
      }
      const response = answerStewardQuestion(body.message);
      const soil =
        body.moisture !== undefined || body.temp !== undefined
          ? inferSoilHealth(body)
          : undefined;
      return new Response(
        JSON.stringify({
          agent: "izzianity27-edge-agent",
          ...response,
          ...(soil ? { soil } : {}),
          timestamp: new Date().toISOString(),
        }),
        { status: 200, headers }
      );
    }

    return new Response(JSON.stringify({ error: "Not found", path: pathname }), {
      status: 404,
      headers,
    });
  },
};
