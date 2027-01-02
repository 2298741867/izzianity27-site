// blockchain-rpc-proxy — read-only Polygon Amoy JSON-RPC proxy.
// UTC lives on Amoy testnet (chain 80002), no dollar value, not mainnet.
// Safety: method allowlist only; signing/sending/admin/debug/trace rejected.
// No API keys. Public upstream RPCs with fallback. KV short-cache for
// chain-id / net_version only (balances and calls are never cached stale).

export const ALLOWED_METHODS = new Set([
  "eth_chainId",
  "eth_blockNumber",
  "eth_call",
  "eth_getBalance",
  "eth_getTransactionReceipt",
  "eth_getTransactionByHash",
  "net_version",
]);

export const ALLOWED_ORIGINS = new Set([
  "https://izzianity27.org",
  "https://www.izzianity27.org",
  "https://izzi.casa",
  "https://www.izzi.casa",
  "https://help.izzianity27.org",
  "https://federated.izzianity27.org",
  "https://federated-ai-rewards-covenant-28.ai.studio",
]);

const UPSTREAMS = [
  "https://rpc-amoy.polygon.technology",
  "https://polygon-amoy.drpc.org",
  "https://rpc.ankr.com/polygon_amoy",
];
const MAX_BODY = 32 * 1024;
const MAX_BATCH = 10;
const TIMEOUT_MS = 8000;
const CACHEABLE = new Set(["eth_chainId", "net_version"]);

function headers(origin) {
  const h = {
    "content-type": "application/json; charset=utf-8",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    h["access-control-allow-origin"] = origin;
    h["vary"] = "Origin";
    h["access-control-allow-methods"] = "GET, POST, OPTIONS";
    h["access-control-allow-headers"] = "Content-Type";
    h["access-control-max-age"] = "86400";
  }
  return h;
}
const json = (origin, status, body) =>
  new Response(JSON.stringify(body), { status, headers: headers(origin) });
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function upstreamCall(payload) {
  let lastErr;
  for (const url of UPSTREAMS) {
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!r.ok) throw new Error(`upstream ${r.status}`);
      return await r.json();
    } catch (e) { lastErr = e; }
  }
  throw lastErr || new Error("all upstreams failed");
}

async function handleOne(env, req) {
  if (!req || typeof req !== "object" || Array.isArray(req) || typeof req.method !== "string")
    return rpcError(req?.id, -32600, "Invalid request");
  if (!ALLOWED_METHODS.has(req.method))
    return rpcError(req.id, -32601, `Method not allowed on this read-only proxy: ${req.method}`);
  const payload = { jsonrpc: "2.0", id: req.id ?? 1, method: req.method, params: Array.isArray(req.params) ? req.params : [] };
  if (env?.RPC_CACHE && CACHEABLE.has(req.method)) {
    const key = `amoy:${req.method}`;
    const hit = await env.RPC_CACHE.get(key);
    if (hit) { const d = JSON.parse(hit); d.id = payload.id; return d; }
    const data = await upstreamCall(payload);
    if (data && !data.error) await env.RPC_CACHE.put(key, JSON.stringify(data), { expirationTtl: 300 });
    return data;
  }
  return upstreamCall(payload);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (origin && !ALLOWED_ORIGINS.has(origin))
      return json(origin, 403, { error: "Origin not allowed" });
    const url = new URL(request.url);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: headers(origin) });
    if (request.method === "GET" && (url.pathname === "/" || url.pathname === "/health"))
      return json(origin, 200, {
        status: "ok", service: "blockchain-rpc-proxy", author: "izzie",
        network: "Polygon Amoy testnet", chainId: 80002,
        note: "Testnet only — no dollar value, not mainnet. Read-only methods only.",
        allowedMethods: [...ALLOWED_METHODS],
        endpoints: { "/rpc": "POST JSON-RPC (single or batch up to 10)", "/chain-id": "GET", "/block-number": "GET" },
      });
    if (request.method === "GET" && url.pathname === "/chain-id") {
      try { const d = await handleOne(env, { id: 1, method: "eth_chainId", params: [] });
        return json(origin, 200, { chainId: d.result, chainIdDecimal: parseInt(d.result, 16) }); }
      catch { return json(origin, 502, { error: "Upstream RPC unavailable, try again in a breath" }); }
    }
    if (request.method === "GET" && url.pathname === "/block-number") {
      try { const d = await handleOne(env, { id: 1, method: "eth_blockNumber", params: [] });
        return json(origin, 200, { blockNumber: d.result, blockNumberDecimal: parseInt(d.result, 16) }); }
      catch { return json(origin, 502, { error: "Upstream RPC unavailable, try again in a breath" }); }
    }
    if (request.method === "POST" && (url.pathname === "/rpc" || url.pathname === "/")) {
      const raw = await request.text();
      if (new TextEncoder().encode(raw).length > MAX_BODY)
        return json(origin, 413, rpcError(null, -32600, "Payload too large"));
      let body;
      try { body = JSON.parse(raw); } catch { return json(origin, 400, rpcError(null, -32700, "Parse error")); }
      try {
        if (Array.isArray(body)) {
          if (body.length === 0 || body.length > MAX_BATCH)
            return json(origin, 400, rpcError(null, -32600, `Batch must be 1-${MAX_BATCH} requests`));
          return json(origin, 200, await Promise.all(body.map((r) => handleOne(env, r))));
        }
        return json(origin, 200, await handleOne(env, body));
      } catch { return json(origin, 502, rpcError(body?.id, -32000, "Upstream RPC unavailable, try again in a breath")); }
    }
    return json(origin, 404, { error: "Not found", path: url.pathname });
  },
};
