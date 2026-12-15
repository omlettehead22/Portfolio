// agileNight (src/grid.js) picks the right night from what Octopus has published.
// Octopus is stood in for by real Agile prices around the bundled day.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agileNight } from "../src/grid.js";
import { londonTime } from "../src/games/agile.js";

const day = JSON.parse(readFileSync(new URL("../public/games/agile_day.json", import.meta.url)));

// Octopus answers: the product list, then the rates published by `published` (ms)
function octopus(rates, published) {
  globalThis.fetch = async (url) => {
    const u = String(url);
    const body = u.includes("standard-unit-rates")
      ? { results: rates.filter((r) => Date.parse(r.valid_from) < published).reverse() } // newest first, as Octopus sends
      : { results: [{ display_name: "Agile Octopus", direction: "IMPORT", code: "AGILE-24-10-01" }] };
    return { ok: true, json: async () => body };
  };
}

// The bundled day's 48 half-hours, then a second copy a day later (prices made up only for this test's structure)
const base = day.slots.map((s) => ({ valid_from: new Date(s.from).toISOString(), value_inc_vat: s.price }));
const extend = (n) => base.concat(Array.from({ length: n }, (_, i) => ({ valid_from: new Date(Date.parse(base.at(-1).valid_from) + (i + 1) * 1800e3).toISOString(), value_inc_vat: 10 })));

test("in the evening, tonight's night: 18:00 to 07:30, 27 half-hours", async () => {
  octopus(extend(0), Infinity);
  const now = new Date("2026-09-19T21:00:00+01:00");
  const n = await agileNight(now);
  assert.equal(n.slots.length, 27);
  assert.equal(londonTime(n.slots[0].from), "18:00");
  assert.equal(londonTime(n.slots.at(-1).from), "07:00");
  assert.equal(n.slots[0].price, 32.95);
});

test("an incomplete night isn't used", async () => {
  // published only up to 19 Sep 23:00: tonight is incomplete, and there is no earlier night in the data
  octopus(extend(0), Date.parse("2026-09-19T23:00:00+01:00"));
  await assert.rejects(agileNight(new Date("2026-09-19T12:00:00+01:00")));
});

test("before tonight's are complete, last night's", async () => {
  // a second day after the bundled one, published only to 23:00 on the 20th: the 20th's night is incomplete
  octopus(extend(48), Date.parse("2026-09-20T23:00:00+01:00"));
  const n = await agileNight(new Date("2026-09-20T12:00:00+01:00"));
  assert.equal(n.slots[0].from, new Date("2026-09-19T18:00:00+01:00").toISOString());
  assert.equal(n.slots.length, 27);
});

test("a night must run to 07:30 without a gap", async () => {
  const gappy = extend(0).filter((r, i) => i !== 20);
  octopus(gappy, Infinity);
  await assert.rejects(agileNight(new Date("2026-09-19T21:00:00+01:00")));
});
