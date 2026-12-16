// Melt timing: the model against the sums it should agree with.
import { test } from "node:test";
import assert from "node:assert/strict";
import { BEADS, LEVELS, STEP, run, least, stars, heatIn } from "../src/games/melt.js";

const [pod, drone, radio] = LEVELS;

test("the beads are the paper's: about 80 J/g, melting at 56 °C", () => {
  assert.equal(BEADS.joulesPerGram, 80);
  assert.equal(BEADS.meltC, 56);
});

test("with no beads, a device that loses no heat warms by its heat over its heat capacity", () => {
  for (const L of [pod, drone]) {
    assert.ok(Math.abs(run(L, 0).peak - (L.startC + heatIn(L) / L.C)) < 1e-6, L.id);
  }
});

test("with no heat lost, the least is what the energy balance says, rounded up to a step", () => {
  for (const L of [pod, drone]) {
    const exact = (heatIn(L) - L.C * (L.limitC - L.startC)) / BEADS.joulesPerGram;
    assert.equal(least(L), Math.ceil(exact / STEP - 1e-9) * STEP, L.id);
  }
  assert.equal(least(pod), 4.5);
});

test("more beads never make it hotter, and every level can be passed", () => {
  for (const L of LEVELS) {
    let last = Infinity;
    for (let g = 0; g <= L.maxGrams; g += STEP) {
      const p = run(L, g).peak;
      assert.ok(p <= last + 1e-9, `${L.id} ${g} g`);
      last = p;
    }
    const best = least(L);
    assert.ok(best != null && best > 0 && best < L.maxGrams, L.id);
    assert.ok(!run(L, best - STEP).passed, L.id);
  }
});

test("while they melt the beads hold the device at 56 °C", () => {
  const r = run(pod, 6);
  r.melted.forEach((m, i) => {
    if (m > 0 && m < 1) assert.equal(r.T[i], BEADS.meltC);
  });
});

test("the beacon's beads freeze again in the rest and work twice", () => {
  const r = run(radio, least(radio));
  assert.ok(r.melted[60] > 0 && r.melted[170] < r.melted[60]);
  assert.ok(least(radio) * BEADS.joulesPerGram < heatIn(radio) - radio.C * (radio.limitC - radio.startC));
});

test("stars: three for the least, two within a gram, one for any pass", () => {
  const b = least(pod);
  assert.equal(stars(pod, b), 3);
  assert.equal(stars(pod, b + 1), 2);
  assert.equal(stars(pod, b + 2), 1);
  assert.equal(stars(pod, b - STEP), 0);
});
