import assert from "node:assert/strict";
import crypto from "node:crypto";
import { describe, it } from "node:test";
import agentWorker from "../worker/src/index.mjs";
import hooksWorker from "../workers/hooks/src/index.mjs";
import polluxWorker from "../workers/pollux/src/index.mjs";

describe("Cloudflare Worker: izzianity27-hooks", () => {
  const env = {
    STRIPE_WEBHOOK_SECRET: "whsec_unit_test_stripe_only",
    GENERIC_WEBHOOK_SECRET: "generic_unit_test_secret_only",
  };

  it("returns 200 on GET /health", async () => {
    const res = await hooksWorker.fetch(new Request("https://hooks.izzianity27.org/health"), env);
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.status, "ok");
    assert.equal(data.stripeSecretConfigured, true);
    assert.equal(data.genericSecretConfigured, true);
  });

  it("verifies valid Stripe-Signature via SubtleCrypto and rejects invalid/expired", async () => {
    const payload = JSON.stringify({ id: "evt_cf_1", type: "payment_intent.succeeded" });
    const ts = Math.floor(Date.now() / 1000);
    const sig = crypto
      .createHmac("sha256", env.STRIPE_WEBHOOK_SECRET)
      .update(`${ts}.${payload}`)
      .digest("hex");

    const okRes = await hooksWorker.fetch(
      new Request("https://hooks.izzianity27.org/webhooks/stripe", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${ts},v1=${sig}` },
        body: payload,
      }),
      env
    );
    assert.equal(okRes.status, 200);
    const ok = await okRes.json();
    assert.equal(ok.verified, true);
    assert.equal(ok.eventId, "evt_cf_1");

    const badRes = await hooksWorker.fetch(
      new Request("https://hooks.izzianity27.org/webhooks/stripe", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Stripe-Signature": `t=${ts},v1=${"0".repeat(64)}` },
        body: payload,
      }),
      env
    );
    assert.equal(badRes.status, 401);
  });

  it("verifies cf-webhook-auth and X-Webhook-Secret on POST /webhooks/generic", async () => {
    const okRes = await hooksWorker.fetch(
      new Request("https://hooks.izzianity27.org/webhooks/generic", {
        method: "POST",
        headers: { "Content-Type": "application/json", "cf-webhook-auth": env.GENERIC_WEBHOOK_SECRET },
        body: JSON.stringify({ event: "deploy.done" }),
      }),
      env
    );
    assert.equal(okRes.status, 200);

    const badRes = await hooksWorker.fetch(
      new Request("https://hooks.izzianity27.org/webhooks/generic", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Webhook-Secret": "wrong" },
        body: "{}",
      }),
      env
    );
    assert.equal(badRes.status, 401);
  });
});

describe("Cloudflare Worker: izzianity27-pollux", () => {
  it("serves GET/HEAD /health and GET /widget.js with site-aware dialog", async () => {
    const healthRes = await polluxWorker.fetch(new Request("https://pollux.izzianity27.org/health"), {});
    assert.equal(healthRes.status, 200);

    const headHealthRes = await polluxWorker.fetch(
      new Request("https://pollux.izzianity27.org/health", { method: "HEAD" }),
      {}
    );
    assert.equal(headHealthRes.status, 200);

    const widgetRes = await polluxWorker.fetch(new Request("https://pollux.izzianity27.org/widget.js"), {});
    assert.equal(widgetRes.status, 200);
    assert.match(widgetRes.headers.get("content-type") || "", /javascript/);
    const js = await widgetRes.text();
    assert.doesNotThrow(() => new Function(js));
    assert.ok(js.includes("Ask Pollux"));
    assert.ok(js.includes('aria-label="Ask Pollux"'));
    assert.ok(js.includes("fab-label"));
    assert.ok(js.includes("https://pollux.izzianity27.org/api/chat"));
    assert.ok(js.includes('popover="manual"'));
    assert.ok(js.includes('id="live-switch"'));
    assert.ok(js.includes('id="consent-dialog"'));
    assert.ok(js.includes('id="screen-btn"'));
    assert.ok(js.includes("getDisplayMedia"));
    assert.ok(js.includes("Turn on microphone for Live Talk?"));
    assert.ok(js.includes("Share your screen with Pollux?"));
    assert.ok(js.includes("text/event-stream"));
    assert.ok(js.includes("instantAnswer"));
    assert.ok(js.includes("Pollux is still thinking"));
    assert.ok(js.includes("stream: useStream"));
    assert.ok(js.includes("iz-world-calendar-2027"));
    assert.ok(js.includes("tryagain-5d7c2"));
    assert.ok(js.includes("2298741867"));
    assert.ok(js.includes("covenant"));
    assert.ok(js.includes("izzianity27"));
    assert.ok(js.includes("izzi"));
    assert.ok(js.includes("/izzianity27-site"));
    assert.ok(js.includes("/iZ-MuZic"));
    assert.doesNotMatch(js, /\(\^\|\\\.\)2298741867\\\.github\\\.io\$\|\^music\\\.izzianity27\\\.org\$/);
  });

  it("redirects /give to the charity Give Direct page", async () => {
    const res = await polluxWorker.fetch(new Request("https://pollux.izzianity27.org/give"), {});
    assert.equal(res.status, 302);
    assert.equal(res.headers.get("Location"), "https://izzianity27.org/give");
  });

  it("allows the local tunnel origin used by agent:serve", async () => {
    const allowed = await polluxWorker.fetch(
      new Request("https://pollux.izzianity27.org/api/chat", {
        method: "OPTIONS",
        headers: { Origin: "http://127.0.0.1:4174" },
      }),
      {}
    );
    assert.equal(allowed.status, 204);
    assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), "http://127.0.0.1:4174");
  });

  it("attaches valid screenImage inlineData and rejects invalid screen snapshots", async () => {
    const originalFetch = globalThis.fetch;
    let capturedBody = null;
    globalThis.fetch = async (_url, init) => {
      capturedBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "I see your TypeScript file—try adding a unit test." }] } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    try {
      const okRes = await polluxWorker.fetch(
        new Request("https://pollux.izzianity27.org/api/chat", {
          method: "POST",
          headers: {
            Origin: "https://music.izzianity27.org",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: "Review my screen",
            screenImage: { mimeType: "image/jpeg", data: "YWJjMTIz" },
          }),
        }),
        { GEMINI_API_KEY: "test_key_only" }
      );
      assert.equal(okRes.status, 200);
      const okData = await okRes.json();
      assert.match(okData.reply, /TypeScript/);
      assert.equal(capturedBody.contents[0].parts[1].inlineData.mimeType, "image/jpeg");
      assert.equal(capturedBody.contents[0].parts[1].inlineData.data, "YWJjMTIz");

      const badRes = await polluxWorker.fetch(
        new Request("https://pollux.izzianity27.org/api/chat", {
          method: "POST",
          headers: {
            Origin: "https://music.izzianity27.org",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            message: "Review my screen",
            screenImage: { mimeType: "image/svg+xml", data: "bad!" },
          }),
        }),
        { GEMINI_API_KEY: "test_key_only" }
      );
      assert.equal(badRes.status, 400);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("streams SSE responses in Live Mode when stream=true", async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n' +
          'data: {"candidates":[{"content":{"parts":[{"text":"from Live Pollux!"}]}}]}\n\n',
        { status: 200, headers: { "Content-Type": "text/event-stream" } }
      );
    try {
      const streamRes = await polluxWorker.fetch(
        new Request("https://pollux.izzianity27.org/api/chat", {
          method: "POST",
          headers: {
            Origin: "https://covenant.izzianity27.org",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ message: "Hi", stream: true, liveContext: "Title: Test" }),
        }),
        { GEMINI_API_KEY: "test_key_only" }
      );
      assert.equal(streamRes.status, 200);
      assert.match(streamRes.headers.get("content-type") || "", /text\/event-stream/);
      const body = await streamRes.text();
      assert.ok(body.includes("Hello "));
      assert.ok(body.includes("from Live Pollux!"));
      assert.ok(body.includes('"done":true'));
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it("enforces CORS allowlist and preflight on /api/chat for all four URLs", async () => {
    for (const origin of [
      "https://covenant.izzianity27.org",
      "https://izzianity27.org",
      "https://izzi.casa",
      "https://iz-world-calendar-2027.web.app",
      "https://www.izzi.casa",
      "https://help.izzianity27.org",
      "https://warz.izzianity27.org",
      "https://lab.izzianity27.org",
      "https://agents.izzianity27.org",
      "https://federated.izzianity27.org",
      "https://federated-ai-rewards-covenant-28.ai.studio",
    ]) {
      const allowed = await polluxWorker.fetch(
        new Request("https://pollux.izzianity27.org/api/chat", {
          method: "OPTIONS",
          headers: { Origin: origin },
        }),
        {}
      );
      assert.equal(allowed.status, 204);
      assert.equal(allowed.headers.get("Access-Control-Allow-Origin"), origin);
    }

    const blocked = await polluxWorker.fetch(
      new Request("https://pollux.izzianity27.org/api/chat", {
        method: "POST",
        headers: { Origin: "https://evil.example.com", "Content-Type": "application/json" },
        body: JSON.stringify({ message: "hi" }),
      }),
      {}
    );
    assert.equal(blocked.status, 403);
  });

  it("retries brief Gemini 429s and caches repeat common questions", async () => {
    const originalFetch = globalThis.fetch;
    let calls = 0;
    globalThis.fetch = async () => {
      calls += 1;
      if (calls === 1) return new Response("rate limited", { status: 429 });
      return new Response(
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "Fast answer." }] } }] }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };
    try {
      const ask = () =>
        polluxWorker.fetch(
          new Request("https://pollux.izzianity27.org/api/chat", {
            method: "POST",
            headers: { Origin: "https://federated.izzianity27.org", "Content-Type": "application/json" },
            body: JSON.stringify({ message: "How does the multi-cloud setup work?", pageUrl: "https://federated.izzianity27.org/" }),
          }),
          { GEMINI_API_KEY: "test-key" }
        );
      const first = await ask();
      assert.equal(first.status, 200);
      assert.equal((await first.json()).reply, "Fast answer.");
      assert.equal(calls, 2);
      const second = await ask();
      assert.equal(second.status, 200);
      const secondData = await second.json();
      assert.equal(secondData.reply, "Fast answer.");
      assert.equal(secondData.cached, true);
      assert.equal(calls, 2);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});

describe("Cloudflare Worker: izzianity27-agent", () => {
  it("normalizes trailing slashes and rejects disallowed CORS origins", async () => {
    const healthRes = await agentWorker.fetch(new Request("https://izzianity27-agent.workers.dev/api/health/"));
    assert.equal(healthRes.status, 200);

    const blocked = await agentWorker.fetch(
      new Request("https://izzianity27-agent.workers.dev/api/health", {
        headers: { Origin: "https://evil.example.com" },
      })
    );
    assert.equal(blocked.status, 403);
  });

  it("reports canonical PT office hours", async () => {
    const res = await agentWorker.fetch(
      new Request("https://izzianity27-agent.workers.dev/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "What are your office hours?" }),
      })
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.match(data.reply, /6:00–9:00 PM PT/);
    assert.doesNotMatch(data.reply, /EST \(UTC-5\)/);
  });
});
