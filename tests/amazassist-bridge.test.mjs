import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { parsePackets, wrapOggOpus, oggCrc, tokenOk, opusFrameSamples48k }
  from "../workers/amazassist-bridge/src/index.mjs";

const packet = (frame) => {
  const out = new Uint8Array(8 + frame.length);
  new DataView(out.buffer).setUint32(0, frame.length, false);
  out.set(frame, 8);
  return out;
};
const join = (...arrs) => {
  const out = new Uint8Array(arrs.reduce((s, a) => s + a.length, 0));
  let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
};
// CELT 20ms mono TOC: config 31 -> 0xF8, code 0
const silenceFrame = () => new Uint8Array([0xf8, 0xff, 0xfe]);

test("packet parse reads custom framing", () => {
  const buf = join(packet(silenceFrame()), packet(new Uint8Array([0xf8, 1, 2, 3, 4])));
  const { frames, leftover, truncated } = parsePackets(buf);
  assert.equal(frames.length, 2);
  assert.equal(frames[1].length, 5);
  assert.equal(leftover, 0); assert.equal(truncated, 0);
  assert.equal(parsePackets(new Uint8Array([0, 0, 0, 9, 0, 0])).truncated, 1);
});

test("opus duration from TOC", () => {
  assert.equal(opusFrameSamples48k(silenceFrame()), 960); // 20ms @48k
});

test("ogg wrap structure and CRC", () => {
  const ogg = wrapOggOpus([silenceFrame(), silenceFrame(), silenceFrame()]);
  assert.equal(new TextDecoder().decode(ogg.subarray(0, 4)), "OggS");
  assert.equal(new TextDecoder().decode(ogg.subarray(28, 36)), "OpusHead");
  // verify each page CRC by zeroing field and recomputing
  let off = 0, pages = 0;
  while (off < ogg.length) {
    const nSeg = ogg[off + 26];
    let body = 0;
    for (let i = 0; i < nSeg; i++) body += ogg[off + 27 + i];
    const pageLen = 27 + nSeg + body;
    const page = ogg.slice(off, off + pageLen);
    const stored = new DataView(page.buffer).getUint32(22, true);
    new DataView(page.buffer).setUint32(22, 0, true);
    assert.equal(oggCrc(page), stored);
    off += pageLen; pages++;
  }
  assert.equal(pages, 3); // head, tags, data
});

test("token check", () => {
  assert.equal(tokenOk("abc", "abc"), true);
  assert.equal(tokenOk("abd", "abc"), false);
  assert.equal(tokenOk("", "abc"), false);
  assert.equal(tokenOk("abc", ""), false);
});

const env = (over = {}) => ({
  BRIDGE_TOKEN: "test-token",
  AI: { run: async () => ({ text: "hello pollux" }) },
  POLLUX: { fetch: async () => Response.json({ reply: "Right here, twin." }) },
  ...over,
});
const req = (p, init) => new Request("https://watch.izzianity27.org" + p, init);

test("health unauthenticated, audio/result reject bad token", async () => {
  const h = await (await worker.fetch(req("/health"), env())).json();
  assert.equal(h.ok, true); assert.equal(h.bindings.tokenConfigured, true);
  assert.equal((await worker.fetch(req("/audio", { method: "POST", body: "{}" }), env())).status, 401);
  assert.equal((await worker.fetch(req("/result?id=x"), env())).status, 401);
});

test("result lifecycle with mocked AI and pollux", async () => {
  const audio = Buffer.from(join(packet(silenceFrame()), packet(silenceFrame()))).toString("base64");
  const post = await worker.fetch(req("/audio", {
    method: "POST",
    headers: { "X-Token": "test-token", "Content-Type": "application/json" },
    body: JSON.stringify({ audio }),
  }), env());
  const pj = await post.json();
  assert.equal(pj.ok, true); assert.equal(pj.assist_started, true); assert.ok(pj.request_id);
  const res = await (await worker.fetch(
    req(`/result?id=${pj.request_id}`, { headers: { "X-Token": "test-token" } }), env())).json();
  assert.equal(res.status, "done");
  assert.equal(res.recognized_text, "hello pollux");
  assert.equal(res.text, "Right here, twin.");
  assert.doesNotMatch(JSON.stringify(res), /Izzie/);
});

