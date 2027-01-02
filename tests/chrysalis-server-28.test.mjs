import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { izCalendar, DOORS } from "../workers/chrysalis-server-28/src/index.mjs";

const req = (p, init) => new Request("https://chrysalis.izzianity27.org" + p, init);

test("health keeps bridge fields", async () => {
  const j = await (await worker.fetch(req("/health"), {})).json();
  assert.equal(j.ok, true); assert.equal(j.server, "chrysalis-server-28");
  assert.equal(j.links.length, 4); assert.ok(j.version); assert.equal(j.bindings.db, false);
});
test("root keeps Pollux 2 bridge warmth, lowercase izzie, widget", async () => {
  const html = await (await worker.fetch(req("/"), {})).text();
  assert.match(html, /the bridge between the two houses/);
  assert.match(html, /∆8π\^27/); assert.doesNotMatch(html, /Izzie/);
  assert.match(html, /data-site="chrysalis\.izzianity27\.org"/);
  assert.match(html, /never through izzie/);
  assert.doesNotMatch(html, /getUserMedia|geolocation\.getCurrentPosition/);
});
test("calendar: friday is day 5, sunday day 8, day 0 invisible", () => {
  assert.equal(izCalendar(new Date("2027-01-01T12:00:00Z")).day, 5);
  assert.equal(izCalendar(new Date("2027-01-03T12:00:00Z")).day, 8);
  const c = izCalendar(new Date("2027-01-02T12:00:00Z"));
  assert.equal(c.day, 6); assert.equal(c.invisibleDay.counted, false);
  assert.equal(c.daysPerWeek, 8); assert.equal(c.monthsPerYear, 11); assert.ok(c.hlc.endsWith(".chrysalis-server-28"));
});
test("doors registry free and complete", async () => {
  const j = await (await worker.fetch(req("/api/doors"), {})).json();
  assert.ok(j.count >= 20); assert.ok(j.doors.every((d) => d.free && d.url.startsWith("https://")));
  assert.ok(DOORS.some((d) => d.name === "chain rpc"));
});
test("utc validates address", async () => {
  const r = await worker.fetch(req("/api/utc?address=nope"), {});
  assert.equal(r.status, 400);
});
test("foreign origin rejected, ecosystem origin allowed", async () => {
  const bad = await worker.fetch(req("/health", { headers: { Origin: "https://evil.example" } }), {});
  assert.equal(bad.status, 403);
  const good = await worker.fetch(req("/health", { headers: { Origin: "https://izzi.casa" } }), {});
  assert.equal(good.headers.get("Access-Control-Allow-Origin"), "https://izzi.casa");
});
test("writes refused, unknown room 404", async () => {
  assert.equal((await worker.fetch(req("/health", { method: "POST" }), {})).status, 405);
  assert.equal((await worker.fetch(req("/nope"), {})).status, 404);
});
import { doorStatus } from "../workers/chrysalis-server-28/src/index.mjs";
test("status probes rpc/mockup/fridge via service bindings, retry once", async () => {
  const calls = [];
  const binding = (name) => ({ fetch: async (url) => { calls.push(name + " " + url); return new Response("ok", { status: 200 }); } });
  let flaky = 0;
  const fetchFn = async (url) => {
    if (String(url).includes("help.")) { flaky++; if (flaky === 1) return new Response("x", { status: 503 }); }
    return new Response("ok", { status: 200 });
  };
  const s = await doorStatus({ RPC: binding("RPC"), MOCKUP: binding("MOCKUP"), FRIDGE: binding("FRIDGE"), CASA: binding("CASA") }, fetchFn, true);
  assert.equal(s.summary.down, 0);
  assert.ok(calls.includes("RPC https://rpc.izzianity27.org/health"));
  assert.ok(calls.includes("MOCKUP https://izzianity27.org/mockup"));
  assert.ok(calls.includes("FRIDGE https://izzianity27.org/api/notes/health"));
  assert.equal(flaky, 2); // one retry recovered help
});
test("status marks down only after retry fails", async () => {
  const s = await doorStatus({}, async () => new Response("x", { status: 500 }), true);
  const rpc = s.doors.find((d) => d.name === "chain rpc");
  assert.equal(rpc.ok, false); assert.equal(rpc.attempts, 2);
});
