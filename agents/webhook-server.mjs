#!/usr/bin/env node
/**
 * izzianity27 — Dedicated Webhook Receiver (default port 4242)
 *
 * Routed via Cloudflare Tunnel: https://hooks.izzianity27.org -> http://localhost:4242
 *
 * Endpoints:
 *   GET  /health            - Receiver health & secret configuration status (booleans only)
 *   POST /webhooks/stripe   - Verifies Stripe-Signature (HMAC-SHA256 + timestamp tolerance) via STRIPE_WEBHOOK_SECRET
 *   POST /webhooks/trigger  - Verifies X-Webhook-Signature-256 (sha256=<hex>) via WEBHOOK_TRIGGER_SECRET
 *
 * Security model:
 *   - All signing secrets come strictly from environment variables (never hardcoded).
 *   - Fail-closed: returns 503 when the corresponding secret env var is unset, and 401 on invalid/expired signatures.
 *   - Constant-time HMAC comparison via crypto.timingSafeEqual.
 */

import crypto from "node:crypto";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB
const STRIPE_TOLERANCE_SEC = 300; // 5-minute replay protection window
const MAX_EVENT_HISTORY = 50;

function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readRawBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const err = new Error("Webhook payload exceeds 1 MiB limit");
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function timingSafeHexEqual(hexA, hexB) {
  if (typeof hexA !== "string" || typeof hexB !== "string") return false;
  if (hexA.length !== hexB.length || hexA.length === 0 || hexA.length % 2 !== 0) return false;
  if (!/^[0-9a-f]+$/i.test(hexA) || !/^[0-9a-f]+$/i.test(hexB)) return false;
  const bufA = Buffer.from(hexA, "hex");
  const bufB = Buffer.from(hexB, "hex");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Verifies a Stripe `Stripe-Signature` header (`t=<unix>,v1=<hex>[,v1=<hex>]`).
 */
export function verifyStripeSignature(rawBody, headerValue, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret) return { ok: false, status: 503, error: "STRIPE_WEBHOOK_SECRET is not configured" };
  if (!headerValue || typeof headerValue !== "string") {
    return { ok: false, status: 400, error: "Missing Stripe-Signature header" };
  }

  let timestamp = null;
  const v1Sigs = [];
  for (const part of headerValue.split(",")) {
    const trimmed = part.trim();
    const idx = trimmed.indexOf("=");
    if (idx <= 0) continue;
    const k = trimmed.slice(0, idx).trim();
    const v = trimmed.slice(idx + 1).trim();
    if (k === "t" && v) timestamp = Number(v);
    else if (k === "v1" && v) v1Sigs.push(v);
  }

  if (!Number.isFinite(timestamp) || v1Sigs.length === 0) {
    return { ok: false, status: 400, error: "Malformed Stripe-Signature header" };
  }

  if (Math.abs(nowSec - timestamp) > STRIPE_TOLERANCE_SEC) {
    return { ok: false, status: 401, error: "Stripe-Signature timestamp outside replay tolerance window" };
  }

  const signedPayload = `${timestamp}.${rawBody.toString("utf8")}`;
  const expected = crypto.createHmac("sha256", secret).update(signedPayload, "utf8").digest("hex");
  const matched = v1Sigs.some((sig) => timingSafeHexEqual(sig, expected));
  if (!matched) {
    return { ok: false, status: 401, error: "Invalid Stripe webhook signature" };
  }

  return { ok: true, timestamp };
}

/**
 * Verifies a generic HMAC-SHA256 trigger signature (`sha256=<hex>` or raw `<hex>`).
 */
export function verifyTriggerSignature(rawBody, headerValue, secret) {
  if (!secret) return { ok: false, status: 503, error: "WEBHOOK_TRIGGER_SECRET is not configured" };
  if (!headerValue || typeof headerValue !== "string") {
    return { ok: false, status: 400, error: "Missing X-Webhook-Signature-256 header" };
  }

  const normalized = headerValue.trim().replace(/^sha256=/i, "");
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  if (!timingSafeHexEqual(normalized, expected)) {
    return { ok: false, status: 401, error: "Invalid trigger webhook signature" };
  }

  return { ok: true };
}

