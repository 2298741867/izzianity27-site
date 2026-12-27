import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createTunnelServer } from "../agents/tunnel-server.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = path.join(ROOT, "site");

async function startEphemeral(server) {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return `http://127.0.0.1:${port}`;
}

describe("static site files", () => {
  it("includes the Give Direct page used by /give links", () => {
    const html = fs.readFileSync(path.join(SITE, "give.html"), "utf8");
    assert.match(html, /Give direct\. We never touch the money/);
    assert.match(html, /stjude\.org/);
    assert.match(html, /soberlivingamerica\.org/);
    assert.match(html, /ronaldmcdonaldhouse\.org/);
    assert.match(html, /authored by izzie/);
  });

  it("does not redirect Firebase /give to the voluntary support page", () => {
    const firebase = JSON.parse(fs.readFileSync(path.join(ROOT, "firebase.json"), "utf8"));
    const redirects = firebase.hosting.redirects || [];
    assert.equal(
      redirects.some((rule) => rule.source === "/give" && String(rule.destination).includes("donate")),
      false
    );
  });

  it("lists core covenant pages in the sitemap", () => {
    const sitemap = fs.readFileSync(path.join(SITE, "sitemap.xml"), "utf8");
    for (const loc of [
      "https://covenant.izzianity27.org/give",
      "https://izzianity27.org/myths-debunked.html",
      "https://izzianity27.org/donate.html",
      "https://covenant.izzianity27.org/about.html",
    ]) {
      assert.ok(sitemap.includes(loc), `missing sitemap loc ${loc}`);
    }
  });
});

describe("local tunnel static server", () => {
  let server;
  let baseUrl;

  it("serves clean URLs, Give Direct, robots.txt, and soil scores", async () => {
    server = createTunnelServer();
    baseUrl = await startEphemeral(server);
    try {
      const about = await fetch(`${baseUrl}/about`);
      assert.equal(about.status, 200);
      assert.match(about.headers.get("content-type") || "", /text\/html/);
      assert.match(await about.text(), /About izzianity27/);

      const give = await fetch(`${baseUrl}/give`);
      assert.equal(give.status, 200);
      assert.match(await give.text(), /Give Direct/);

      const robots = await fetch(`${baseUrl}/robots.txt`);
      assert.equal(robots.status, 200);
      assert.match(robots.headers.get("content-type") || "", /text\/plain/);

      const sitemap = await fetch(`${baseUrl}/sitemap.xml`);
      assert.equal(sitemap.status, 200);
      assert.match(sitemap.headers.get("content-type") || "", /xml/);

      const soil = await fetch(`${baseUrl}/api/soil-score?moisture=75&temp=67&cn=30&ph=6.8`);
      assert.equal(soil.status, 200);
      const score = await soil.json();
      assert.equal(score.vitalityScore, 91);
      assert.equal(score.carbonOutlook, 92);

      const traversal = await fetch(`${baseUrl}/../package.json`);
      assert.equal(traversal.status, 404);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
