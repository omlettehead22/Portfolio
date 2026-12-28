// Keep the pack cool: the rules against PackTherm's road-trip study.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  options, settle, find, choiceOf, verdict, reasons, passing, pickDesign, prizeOf, describe, massPct, energyPct, hm,
} from "../src/games/pack.js";

const data = JSON.parse(readFileSync(new URL("../public/games/pack_study.json", import.meta.url)));

test("the study PackTherm's README describes: 39 designs, 23 feasible", () => {
  assert.equal(data.designs.length, 39);
  assert.equal(data.designs.filter((d) => d.feasible).length, 23);
  assert.equal(data.T_limit_C, 45);
  assert.equal(data.ambient_C, 35);
});

test("every design PackTherm ran can be built on the bench, and only those", () => {
  for (const d of data.designs) assert.equal(find(data, choiceOf(d)), d, d.design);
  const built = new Set();
  for (const topology of ["none", "air", "bottom", "ribbon"]) {
    const o = options(data, topology);
    for (const flow of o.flows.length ? o.flows : [0])
      for (const filler of o.fillers)
        for (const chiller of o.chiller ? [false, true] : [false]) {
          const d = find(data, { topology, flow, filler, chiller });
          assert.ok(d, `${topology} ${flow} ${filler} ${chiller}`);
          built.add(d.design);
        }
  }
  assert.equal(built.size, 39);
});

test("a choice the cooling type doesn't offer falls back to one it does", () => {
  const c = settle(data, { topology: "air", flow: 0.02, filler: "RT42", chiller: true });
  assert.equal(c.filler, "none");
  assert.equal(c.chiller, false);
  assert.ok(options(data, "air").flows.includes(c.flow));
  assert.equal(settle(data, { topology: "none", flow: 0.3, filler: "RT42", chiller: true }).flow, 0);
});

test("the prizes are PackTherm's picks, and each is the best of the designs that pass", () => {
  const pass = passing(data);
  assert.equal(pass.length, data.designs.filter((d) => d.feasible && d.robust).length);
  const light = pickDesign(data, "lightest");
  const energy = pickDesign(data, "energy");
  assert.equal(light.design, "air 0.15 g/s, no filler");
  assert.equal(energy.design, "ribbon 0.02 g/s, 3.5 mm gap, RT42");
  assert.equal(verdict(light), "pass");
  assert.equal(verdict(energy), "pass");
  const minMass = Math.min(...pass.map((d) => d.mass_pct));
  assert.ok(light.mass_pct <= minMass + 1e-9);
  const atMin = pass.filter((d) => d.mass_pct <= minMass + 1e-9);
  assert.ok(atMin.every((d) => d.energy_pct >= light.energy_pct));
  assert.ok(pass.every((d) => d.energy_pct >= energy.energy_pct));
  assert.notEqual(light, energy);
  for (const d of data.designs) {
    const p = prizeOf(data, d);
    assert.deepEqual(p, d === light ? ["lightest"] : d === energy ? ["energy"] : []);
  }
});

test("the README's figures: picks, and an uncooled pack that can't be charged", () => {
  const light = pickDesign(data, "lightest");
  const energy = pickDesign(data, "energy");
  assert.equal(massPct(light.mass_pct), "1.8 %");
  assert.equal(energyPct(light.energy_pct), "0.19 %");
  assert.equal(massPct(energy.mass_pct), "19.9 %");
  assert.equal(energyPct(energy.energy_pct), "0.09 %");
  const sealed = find(data, { topology: "none", filler: "none" });
  assert.equal(verdict(sealed), "fail");
  assert.ok(reasons(sealed).includes("not charged"));
  assert.equal(Math.round(sealed.T_peak_C), 56);
});

test("a design that passes only while the cells are new is told apart", () => {
  // the README: "a 0.02 g/s cold plate fails at worst-case resistance even with RT42"
  const plate = find(data, { topology: "bottom", flow: 0.02, filler: "RT42", chiller: false });
  assert.equal(verdict(plate), "fragile");
  assert.ok(plate.T_peak_worst_C > data.T_limit_C);
});

test("every trace is the hottest cell's run: it reaches the design's peak", () => {
  for (const d of data.designs) {
    const peak = Math.max(...d.T_C.filter((t) => t != null));
    assert.ok(Math.abs(peak - d.T_peak_C) <= 0.15, `${d.design}: ${peak} against ${d.T_peak_C}`);
    assert.equal(d.t_min.length, d.T_C.length);
  }
  assert.ok(data.stages.drive_end_min > 0 && data.stages.charge_end_min > data.stages.drive_end_min);
});

test("words and times", () => {
  assert.equal(describe(pickDesign(data, "energy")), "a liquid ribbon along the cells' sides, 0.02 g/s per cell, RT42 wax (melts at 42 °C)");
  assert.equal(hm(35.7), "36 min");
  assert.equal(hm(130.1), "2 h 10 min");
});