export function createWebhookServer({
  getStripeSecret = () => (process.env.STRIPE_WEBHOOK_SECRET || "").trim(),
  getTriggerSecret = () => (process.env.WEBHOOK_TRIGGER_SECRET || "").trim(),
  onEvent = null,
} = {}) {
  const startedAt = Date.now();
  const recentEvents = [];

  const recordEvent = (entry) => {
    recentEvents.unshift(entry);
    if (recentEvents.length > MAX_EVENT_HISTORY) recentEvents.pop();
    if (typeof onEvent === "function") onEvent(entry);
  };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || "/", "http://localhost");
      const pathname = url.pathname.replace(/\/+$/, "") || "/";
      const method = (req.method || "GET").toUpperCase();

      if (pathname === "/health" && method === "GET") {
        return sendJson(res, 200, {
          status: "ok",
          service: "izzianity27-webhook-server",
          author: "izzie",
          endpoints: ["/webhooks/stripe", "/webhooks/trigger"],
          stripeSecretConfigured: Boolean(getStripeSecret()),
          triggerSecretConfigured: Boolean(getTriggerSecret()),
          verifiedEventsReceived: recentEvents.length,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
          timestamp: new Date().toISOString(),
        });
      }

      if (pathname === "/webhooks/stripe") {
        if (method !== "POST") return sendJson(res, 405, { error: "Use POST for /webhooks/stripe" });
        const rawBody = await readRawBody(req);
        const check = verifyStripeSignature(rawBody, req.headers["stripe-signature"], getStripeSecret());
        if (!check.ok) return sendJson(res, check.status, { verified: false, error: check.error });

        let event;
        try {
          event = JSON.parse(rawBody.toString("utf8"));
        } catch {
          return sendJson(res, 400, { verified: false, error: "Invalid JSON payload" });
        }
        if (event === null || typeof event !== "object" || Array.isArray(event)) {
          return sendJson(res, 400, { verified: false, error: "JSON payload must be a plain object" });
        }

        const summary = {
          source: "stripe",
          eventId: typeof event.id === "string" ? event.id : "unknown",
          eventType: typeof event.type === "string" ? event.type : "unknown",
          receivedAt: new Date().toISOString(),
        };
        recordEvent(summary);
        console.log(`[webhook-server] Verified Stripe event: ${summary.eventType} (${summary.eventId})`);
        return sendJson(res, 200, { received: true, verified: true, ...summary });
      }

      if (pathname === "/webhooks/trigger") {
        if (method !== "POST") return sendJson(res, 405, { error: "Use POST for /webhooks/trigger" });
        const rawBody = await readRawBody(req);
        const sigHeader = req.headers["x-webhook-signature-256"] || req.headers["x-signature-256"];
        const check = verifyTriggerSignature(rawBody, sigHeader, getTriggerSecret());
        if (!check.ok) return sendJson(res, check.status, { verified: false, error: check.error });

        let payload = {};
        if (rawBody.length > 0) {
          try {
            payload = JSON.parse(rawBody.toString("utf8"));
          } catch {
            return sendJson(res, 400, { verified: false, error: "Invalid JSON payload" });
          }
          if (payload === null || typeof payload !== "object" || Array.isArray(payload)) {
            return sendJson(res, 400, { verified: false, error: "JSON payload must be a plain object" });
          }
        }

        const summary = {
          source: "trigger",
          action: typeof payload.action === "string" ? payload.action : "dispatch",
          targetAgent: typeof payload.agent === "string" ? payload.agent : "covenant",
          receivedAt: new Date().toISOString(),
        };
        recordEvent(summary);
        console.log(`[webhook-server] Verified trigger: action=${summary.action} agent=${summary.targetAgent}`);
        return sendJson(res, 202, { accepted: true, verified: true, ...summary });
      }

      return sendJson(res, 404, { error: "Webhook route not found" });
    } catch (err) {
      const status = err.statusCode || 500;
      return sendJson(res, status, { error: err.message || "Internal webhook error" });
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const host = process.env.HOST || "127.0.0.1";
  const port = Number(process.env.WEBHOOK_SERVER_PORT || process.env.PORT || 4242);
  const server = createWebhookServer();
  server.listen(port, host, () => {
    console.log(`[webhook-server] Listening on http://${host}:${port} (routes: /health, /webhooks/stripe, /webhooks/trigger)`);
  });
  for (const sig of ["SIGINT", "SIGTERM"]) {
    process.on(sig, () => server.close(() => process.exit(0)));
  }
}
