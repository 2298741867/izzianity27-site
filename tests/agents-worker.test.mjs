import assert from "node:assert/strict";
import { describe, it } from "node:test";
import agentsWorker, { inferSoilHealth } from "../workers/agents/src/index.mjs";

const base = "https://agents.izzianity27.org";
const get = (path, headers = {}) => agentsWorker.fetch(new Request(base + path, { headers }));
const post = (path, body, headers = {}) =>
  agentsWorker.fetch(
    new Request(base + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    })
  );

describe("Cloudflare Worker: izzianity27-agents (serverless gateway)", () => {
  it("serves /health and /api/health with gateway shape", async () => {
    for (const path of ["/health", "/api/health"]) {
      const res = await get(path);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.status, "ok");
      assert.equal(data.service, "izzianity27-agent-gateway");
      assert.equal(data.author, "izzie");
      assert.deepEqual(data.routes, ["/agents/soil", "/agents/covenant"]);
      assert.equal(typeof data.uptimeSec, "number");
      assert.ok(data.timestamp);
    }
  });

  it("serves JSON catalog at /agents and at / for API clients", async () => {
    for (const [path, headers] of [
      ["/agents", {}],
      ["/", { accept: "application/json" }],
      ["/", {}],
    ]) {
      const res = await get(path, headers);
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type"), /application\/json/);
      const data = await res.json();
      assert.equal(data.service, "izzianity27-agent-gateway");
      assert.equal(data.author, "izzie");
      assert.equal(data.health, "/health");
      assert.equal(data.agents.length, 2);
      assert.equal(data.agents[0].route, "/agents/soil");
      assert.equal(data.agents[1].route, "/agents/covenant");
    }
  });

  it("serves warm human landing page at / for browsers", async () => {
    const res = await get("/", { accept: "text/html,application/xhtml+xml" });
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /text\/html/);
    const html = await res.text();
    assert.ok(html.includes("Try the soil agent"));
    assert.ok(html.includes('id="moisture"'));
    assert.ok(html.includes("/agents/soil"));
    assert.ok(html.includes('id="soil"'));
    assert.ok(html.includes('id="covenant"'));
    assert.ok(html.includes("Builders / API (JSON)"));
    assert.ok(html.includes("/agents/soil?format=json"));
    assert.ok(html.includes("/agents/covenant?format=json"));
    assert.ok(html.includes("The eight pillars"));
    assert.ok(html.includes("kept invisible"));
    assert.ok(html.includes("https://help.izzianity27.org"));
    assert.ok(html.includes("https://izzianity27.org/give"));
    assert.ok(html.includes("Charity — direct, never through izzie"));
    assert.ok(html.includes("Separate from charity"));
    assert.ok(html.includes("https://donate.stripe.com/dRm8wP6y35Zpdps8p2eME0b"));
    assert.ok(html.includes("Everything here is free"));
    assert.ok(html.includes('data-site="agents.izzianity27.org"'));
    assert.ok(html.includes("https://pollux.izzianity27.org/widget.js"));
    assert.ok(html.includes("nothing listens before you tap"));
    assert.doesNotMatch(html, /Izzie/);
    assert.doesNotMatch(html, /getUserMedia|geolocation\.getCurrentPosition|SpeechRecognition/);
  });

  it("soil GET matches tunnel gateway known values", async () => {
    const cases = [
      ["moisture=75&temp=67&cn=30&ph=6.8", 91, 92, "THRIVING"],
      ["moisture=40&temp=50&cn=15&ph=5.5", 22, 24, "STRESSED"],
      ["moisture=95&temp=88&cn=50&ph=8.2", 19, 19, "STRESSED"],
    ];
    for (const [qs, vitality, carbon, status] of cases) {
      const res = await get(`/agents/soil?${qs}`);
      assert.equal(res.status, 200);
      const data = await res.json();
      assert.equal(data.agent, "soil");
      assert.equal(data.model, "izzianity27-soil-vitality-v1");
      assert.equal(data.vitalityScore, vitality);
      assert.equal(data.carbonOutlook, carbon);
      assert.equal(data.status, status);
      assert.ok(data.tip.length > 10);
    }
  });

  it("soil POST and /api/soil-score alias match GET inference", async () => {
    const expected = inferSoilHealth({ moisture: 45, temp: 70, cn: 30, ph: 6.8 });
    const res = await post("/agents/soil", { moisture: 45, temp: 70, cn: 30, ph: 6.8 });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), expected);

    const alias = await get("/api/soil-score?moisture=45&temp=70&cn=30&ph=6.8");
    assert.equal(alias.status, 200);
    assert.deepEqual(await alias.json(), expected);
  });

  it("covenant GET/POST keep gateway shape and lowercase izzie", async () => {
    const res = await get("/agents/covenant");
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.agent, "covenant");
    assert.equal(data.organization, "izzianity27");
    assert.equal(data.author, "izzie");
    assert.equal(data.pillars.length, 8);
    assert.equal(data.mirrors.length, 5);
    assert.ok(data.timestamp);

    const postRes = await post("/agents/covenant", { prompt: "hello twin" });
    assert.equal(postRes.status, 200);
    assert.equal((await postRes.json()).promptEcho, "hello twin");
  });

  it("404s unknown routes and 405s wrong methods like the gateway", async () => {
    const notFound = await get("/nope");
    assert.equal(notFound.status, 404);
    const nf = await notFound.json();
    assert.equal(nf.error, "Agent route not found");
    assert.deepEqual(nf.availableRoutes, ["/agents/soil", "/agents/covenant"]);

    const wrong = await agentsWorker.fetch(new Request(base + "/agents/soil", { method: "DELETE" }));
    assert.equal(wrong.status, 405);
    const w = await wrong.json();
    assert.equal(w.error, "Method DELETE not allowed");
    assert.deepEqual(w.allowed, ["GET", "POST"]);
  });

  it("rejects invalid JSON and non-object bodies with 400", async () => {
    const bad = await post("/agents/soil", "{not json");
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, "Invalid JSON body");

    const arr = await post("/agents/soil", "[1,2]");
    assert.equal(arr.status, 400);
    assert.equal((await arr.json()).error, "JSON body must be a plain object");
  });

  it("sends human browsers from soil/covenant to landing anchors, API keeps JSON", async () => {
    const htmlAccept = { accept: "text/html,application/xhtml+xml" };
    for (const [path, loc] of [
      ["/agents/soil", "/#soil"],
      ["/agents/soil?moisture=75&temp=67&cn=30&ph=6.8", "/#soil"],
      ["/api/soil-score", "/#soil"],
      ["/agents/covenant", "/#covenant"],
    ]) {
      const res = await get(path, htmlAccept);
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get("location"), loc, path);
    }
    // ?format=json forces JSON even for browsers (builder links)
    for (const path of ["/agents/soil?format=json", "/agents/covenant?format=json"]) {
      const res = await get(path, htmlAccept);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type"), /application\/json/);
      await res.json();
    }
    // POST always JSON, even with a browser Accept header
    const postRes = await post("/agents/soil", { moisture: 75 }, htmlAccept);
    assert.equal(postRes.status, 200);
    assert.equal((await postRes.json()).agent, "soil");
    const postCov = await post("/agents/covenant", {}, htmlAccept);
    assert.equal(postCov.status, 200);
    assert.equal((await postCov.json()).agent, "covenant");
  });
});
