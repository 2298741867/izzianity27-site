import assert from "node:assert/strict";
import { describe, it } from "node:test";
import helpWorker from "../workers/help/src/index.mjs";

function mockCaches() {
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(request) {
        const key = typeof request === "string" ? request : request.url;
        const hit = store.get(key);
        return hit ? hit.clone() : undefined;
      },
      async put(request, response) {
        const key = typeof request === "string" ? request : request.url;
        store.set(key, response);
      },
    },
  };
}

describe("Cloudflare Worker: izzianity27-help", () => {
  it("serves the help doorway, health JSON, and rejects unsupported methods", async () => {
    const page = await helpWorker.fetch(new Request("https://help.izzianity27.org/"), {}, { waitUntil() {} });
    assert.equal(page.status, 200);
    const html = await page.text();
    assert.match(html, /You are not alone/);
    assert.match(html, /authored by izzie|help izzie keep the lights on|support to izzie personally/);
    assert.match(html, /https:\/\/donate\.stripe\.com\/dRm8wP6y35Zpdps8p2eME0b/);
    assert.match(html, /Choose an amount/);
    assert.doesNotMatch(html, /Izzie/);
    assert.doesNotMatch(html, /4gM5kD5tZ2Nd1GK7kYeME0a/);

    const health = await helpWorker.fetch(new Request("https://help.izzianity27.org/health"), {}, { waitUntil() {} });
    assert.equal(health.status, 200);
    const data = await health.json();
    assert.equal(data.status, "ok");
    assert.equal(data.service, "izzianity27-help");
    assert.match(data.support.note, /izzie/);

    const post = await helpWorker.fetch(
      new Request("https://help.izzianity27.org/api/status", { method: "POST" }),
      {},
      { waitUntil() {} }
    );
    assert.equal(post.status, 405);
  });

  it("validates nearby search and UTC wallet input", async () => {
    const nearby = await helpWorker.fetch(
      new Request("https://help.izzianity27.org/api/help/nearby"),
      {},
      { waitUntil() {} }
    );
    assert.equal(nearby.status, 400);

    const utc = await helpWorker.fetch(
      new Request("https://help.izzianity27.org/api/utc/balance?address=not-a-wallet"),
      {},
      { waitUntil() {} }
    );
    assert.equal(utc.status, 400);
  });

  it("drops non-http nearby website URLs from OpenStreetMap results", async () => {
    mockCaches();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (url) => {
      const href = String(url);
      if (href.includes("overpass")) {
        return new Response(
          JSON.stringify({
            elements: [
              {
                lat: 33.75,
                lon: -84.39,
                tags: {
                  name: "Safe Library",
                  amenity: "library",
                  website: "https://example.org/library",
                },
              },
              {
                lat: 33.751,
                lon: -84.391,
                tags: {
                  name: "Unsafe Place",
                  amenity: "library",
                  website: "javascript:alert(1)",
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return originalFetch(url);
    };
    try {
      const res = await helpWorker.fetch(
        new Request("https://help.izzianity27.org/api/help/nearby?lat=33.75&lon=-84.39"),
        {},
        { waitUntil() {} }
      );
      assert.equal(res.status, 200);
      const data = await res.json();
      const safe = data.places.find((place) => place.name === "Safe Library");
      const unsafe = data.places.find((place) => place.name === "Unsafe Place");
      assert.equal(safe.website, "https://example.org/library");
      assert.equal(unsafe.website, null);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
