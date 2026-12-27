#!/usr/bin/env node
/**
 * izzianity27 — Local Soil & Mirror Agent Server + Cloudflare Tunnel
 *
 * Serves site/ + /api/health + /api/soil-score + /api/mirrors on 127.0.0.1:4174
 * and exposes it via Cloudflare Tunnel:
 *   - Permanent named tunnel (`https://agents.izzianity27.org`) when CLOUDFLARE_TUNNEL_TOKEN is set
 *     (provisioned by terraform/cloudflare/main.tf)
 *   - Quick `trycloudflare.com` tunnel automatically when no token is provided
 *   - Pass `--serve-only` to run the local server without starting cloudflared
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const SITE_DIR = path.resolve(ROOT, "site");
const WEIGHTS_PATH = path.join(SITE_DIR, "soil-model-weights.json");
const TUNNEL_URL_FILE = path.join(__dirname, "tunnel-url.txt");
const PORT = Number(process.env.PORT || 4174);
const HOST = "127.0.0.1";
const TOKEN_FILE = path.join(ROOT, ".cloudflared-tunnel-token");
const SERVE_ONLY = process.argv.includes("--serve-only");
const TUNNEL_TOKEN = (
  process.env.CLOUDFLARE_TUNNEL_TOKEN ||
  (fs.existsSync(TOKEN_FILE) ? fs.readFileSync(TOKEN_FILE, "utf8") : "")
).trim();

const MODEL_WEIGHTS = JSON.parse(fs.readFileSync(WEIGHTS_PATH, "utf8"));

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
};

const MIRRORS = [
  { name: "GitHub Pages", url: "https://2298741867.github.io/izzianity27-site/" },
  { name: "Cloudflare Pages", url: "https://izzianity27.pages.dev/" },
  { name: "Firebase Hosting", url: "https://izzianity27.web.app/" },
  { name: "Primary Domain", url: "https://izzianity27.org/" },
];

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const finiteOr = (v, fallback) => {
  if (v === null || v === undefined || v === "" || typeof v === "boolean") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const sigmoid = (x) => 1 / (1 + Math.exp(-Math.max(-20, Math.min(20, x))));

function inferSoilHealth({ moisture, temp, cn, ph }) {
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
  return {
    model: MODEL_WEIGHTS.model,
    engine: "local-tunnel-agent-tf-weights",
    inputs: { moisture_pct: m, temp_f: t, cn_ratio: c, ph: p },
    vitalityScore: Math.round(vec[0] * 100),
    carbonOutlook: Math.round(vec[1] * 100),
  };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

function resolveSiteFile(siteDir, decodedPath) {
  const rel = decodedPath === "/" ? "index.html" : decodedPath.replace(/^\/+/, "");
  const candidates = [rel];
  if (!path.extname(rel)) {
    candidates.push(`${rel}.html`, path.join(rel, "index.html"));
  }
  for (const candidate of candidates) {
    const target = path.resolve(siteDir, candidate);
    const insideSite = target === siteDir || target.startsWith(siteDir + path.sep);
    if (!insideSite) continue;
    if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;
  }
  return null;
}

export function createTunnelServer({
  siteDir = SITE_DIR,
  startedAt = Date.now(),
  getTunnelUrl = () => null,
} = {}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
      const pathname = url.pathname;

      if (pathname === "/api/health") {
        return sendJson(res, 200, {
          status: "ok",
          agent: "izzianity27-local-tunnel-agent",
          author: "izzie",
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          tunnelUrl: getTunnelUrl(),
          model: MODEL_WEIGHTS.model,
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === "/api/soil-score") {
        return sendJson(
          res,
          200,
          inferSoilHealth({
            moisture: url.searchParams.get("moisture") ?? 75,
            temp: url.searchParams.get("temp") ?? 67,
            cn: url.searchParams.get("cn") ?? 30,
            ph: url.searchParams.get("ph") ?? 6.8,
          })
        );
      }

      if (pathname === "/api/mirrors") {
        const mirrors = await Promise.all(
          MIRRORS.map(async (m) => {
            const started = Date.now();
            try {
              const r = await fetch(m.url, {
                method: "HEAD",
                redirect: "follow",
                signal: AbortSignal.timeout(10_000),
              });
              return { ...m, ok: r.ok, status: r.status, latencyMs: Date.now() - started };
            } catch (err) {
              return { ...m, ok: false, status: 0, error: err.message, latencyMs: Date.now() - started };
            }
          })
        );
        return sendJson(res, 200, { checkedAt: new Date().toISOString(), mirrors });
      }

      let decodedPath;
      try {
        decodedPath = decodeURIComponent(pathname);
      } catch {
        return sendJson(res, 400, { error: "Invalid URL encoding" });
      }
      const target = resolveSiteFile(siteDir, decodedPath);
      if (!target) {
        return sendJson(res, 404, { error: "Not found" });
      }
      const ext = path.extname(target).toLowerCase();
      res.writeHead(200, {
        "Content-Type": MIME[ext] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
      });
      fs.createReadStream(target).pipe(res);
    } catch (err) {
      sendJson(res, 500, { error: err.message });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  let activeTunnelUrl = TUNNEL_TOKEN ? "https://agents.izzianity27.org" : null;
  let cloudflaredProc = null;
  const server = createTunnelServer({
    getTunnelUrl: () => activeTunnelUrl,
  });

  function startTunnel() {
    const args = TUNNEL_TOKEN
      ? ["tunnel", "--no-autoupdate", "run"]
      : ["tunnel", "--no-autoupdate", "--url", `http://${HOST}:${PORT}`];

    console.log(
      TUNNEL_TOKEN
        ? "[tunnel] Starting named Cloudflare Tunnel -> https://agents.izzianity27.org"
        : `[tunnel] Starting quick Cloudflare Tunnel for http://${HOST}:${PORT}`
    );

    const env = TUNNEL_TOKEN ? { ...process.env, TUNNEL_TOKEN } : process.env;
    cloudflaredProc = spawn("cloudflared", args, { stdio: ["ignore", "pipe", "pipe"], env });
    cloudflaredProc.on("error", (err) => {
      console.error(`[tunnel] Failed to spawn cloudflared: ${err.message}`);
    });
    const handleOutput = (chunk) => {
      const text = chunk.toString();
      const match = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
      if (match) {
        activeTunnelUrl = match[0];
        fs.writeFileSync(TUNNEL_URL_FILE, activeTunnelUrl + "\n", "utf8");
        console.log(`[tunnel] Live public URL: ${activeTunnelUrl}`);
      }
    };
    cloudflaredProc.stdout.on("data", handleOutput);
    cloudflaredProc.stderr.on("data", handleOutput);
    cloudflaredProc.on("exit", (code) => {
      console.log(`[tunnel] cloudflared exited with code ${code}`);
    });
  }

  server.listen(PORT, HOST, () => {
    console.log(`[izzianity27-agent] Listening on http://${HOST}:${PORT}`);
    if (!SERVE_ONLY) startTunnel();
  });

  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => {
      if (cloudflaredProc) cloudflaredProc.kill("SIGTERM");
      server.close(() => process.exit(0));
    });
  }
}
