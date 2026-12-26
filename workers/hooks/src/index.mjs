// SPDX-License-Identifier: Apache-2.0
// izzianity27 — 24/7 Cloudflare Worker Webhook Receiver (hooks.izzianity27.org)
//
// Endpoints:
//   GET  /                  -> HTTP 200 heartbeat JSON
//   GET  /health            -> HTTP 200 health JSON
//   POST /webhooks/stripe   -> Verifies Stripe-Signature via SubtleCrypto HMAC-SHA256 + STRIPE_WEBHOOK_SECRET
//   POST /webhooks/generic  -> Verifies cf-webhook-auth / X-Webhook-Secret against GENERIC_WEBHOOK_SECRET

const STRIPE_TOLERANCE_SEC = 300;
const MAX_BODY_BYTES = 1024 * 1024;

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

function timingSafeEqualStrings(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const enc = new TextEncoder();
  const bufA = enc.encode(a);
  const bufB = enc.encode(b);
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  let diff = 0;
  for (let i = 0; i < bufA.length; i++) {
    diff |= bufA[i] ^ bufB[i];
  }
  return diff === 0;
}

async function computeHmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sigBuffer = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return Array.from(new Uint8Array(sigBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Stripe SubtleCrypto / constructEventAsync-compatible verification.
 */
export async function verifyStripeWebhook(rawBody, signatureHeader, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret) {
    return { ok: false, status: 503, error: "STRIPE_WEBHOOK_SECRET Worker secret is not configured" };
  }
  if (!signatureHeader) {
    return { ok: false, status: 400, error: "Missing Stripe-Signature header" };
  }

  let timestamp = null;
  const v1Sigs = [];
  for (const part of signatureHeader.split(",")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key === "t") timestamp = Number(val);
    else if (key === "v1" && val) v1Sigs.push(val);
  }

  if (!Number.isFinite(timestamp) || v1Sigs.length === 0) {
    return { ok: false, status: 400, error: "Malformed Stripe-Signature header" };
  }
  if (Math.abs(nowSec - timestamp) > STRIPE_TOLERANCE_SEC) {
    return { ok: false, status: 401, error: "Stripe-Signature timestamp outside replay tolerance" };
  }

  const expectedHex = await computeHmacSha256Hex(secret, `${timestamp}.${rawBody}`);
  const valid = v1Sigs.some((sig) => timingSafeEqualStrings(sig.toLowerCase(), expectedHex));
  if (!valid) {
    return { ok: false, status: 401, error: "Invalid Stripe-Signature HMAC" };
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return { ok: false, status: 400, error: "Invalid JSON payload" };
  }
  if (event === null || typeof event !== "object" || Array.isArray(event)) {
    return { ok: false, status: 400, error: "JSON payload must be a plain object" };
  }
  return { ok: true, event, timestamp };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, "") || "/";
    const method = request.method.toUpperCase();

    if (pathname === "/" && (method === "GET" || method === "HEAD")) {
      return jsonResponse({
        status: "ok",
        service: "izzianity27-hooks",
        pipeline: "pipeline://TRU3 -&- PUR3",
        endpoints: ["/", "/health", "/webhooks/stripe", "/webhooks/generic"],
        timestamp: new Date().toISOString(),
      });
    }

    if (pathname === "/health" && method === "GET") {
      return jsonResponse({
        status: "ok",
        service: "izzianity27-hooks",
        runtime: "cloudflare-workers",
        author: "izzie",
        endpoints: ["/webhooks/stripe", "/webhooks/generic"],
        stripeSecretConfigured: Boolean((env?.STRIPE_WEBHOOK_SECRET || "").trim()),
        genericSecretConfigured: Boolean((env?.GENERIC_WEBHOOK_SECRET || "").trim()),
        timestamp: new Date().toISOString(),
      });
    }

    if (pathname === "/webhooks/stripe") {
      if (method !== "POST") return jsonResponse({ error: "Use POST for /webhooks/stripe" }, 405);
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
        return jsonResponse({ verified: false, error: "Payload exceeds 1 MiB limit" }, 413);
      }
      const sigHeader = request.headers.get("stripe-signature");
      const check = await verifyStripeWebhook(
        rawBody,
        sigHeader,
        (env?.STRIPE_WEBHOOK_SECRET || "").trim()
      );
      if (!check.ok) {
        return jsonResponse({ verified: false, error: check.error }, check.status);
      }
      const event = check.event || {};
      const obj = event.data && typeof event.data === "object" && event.data.object && typeof event.data.object === "object"
        ? event.data.object
        : {};
      const eventId = typeof event.id === "string" ? event.id : "unknown";
      const eventType = typeof event.type === "string" ? event.type : "unknown";
      const receivedAt = new Date().toISOString();
      // Structured non-PII summary for Cloudflare Workers Observability (never log client_secret or raw payload)
      console.log(JSON.stringify({
        source: "stripe",
        verified: true,
        eventId,
        eventType,
        livemode: Boolean(event.livemode),
        objectId: typeof obj.id === "string" ? obj.id : undefined,
        amount: typeof obj.amount === "number" ? obj.amount : typeof obj.amount_total === "number" ? obj.amount_total : undefined,
        amountReceived: typeof obj.amount_received === "number" ? obj.amount_received : undefined,
        currency: typeof obj.currency === "string" ? obj.currency : undefined,
        status: typeof obj.status === "string" ? obj.status : undefined,
        receivedAt,
      }));
      return jsonResponse({
        received: true,
        verified: true,
        source: "stripe",
        eventId,
        eventType,
        livemode: Boolean(event.livemode),
        receivedAt,
      });
    }

    if (pathname === "/webhooks/generic") {
      if (method !== "POST") return jsonResponse({ error: "Use POST for /webhooks/generic" }, 405);
      const configuredSecret = (env?.GENERIC_WEBHOOK_SECRET || "").trim();
      if (!configuredSecret) {
        return jsonResponse({ verified: false, error: "GENERIC_WEBHOOK_SECRET Worker secret is not configured" }, 503);
      }
      const providedSecret = (
        request.headers.get("cf-webhook-auth") ||
        request.headers.get("x-webhook-secret") ||
        ""
      ).trim();
      if (!providedSecret || !timingSafeEqualStrings(providedSecret, configuredSecret)) {
        return jsonResponse({ verified: false, error: "Unauthorized webhook secret" }, 401);
      }
      const rawBody = await request.text();
      if (new TextEncoder().encode(rawBody).byteLength > MAX_BODY_BYTES) {
        return jsonResponse({ verified: false, error: "Payload exceeds 1 MiB limit" }, 413);
      }
      let parsed = {};
      if (rawBody.trim()) {
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          return jsonResponse({ verified: false, error: "Invalid JSON payload" }, 400);
        }
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          return jsonResponse({ verified: false, error: "JSON payload must be a plain object" }, 400);
        }
      }
      return jsonResponse({
        received: true,
        verified: true,
        source: "generic",
        event: typeof parsed.event === "string" ? parsed.event : typeof parsed.type === "string" ? parsed.type : "generic",
        receivedAt: new Date().toISOString(),
      });
    }

    return jsonResponse({ error: "Not found", endpoints: ["/", "/health", "/webhooks/stripe", "/webhooks/generic"] }, 404);
  },
};
