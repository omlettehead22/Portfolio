// The "Beat the optimiser" rules against the Agile Flex Optimiser's own results
// for the bundled day. Run with: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  NEED, SLOTS_NEEDED, carCharge, nightBill, bestPicks, plugInBill, samePenny,
  dayBill, planBill, dayPlugInBill, isPlugged, londonTime, pounds,
} from "../src/games/agile.js";

const data = JSON.parse(readFileSync(new URL("../public/games/agile_day.json", import.meta.url)));
const day = data.slots.map((s) => ({ ...s, plugged: isPlugged(s.from) }));
const night = day.filter((s) => s.plugged);
const prices = night.map((s) => s.price);

test("the day is 16:00 to 16:00 London time, plugged in 18:00 to 07:30", () => {
  assert.equal(day.length, 48);
  assert.equal(londonTime(day[0].from), "16:00");
  assert.equal(night.length, 27);
  assert.equal(londonTime(night[0].from), "18:00");
  assert.equal(londonTime(night.at(-1).from), "07:00");
});

test("the car gets exactly 30 kWh from nine half-hours, the top-up in the dearest", () => {
  const picks = bestPicks(prices);
  assert.equal(picks.length, SLOTS_NEEDED);
  const { kwh, short } = carCharge(prices, picks);
  assert.equal(short, 0);
  assert.ok(Math.abs(kwh.reduce((a, b) => a + b) - NEED) < 1e-9);
  const dearest = picks.reduce((a, b) => (prices[b] > prices[a] ? b : a));
  assert.equal(kwh[dearest], 2);
});

test("eight half-hours aren't enough", () => {
  assert.equal(nightBill(prices, bestPicks(prices, 8)).short, 2);
});

test("level 1: plugging in at 18:00 costs £6.13, the best earns £1.04", () => {
  assert.equal(pounds(plugInBill(prices).pence), "£6.13");
  assert.equal(pounds(nightBill(prices, bestPicks(prices)).pence), "−£1.04");
});

test("no nine half-hours beat the cheapest nine", () => {
  const best = nightBill(prices, bestPicks(prices)).pence;
  // swap each pick for each other half-hour: never cheaper
  const picks = bestPicks(prices);
  for (let k = 0; k < picks.length; k++) {
    for (let j = 0; j < prices.length; j++) {
      if (picks.includes(j)) continue;
      const alt = picks.map((p, i) => (i === k ? j : p));
      assert.ok(nightBill(prices, alt).pence >= best - 1e-9);
    }
  }
});

test("matching is to the penny", () => {
  assert.ok(samePenny(-103.675, -103.6));
  assert.ok(!samePenny(-103.675, -102.4));
});

test("level 2: the optimiser's real plan, priced by the game's rules, is its recorded bill", () => {
  assert.ok(Math.abs(planBill(day) - data.optimiser_cost_p) < 0.01, `${planBill(day)} vs ${data.optimiser_cost_p}`);
  assert.equal(pounds(data.optimiser_cost_p), "−£1.56");
});

test("level 2: plugging in with no battery is the back-test's baseline", () => {
  assert.ok(Math.abs(dayPlugInBill(day) - data.baseline_cost_p) < 0.01, `${dayPlugInBill(day)} vs ${data.baseline_cost_p}`);
});

test("level 2: the battery keeps to its limits and the no-export rule", () => {
  const charge = day.map(() => "charge");
  const r = dayBill(day, bestPicks(night.map((s) => s.price)).map((i) => day.indexOf(night[i])), charge);
  assert.ok(r.socs.every((s) => s <= 10 + 1e-9));
  const power = day.map(() => "power");
  const p = dayBill(day, [], power);
  assert.ok(p.flows.every((f) => f.grid >= -1e-9), "never exports");
  assert.ok(p.socs.every((s) => s >= -1e-9), "never below empty");
  assert.ok(!p.endsFull, "draining all day doesn't end full");
});

test("level 2: a plan can't beat the optimiser", () => {
  const nightIdx = day.map((s, i) => (s.plugged ? i : -1)).filter((i) => i >= 0);
  const car = bestPicks(nightIdx.map((i) => day[i].price)).map((k) => nightIdx[k]);
  const plan = day.map((s, i) => (s.price > 20 ? "power" : s.price < -3 ? "charge" : ""));
  const r = dayBill(day, car, plan);
  assert.ok(r.endsFull);
  assert.ok(r.pence >= data.optimiser_cost_p - 0.01, `${r.pence} vs ${data.optimiser_cost_p}`);
});