test("transcription failure gives honest proof of life, never fake transcript", async () => {
  const audio = Buffer.from(packet(silenceFrame())).toString("base64");
  const bad = env({ AI: { run: async () => { throw new Error("model down"); } } });
  const pj = await (await worker.fetch(req("/audio", {
    method: "POST", headers: { "X-Token": "test-token" },
    body: JSON.stringify({ audio }),
  }), bad)).json();
  const res = await (await worker.fetch(
    req(`/result?id=${pj.request_id}`, { headers: { "X-Token": "test-token" } }), bad)).json();
  assert.equal(res.status, "done");
  assert.equal(res.recognized_text, "");
  assert.match(res.text, /probe received/);
});

import { parseIntent, runIntent } from "../workers/amazassist-bridge/src/index.mjs";
test("intent parsing: send/call/messages/read-only", () => {
  assert.deepEqual(parseIntent("send message to mama saying I love you"),
    { type: "send_message", target: "mama", message: "I love you" });
  assert.deepEqual(parseIntent("call david"), { type: "call", target: "david" });
  assert.equal(parseIntent("check my messages").type, "check_messages");
  assert.equal(parseIntent("are all the doors up").type, "status");
  assert.equal(parseIntent("what day is it").type, "calendar");
  assert.equal(parseIntent("yes send").type, "confirm");
  assert.equal(parseIntent("hello pollux").type, "chat");
});
test("send intent captures + confirms, never executes", async () => {
  const e = env();
  const a1 = await runIntent(e, parseIntent("tell mama I will be home soon"), "tell mama I will be home soon");
  assert.match(a1, /yes send/);
  const a2 = await runIntent(e, parseIntent("yes send"), "yes send");
  assert.match(a2, /queued/);
  const pend = await (await worker.fetch(req("/pending", { headers: { "X-Token": "test-token" } }), e)).json();
  assert.equal(pend.pending.state, "confirmed_ready");
  assert.equal(pend.pending.target, "mama");
});
test("check messages is honest, status reads chrysalis", async () => {
  const e = env({ CHRYSALIS: { fetch: async () => Response.json({ summary: { up: 22, down: 0 } }) } });
  assert.match(await runIntent(e, parseIntent("check messages"), ""), /can't read your messages/);
  assert.match(await runIntent(e, parseIntent("status"), ""), /All 22 doors up/);
});

test("voice side-channel: tts stored, latest-audio serves mp3, token gated", async () => {
  const e = env({ AI: { run: async (model) =>
    model.includes("aura") ? new Uint8Array([0x49,0x44,0x33,1,2,3]).buffer : ({ text: "what day is it" }) },
    CHRYSALIS: { fetch: async () => Response.json({ day: 6, dayName: "saturday", month: "iZzuary", dayOfMonth: 2 }) } });
  const audio = Buffer.from(packet(silenceFrame())).toString("base64");
  const pj = await (await worker.fetch(req("/audio", {
    method: "POST", headers: { "X-Token": "test-token" }, body: JSON.stringify({ audio }) }), e)).json();
  const vs = await (await worker.fetch(req("/voice-status", { headers: { "X-Token": "test-token" } }), e)).json();
  assert.equal(vs.latest.id, pj.request_id);
  assert.match(vs.latest.text, /Day 6/);
  const la = await worker.fetch(req("/latest-audio", { headers: { "X-Token": "test-token" } }), e);
  assert.equal(la.headers.get("Content-Type"), "audio/mpeg");
  assert.equal((await la.arrayBuffer()).byteLength, 6);
  assert.equal((await worker.fetch(req("/latest-audio"), e)).status, 401);
  const page = await (await worker.fetch(req("/voice"), e)).text();
  assert.match(page, /Enable voice/);
});
