import { describe, it } from "node:test";
import assert from "node:assert/strict";
import worker, { ALLOWED_METHODS } from "../workers/blockchain-rpc-proxy/src/index.mjs";

const req = (path, opts = {}) => new Request(`https://rpc.izzianity27.org${path}`, opts);
const post = (body, origin) => req("/rpc", { method: "POST", headers: { "content-type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });

describe("blockchain-rpc-proxy (Amoy read-only)", () => {
  it("health says Amoy testnet, chain 80002, lowercase izzie", async () => {
    const r = await worker.fetch(req("/health"), {});
    const d = await r.json();
    assert.equal(d.chainId, 80002);
    assert.match(d.note, /not mainnet/);
    assert.equal(d.author, "izzie");
  });
  it("rejects signing/sending/admin methods without upstream", async () => {
    for (const m of ["eth_sendRawTransaction", "eth_sendTransaction", "eth_sign", "personal_sign", "admin_peers", "debug_traceTransaction", "eth_newFilter"]) {
      const r = await worker.fetch(post({ jsonrpc: "2.0", id: 7, method: m, params: [] }), {});
      const d = await r.json();
      assert.equal(d.error.code, -32601, m);
      assert.equal(d.id, 7);
    }
  });
  it("allowlist is read-only set", () => {
    assert.deepEqual([...ALLOWED_METHODS].sort(), ["eth_blockNumber","eth_call","eth_chainId","eth_getBalance","eth_getTransactionByHash","eth_getTransactionReceipt","net_version"]);
  });
  it("rejects foreign origin, allows ecosystem origin preflight", async () => {
    assert.equal((await worker.fetch(post({ method: "eth_chainId" }, "https://evil.example"), {})).status, 403);
    const ok = await worker.fetch(req("/rpc", { method: "OPTIONS", headers: { Origin: "https://help.izzianity27.org" } }), {});
    assert.equal(ok.status, 204);
    assert.equal(ok.headers.get("access-control-allow-origin"), "https://help.izzianity27.org");
  });
  it("batch cap and parse errors", async () => {
    const big = Array.from({ length: 11 }, (_, i) => ({ id: i, method: "eth_chainId" }));
    assert.equal((await worker.fetch(post(big), {})).status, 400);
    const bad = await worker.fetch(req("/rpc", { method: "POST", body: "nope" }), {});
    assert.equal(bad.status, 400);
  });
});
