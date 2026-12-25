#!/usr/bin/env node
/**
 * izzianity27 — Modular Local Multi-Agent Gateway (default port 8000)
 *
 * Routed via Cloudflare Tunnel: https://agents.izzianity27.org -> http://localhost:8000
 *
 * Built-in routes:
 *   GET  /health            - Gateway liveness, uptime, and registered agent routes
 *   GET  /agents            - Machine-readable catalog of plugged-in agent routes
 *   GET|POST /agents/soil   - Soil vitality & 500-year carbon outlook (TensorFlow weights)
 *   GET|POST /agents/covenant - Eight Original Pillars, mission & live mirror checks
 *
 * To plug in a new agent, add an entry to `createAgentRegistry()` below.
 */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const WEIGHTS_PATH = path.join(ROOT, "site", "soil-model-weights.json");
const MAX_BODY_BYTES = 256 * 1024;

const MODEL_WEIGHTS = JSON.parse(fs.readFileSync(WEIGHTS_PATH, "utf8"));

const EIGHT_PILLARS = [
  "Unity",
  "Production",
  "Peace",
  "Patience",
  "Principle",
  "Inspiration",
  "Influence",
  "Love",
];

const ECOSYSTEM_MIRRORS = [
  { name: "Covenant Hub", url: "https://covenant.izzianity27.org/" },
  { name: "iZ.WorlD Lab", url: "https://world.izzianity27.org/" },
  { name: "Covenant Portal", url: "https://portal.izzianity27.org/" },
  { name: "iZ-MuZic Studio", url: "https://music.izzianity27.org/" },
  { name: "Nine Pillars Mirror", url: "https://pillars.izzianity27.org/" },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const sigmoid = (x) => 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));
const finiteOr = (v, fallback) => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

export function inferSoilHealth({ moisture, temp, cn, ph } = {}) {
  const m = clamp(finiteOr(moisture, 75), 30, 100);
  const t = clamp(finiteOr(temp, 67), 40, 95);
  const c = clamp(finiteOr(cn, 30), 10, 60);
  const p = clamp(finiteOr(ph, 6.8), 4.5, 9.0);
  let vec = [(m - 30) / 70, (t - 40) / 55, (c - 10) / 50, (p - 4.5) / 4.5];
  for (const layer of MODEL_WEIGHTS.layers) {
    vec = layer.bias.map((b, j) => {
      let sum = b;
      for (let i = 0; i < vec.length; i++) sum += vec[i] * layer.kernel[i][j];
      return layer.activation === "relu" ? Math.max(0, sum) : sigmoid(sum);
    });
  }
  const vitalityScore = Math.round(vec[0] * 100);
  const carbonOutlook = Math.round(vec[1] * 100);
  let tip = "Conditions are ideal—harvest dark castings gently and bury small kitchen scraps.";
  if (m < 65) tip = "Mist bedding with unchlorinated water toward 70–80% moisture.";
  else if (m > 84) tip = "Mix in dry shredded cardboard or coconut coir to improve aeration.";
  else if (t < 55) tip = "Move the bin to a sheltered spot (55–77°F) to keep earthworms active.";
  else if (t > 80) tip = "Shade the bin and reduce nitrogen-heavy scraps to cool toward 65–75°F.";
  else if (c < 22) tip = "Add carbon-rich brown bedding to raise C:N toward 30:1.";
  else if (c > 40) tip = "Add small chopped vegetable scraps to energize soil microbes.";
  else if (p < 6.0) tip = "Dust crushed eggshells to lift pH near 6.5–7.2.";
  else if (p > 7.6) tip = "Fold in coffee grounds or leaf mold to soften pH.";

  return {
    agent: "soil",
    model: MODEL_WEIGHTS.model,
    inputs: { moisture_pct: m, temp_f: t, cn_ratio: c, ph: p },
    vitalityScore,
    carbonOutlook,
    status: vitalityScore >= 80 ? "THRIVING" : vitalityScore >= 55 ? "BALANCED" : "STRESSED",
    tip,
  };
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error("Payload too large");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      const err = new Error("JSON body must be a plain object");
      err.statusCode = 400;
      throw err;
    }
    return parsed;
  } catch (err) {
    if (err && err.statusCode === 400) throw err;
    const parseErr = new Error("Invalid JSON body");
    parseErr.statusCode = 400;
    throw parseErr;
  }
}

