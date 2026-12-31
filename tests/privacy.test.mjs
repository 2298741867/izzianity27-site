import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

describe("privacy: mic/GPS/camera only after explicit tap", () => {
  it("WarZ never locates on load or Join, and camera is two-step", () => {
    const s = read("../workers/warz/src/index.mjs");
    assert.doesNotMatch(s, /loadMe\(\)\.then\(\(\)=>\{if\(me&&!pos\)locate\(\)/);
    assert.match(s, /if\(me&&!pos\)promptLocate\(\)/);
    assert.match(s, /Privacy first: nothing asks for your location until you tap/);
    assert.match(s, /camConsent/);
    assert.match(s, /camera is <b>not on yet<\/b>/);
    assert.doesNotMatch(s, /<video[^>]*autoplay/);
    // geolocation only inside locate(), which is bound to the Locate button
    assert.match(s, /\$\('locateBtn'\)\.addEventListener\('click',locate\)/);
  });

  it("Pollux Live/voice is off by default and mic needs consent tap", () => {
    const s = read("../workers/pollux/src/index.mjs");
    assert.match(s, /let liveMode = false;/);
    assert.doesNotMatch(s, /id="live-switch" switch checked/);
    assert.match(s, /Turn on microphone for Live Talk\?/);
    assert.match(s, /never listens before you/);
  });

  it("Help location is tap-only with plain explanation first", () => {
    const s = read("../workers/help/src/index.mjs");
    assert.match(s, /nothing asks for your location until you tap/);
    assert.match(s, /\$\("locate"\)\.addEventListener\("click"/);
  });

  it("Casa blocks camera/microphone/geolocation by header", () => {
    const s = read("../workers/casa/src/index.mjs");
    assert.match(s, /camera=\(\), microphone=\(\), geolocation=\(\)/);
  });
});
