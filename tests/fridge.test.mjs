import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import fridge, {
  clean, formatHlc, parseHlc, compareHlc, tickHlc, mergeHlc, NODE_ID,
} from "../workers/fridge/src/index.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function fakeDb() {
  const rows = [];
  let state = null;
  return {
    rows,
    prepare(sql) {
      return {
        bind(...args) { this.args = args; return this; },
        async all() {
          const sorted = [...rows].sort((a, b) =>
            b.hlc_physical - a.hlc_physical || b.hlc_counter - a.hlc_counter);
          return { results: sorted };
        },
        async first() {
          if (sql.includes("FROM hlc_state")) return state;
          return { n: rows.filter((r) => r.ip_hash === this.args[0] && r.created_at > this.args[1]).length };
        },
        async run() {
          if (sql.startsWith("INSERT INTO notes")) {
            rows.push({
              name: this.args[0], text: this.args[1], ip_hash: this.args[2],
              created_at: this.args[3], hlc: this.args[4],
              hlc_physical: this.args[5], hlc_counter: this.args[6], hlc_node: this.args[7],
            });
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("INSERT OR IGNORE INTO hlc_state")) {
            if (!state) state = { physical: 0, counter: 0, node: this.args[0] };
            return { meta: { changes: 1 } };
          }
          if (sql.startsWith("UPDATE hlc_state")) {
            const [physical, counter, node, oldP, oldC] = this.args;
            if (state && state.physical === oldP && state.counter === oldC) {
              state = { physical, counter, node };
              return { meta: { changes: 1 } };
            }
            return { meta: { changes: 0 } };
          }
          return { meta: { changes: 0 } };
        },
      };
    },
  };
}

describe("hybrid logical clock", () => {
  it("encodes sortable physical.counter.node", () => {
    const a = formatHlc({ physical: 1767225600000, counter: 1, node: NODE_ID });
    assert.equal(a, `1767225600000.000001.${NODE_ID}`);
    assert.deepEqual(parseHlc(a), { physical: 1767225600000, counter: 1, node: NODE_ID });
    assert.equal(parseHlc("not a clock"), null);
    assert.equal(parseHlc(42), null);
  });

  it("tick is monotonic even when wall clock stalls or runs backwards", () => {
    let h = tickHlc(null, 1000);
    assert.deepEqual([h.physical, h.counter], [1000, 0]);
    h = tickHlc(h, 1000); // same millisecond
    assert.deepEqual([h.physical, h.counter], [1000, 1]);
    h = tickHlc(h, 900); // wall clock backwards
    assert.deepEqual([h.physical, h.counter], [1000, 2]);
    h = tickHlc(h, 2000); // time advances, counter resets
    assert.deepEqual([h.physical, h.counter], [2000, 0]);
  });

  it("merge lands strictly after both local and remote stamps", () => {
    const local = { physical: 1000, counter: 5, node: NODE_ID };
    const remote = { physical: 1000, counter: 9, node: "web-abc123" };
    const merged = mergeHlc(local, remote, 1000);
    assert.deepEqual([merged.physical, merged.counter], [1000, 10]);
    assert.ok(compareHlc(merged, local) > 0);
    assert.ok(compareHlc(merged, remote) > 0);
    // remote from the future (another cloud's fast clock) pulls us forward
    const ahead = mergeHlc(local, { physical: 5000, counter: 3, node: "web-x" }, 1000);
    assert.deepEqual([ahead.physical, ahead.counter], [5000, 4]);
    // wall clock ahead of both wins with counter 0
    const now = mergeHlc(local, remote, 9000);
    assert.deepEqual([now.physical, now.counter], [9000, 0]);
  });

  it("string sort matches hlc sort", () => {
    const stamps = [
      { physical: 1000, counter: 2, node: NODE_ID },
      { physical: 1000, counter: 10, node: NODE_ID },
      { physical: 999, counter: 99, node: NODE_ID },
      { physical: 1001, counter: 0, node: NODE_ID },
    ];
    const byString = stamps.map(formatHlc).sort();
    const byHlc = [...stamps].sort(compareHlc).map(formatHlc);
    assert.deepEqual(byString, byHlc);
  });
});

describe("fridge notes", () => {
  it("strips links and HTML, caps length", () => {
    assert.equal(clean("<b>hi</b> https://spam.example/x friend", 280), "hi friend");
    assert.equal(clean("x".repeat(500), 280).length, 280);
  });

  it("posts with an hlc stamp, merges client clock, lists newest first", async () => {
    const env = { DB: fakeDb() };
    const post = (body) => fridge.fetch(new Request("https://izzianity27.org/api/notes", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }), env);

    const first = await (await post({ name: "a friend", text: "porch light seen" })).json();
    assert.match(first.note.hlc, /^\d{13}\.\d{6}\.fridge-izzianity27$/);
    assert.equal(first.server_hlc, first.note.hlc);

    // client clock slightly ahead: server merges, note sorts after it
    const clientHlc = formatHlc({ physical: first.note.hlc_physical + 60_000, counter: 7, node: "web-test42" });
    const second = await (await post({ text: "second note", hlc: clientHlc })).json();
    assert.ok(compareHlc(parseHlc(second.note.hlc), parseHlc(clientHlc)) > 0);
    assert.ok(compareHlc(parseHlc(second.note.hlc), parseHlc(first.note.hlc)) > 0);

    const list = await (await fridge.fetch(new Request("https://izzianity27.org/api/notes"), env)).json();
    assert.equal(list.notes[0].text, "second note");
    assert.equal(list.notes[1].text, "porch light seen");
    assert.ok(list.server_hlc);

    const empty = await post({ text: "   " });
    assert.equal(empty.status, 400);
  });

  it("home page: doors, widget, fridge, hlc explanation, lowercase izzie", () => {
    const home = fs.readFileSync(path.join(ROOT, "site/index.html"), "utf8");
    assert.match(home, /fifteen doors, one porch light/);
    assert.match(home, /pollux\.izzianity27\.org\/widget\.js/);
    assert.match(home, /\/api\/notes/);
    assert.match(home, /hybrid logical clock, in plain words/);
    assert.match(home, /id="hlcLive"/);
    assert.match(home, /hlcMerge/);
    assert.doesNotMatch(home, /Izzie/);
    assert.match(home, /href="\.\/give"/);
  });
});