export function createAgentRegistry() {
  return {
    "/agents/soil": {
      name: "soil",
      methods: ["GET", "POST"],
      description: "Earthworm habitat vitality & 500-year carbon outlook inference",
      handler: async ({ url, body }) => {
        const params = {
          moisture: body.moisture ?? url.searchParams.get("moisture") ?? 75,
          temp: body.temp ?? url.searchParams.get("temp") ?? 67,
          cn: body.cn ?? url.searchParams.get("cn") ?? 30,
          ph: body.ph ?? url.searchParams.get("ph") ?? 6.8,
        };
        return { status: 200, payload: inferSoilHealth(params) };
      },
    },
    "/agents/covenant": {
      name: "covenant",
      methods: ["GET", "POST"],
      description: "izzianity27 Eight Original Pillars, First Mirroring mission, and ecosystem links",
      handler: async ({ url, body }) => {
        const checkMirrors = url.searchParams.get("check") === "1" || body.check === true;
        let mirrorChecks = undefined;
        if (checkMirrors) {
          mirrorChecks = await Promise.all(
            ECOSYSTEM_MIRRORS.map(async (m) => {
              const started = Date.now();
              try {
                const r = await fetch(m.url, {
                  method: "HEAD",
                  redirect: "manual",
                  signal: AbortSignal.timeout(10_000),
                });
                return { ...m, status: r.status, ok: r.status >= 200 && r.status < 400, latencyMs: Date.now() - started };
              } catch (err) {
                return { ...m, status: 0, ok: false, error: err.message, latencyMs: Date.now() - started };
              }
            })
          );
        }
        return {
          status: 200,
          payload: {
            agent: "covenant",
            organization: "izzianity27",
            author: "izzie",
            tagline: "Stewarding the Next 500 Years—From Earthworms to AI.",
            pillars: EIGHT_PILLARS,
            mirrors: mirrorChecks || ECOSYSTEM_MIRRORS,
            promptEcho: typeof body.prompt === "string" ? body.prompt.slice(0, 300) : undefined,
            timestamp: new Date().toISOString(),
          },
        };
      },
    },
  };
}

export function createAgentGatewayServer({ extraAgents = {} } = {}) {
  const startedAt = Date.now();
  const registry = { ...createAgentRegistry(), ...extraAgents };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = (req.method || "GET").toUpperCase();

      if (pathname === "/health" || pathname === "/api/health") {
        return sendJson(res, 200, {
          status: "ok",
          service: "izzianity27-agent-gateway",
          author: "izzie",
          routes: Object.keys(registry),
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === "/" || pathname === "/agents") {
        return sendJson(res, 200, {
          service: "izzianity27-agent-gateway",
          author: "izzie",
          health: "/health",
          agents: Object.entries(registry).map(([route, def]) => ({
            route,
            name: def.name,
            methods: def.methods,
            description: def.description,
          })),
        });
      }

      // Backwards-compatible alias for /api/soil-score
      const targetRoute = pathname === "/api/soil-score" ? "/agents/soil" : pathname;
      const agent = registry[targetRoute];
      if (!agent) {
        return sendJson(res, 404, { error: "Agent route not found", availableRoutes: Object.keys(registry) });
      }
      if (!agent.methods.includes(method)) {
        return sendJson(res, 405, { error: `Method ${method} not allowed`, allowed: agent.methods });
      }

      const body = method === "POST" || method === "PUT" ? await readJsonBody(req) : {};
      const result = await agent.handler({ req, url, body });
      return sendJson(res, result.status || 200, result.payload);
    } catch (err) {
      const status = err.statusCode || 500;
      return sendJson(res, status, { error: err.message || "Internal gateway error" });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.AGENT_GATEWAY_PORT || process.env.PORT || 8000);
  const server = createAgentGatewayServer();
  server.listen(port, host, () => {
    console.log(`[agent-gateway] Listening on http://${host}:${port} (routes: /health, /agents, /agents/soil, /agents/covenant)`);
  });
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => server.close(() => process.exit(0)));
  }
}
