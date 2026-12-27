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

  it("lists only canonical izzianity27.org pages in the sitemap", () => {
    const sitemap = fs.readFileSync(path.join(SITE, "sitemap.xml"), "utf8");
    for (const loc of [
      "https://izzianity27.org/",
      "https://izzianity27.org/give",
      "https://izzianity27.org/donate",
      "https://izzianity27.org/myths-debunked",
    ]) {
      assert.ok(sitemap.includes(loc), `missing sitemap loc ${loc}`);
    }
    for (const loc of [
      "https://covenant.izzianity27.org",
      "https://izzi.casa",
      "https://izzianity27.web.app",
      "https://izzianity27.pages.dev",
      "https://help.izzianity27.org",
    ]) {
      assert.equal(sitemap.includes(loc), false, `sitemap should not list ${loc}`);
    }
  });

  it("keeps voluntary Stripe support separate from charity giving", () => {
    const donate = fs.readFileSync(path.join(SITE, "donate.html"), "utf8");
    const donateVisible = donate.replace(/<!--[\s\S]*?-->/g, "").replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(donate, /GoDaddy Checkout/);
    assert.doesNotMatch(donateVisible, /data-tier="monthly127"/);
    assert.doesNotMatch(donateVisible, /Support \$1\.27 \/ month/);
    assert.match(donate, /Restore the \$1\.27\/month card/);
    assert.match(donate, /https:\/\/donate\.stripe\.com\/dRm8wP6y35Zpdps8p2eME0b/);
    assert.match(donate, /Choose an amount/);
    assert.match(donate, /https:\/\/buy\.stripe\.com\/00weVd6y35Zp3OS0WAeME06/);
    assert.match(donate, /https:\/\/buy\.stripe\.com\/00waEX09FgE32KO9t6eME08/);
    assert.match(donate, /https:\/\/buy\.stripe\.com\/cNieVdbSn9bB0CGcFieME09/);
    assert.match(donate, /monthly127: "https:\/\/buy\.stripe\.com\/4gM5kD5tZ2Nd1GK7kYeME0a"/);
    assert.match(donate, /href="\.\/give"/);
    assert.doesNotMatch(donate, /href="\.\/give\.html"/);

    const give = fs.readFileSync(path.join(SITE, "give.html"), "utf8");
    assert.match(give, /https:\/\/www\.stjude\.org\/donate\/donate-to-st-jude-now\.html/);
    assert.match(give, /https:\/\/soberlivingamerica\.org\/donate\//);
    assert.match(give, /https:\/\/ronaldmcdonaldhouse\.org\/donate/);
    assert.match(give, /https:\/\/donate\.stripe\.com\/dRm8wP6y35Zpdps8p2eME0b/);
    assert.match(give, /choose an amount/i);
    assert.doesNotMatch(give, /4gM5kD5tZ2Nd1GK7kYeME0a/);
    assert.match(give, /rel="canonical" href="https:\/\/izzianity27\.org\/give"/);
    assert.match(give, /property="og:title"/);
  });

  it("publishes canonical, Open Graph, and favicon tags on core pages", () => {
    const home = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
    assert.match(home, /rel="canonical" href="https:\/\/izzianity27\.org\/"/);
    assert.match(home, /property="og:image"/);
    assert.match(home, /favicon\.svg/);
    assert.ok(fs.existsSync(path.join(SITE, "favicon.svg")));
    assert.ok(fs.existsSync(path.join(SITE, "og-image.png")));
    assert.ok(fs.existsSync(path.join(SITE, "404.html")));
  });

  it("links Give Direct to /give instead of /give.html", () => {
    const htmlFiles = fs.readdirSync(SITE).filter((name) => name.endsWith(".html"));
    assert.ok(htmlFiles.length > 0);
    for (const name of htmlFiles) {
      const html = fs.readFileSync(path.join(SITE, name), "utf8");
      assert.doesNotMatch(
        html,
        /href=["']\.\/give\.html["']/,
        `${name} still links to ./give.html, which 404s on the custom domains`
      );
    }
    const home = fs.readFileSync(path.join(SITE, "index.html"), "utf8");
    const donate = fs.readFileSync(path.join(SITE, "donate.html"), "utf8");
    const notFound = fs.readFileSync(path.join(SITE, "404.html"), "utf8");
    assert.match(home, /href="\.\/give"/);
    assert.match(donate, /href="\.\/give"/);
    assert.match(notFound, /href="\.\/give"/);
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

      const giveHtml = await fetch(`${baseUrl}/give.html`);
      assert.equal(giveHtml.status, 200);
      assert.match(await giveHtml.text(), /Give Direct/);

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
