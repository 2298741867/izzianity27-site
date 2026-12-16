import assert from "node:assert/strict";
import crypto from "node:crypto";
import { after, before, describe, it } from "node:test";
import { createAgentGatewayServer } from "../agents/agent-gateway.mjs";
import { createWebhookServer } from "../agents/webhook-server.mjs";

async function startEphemeral(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

describe("izzianity27 agent-gateway (port 8000)", () => {
  let server;
  let baseUrl;

  before(async () => {
    server = createAgentGatewayServer();
    baseUrl = await startEphemeral(server);
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  it("serves /health and /agents catalog", async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.ok(health.routes.includes("/agents/soil"));
    assert.ok(health.routes.includes("/agents/covenant"));

    const agentsRes = await fetch(`${baseUrl}/agents`);
    assert.equal(agentsRes.status, 200);
    const catalog = await agentsRes.json();
    assert.equal(catalog.agents.length, 2);
  });

  it("runs /agents/soil inference via GET and POST", async () => {
    const getRes = await fetch(`${baseUrl}/agents/soil?moisture=75&temp=68&cn=30&ph=6.8`);
    assert.equal(getRes.status, 200);
    const soil = await getRes.json();
    assert.equal(soil.agent, "soil");
    assert.ok(soil.vitalityScore >= 70);

    const postRes = await fetch(`${baseUrl}/agents/soil`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ moisture: 45, temp: 70, cn: 30, ph: 6.8 }),
    });
    assert.equal(postRes.status, 200);
    const drySoil = await postRes.json();
    assert.match(drySoil.tip, /moisture/i);
  });

  it("serves /agents/covenant with lowercase izzie and Eight Original Pillars", async () => {
    const res = await fetch(`${baseUrl}/agents/covenant`);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.author, "izzie");
    assert.equal(data.pillars.length, 8);
  });
});

describe("izzianity27 webhook-server (port 4242)", () => {
  const stripeSecret = "whsec_test_ephemeral_unit_secret_only";
  const triggerSecret = "trig_test_ephemeral_unit_secret_only";
  let server;
  let baseUrl;

  before(async () => {
    server = createWebhookServer({
      getStripeSecret: () => stripeSecret,
      getTriggerSecret: () => triggerSecret,
    });
    baseUrl = await startEphemeral(server);
  });

  after(() => new Promise((resolve) => server.close(resolve)));

  it("serves /health without leaking secrets", async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    const text = await res.text();
    assert.ok(!text.includes(stripeSecret));
    assert.ok(!text.includes(triggerSecret));
    const json = JSON.parse(text);
    assert.equal(json.status, "ok");
    assert.equal(json.stripeSecretConfigured, true);
    assert.equal(json.triggerSecretConfigured, true);
  });

  it("verifies valid Stripe-Signature and rejects tampered or expired signatures", async () => {
    const payload = JSON.stringify({ id: "evt_test_123", type: "checkout.session.completed" });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac("sha256", stripeSecret).update(`${ts}.${payload}`).digest("hex");

    const okRes = await fetch(`${baseUrl}/webhooks/stripe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${ts},v1=${sig}` },
      body: payload,
    });
    assert.equal(okRes.status, 200);
    const okJson = await okRes.json();
    assert.equal(okJson.verified, true);
    assert.equal(okJson.eventId, "evt_test_123");

    const badRes = await fetch(`${baseUrl}/webhooks/stripe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${ts},v1=${"0".repeat(64)}` },
      body: payload,
    });
    assert.equal(badRes.status, 401);

    const oldTs = ts - 1000;
    const oldSig = crypto.createHmac("sha256", stripeSecret).update(`${oldTs}.${payload}`).digest("hex");
    const expiredRes = await fetch(`${baseUrl}/webhooks/stripe`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${oldTs},v1=${oldSig}` },
      body: payload,
    });
    assert.equal(expiredRes.status, 401);
  });

  it("verifies generic /webhooks/trigger HMAC-SHA256 and fails closed when secret unset", async () => {
    const payload = JSON.stringify({ action: "sync-mirrors", agent: "covenant" });
    const sig = crypto.createHmac("sha256", triggerSecret).update(payload).digest("hex");

    const okRes = await fetch(`${baseUrl}/webhooks/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Webhook-Signature-256": `sha256=${sig}` },
      body: payload,
    });
    assert.equal(okRes.status, 202);
    const okJson = await okRes.json();
    assert.equal(okJson.verified, true);
    assert.equal(okJson.action, "sync-mirrors");

    const badRes = await fetch(`${baseUrl}/webhooks/trigger`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Webhook-Signature-256": `sha256=${"f".repeat(64)}` },
      body: payload,
    });
    assert.equal(badRes.status, 401);

    // Fail-closed test when no secret env var is set
    const unconfiguredServer = createWebhookServer({ getStripeSecret: () => "", getTriggerSecret: () => "" });
    const unconfUrl = await startEphemeral(unconfiguredServer);
    try {
      const res503 = await fetch(`${unconfUrl}/webhooks/trigger`, { method: "POST", body: payload });
      assert.equal(res503.status, 503);
    } finally {
      await new Promise((resolve) => unconfiguredServer.close(resolve));
    }
  });
});
