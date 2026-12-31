import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fridge, { clean } from "../workers/fridge/src/index.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function fakeDb() {
  const rows = [];
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) { this.args = args; return this; },
        async all() { return { results: [...rows].reverse() }; },
        async first() { return { n: rows.filter((r) => r.ip_hash === this.args[0]).length }; },
        async run() {
          if (sql.startsWith("INSERT")) rows.push({ name: this.args[0], text: this.args[1], ip_hash: this.args[2], created_at: this.args[3] });
        },
      };
    },
  };
}

describe("fridge notes", () => {
  it("strips links and HTML, caps length", () => {
    assert.equal(clean("<b>hi</b> https://spam.example/x friend", 280), "hi friend");
    assert.equal(clean("x".repeat(500), 280).length, 280);
  });

  it("posts and lists a note, rejects empty", async () => {
    const env = { DB: fakeDb() };
    const post = await fridge.fetch(new Request("https://izzianity27.org/api/notes", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "a friend", text: "porch light seen" }),
    }), env);
    assert.equal(post.status, 201);
    const list = await fridge.fetch(new Request("https://izzianity27.org/api/notes"), env);
    const body = await list.json();
    assert.equal(body.notes[0].text, "porch light seen");
    const empty = await fridge.fetch(new Request("https://izzianity27.org/api/notes", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "   " }),
    }), env);
    assert.equal(empty.status, 400);
  });

  it("home page is the redesign: doors, widget, fridge, lowercase izzie", () => {
    const home = fs.readFileSync(path.join(ROOT, "site/index.html"), "utf8");
    assert.match(home, /fifteen doors, one porch light/);
    assert.match(home, /pollux\.izzianity27\.org\/widget\.js/);
    assert.match(home, /\/api\/notes/);
    assert.doesNotMatch(home, /Izzie/);
    assert.match(home, /href="\.\/give"/);
  });
});
