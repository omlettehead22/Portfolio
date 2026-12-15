// Live data about Britain's electricity, for the energy board on the street,
// the turbines and the van's charger. Two free public sources, no keys:
//
//   - Carbon Intensity API (National Energy System Operator, CC BY 4.0):
//     the grid's carbon intensity now, and the share of power from wind.
//   - Octopus Energy's public API: the Agile Octopus unit price for this
//     half-hour in the London region (C), and today's other prices.
//
// Nothing is made up: if a source can't be reached, its value is null and the
// board says so. Refreshed every half-hour while the page is open.

import { londonTime } from "./games/agile.js";

const CI = "https://api.carbonintensity.org.uk";
const OCTOPUS = "https://api.octopus.energy/v1";
export const AGILE_REGION = { code: "C", name: "London" };
const AGILE_FALLBACK = "AGILE-24-10-01";

async function json(url) {
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  return res.json();
}

async function carbon() {
  const now = (await json(`${CI}/intensity`)).data?.[0];
  const value = now?.intensity?.actual ?? now?.intensity?.forecast;
  if (typeof value !== "number") return null;
  return { value, index: now.intensity.index, from: now.from, to: now.to };
}

async function wind() {
  const mix = (await json(`${CI}/generation`)).data?.generationmix;
  const w = mix?.find((m) => m.fuel === "wind");
  return typeof w?.perc === "number" ? { percent: w.perc } : null;
}

// The current Agile Octopus product: the import tariff named "Agile Octopus".
async function agileProduct() {
  try {
    const list = await json(`${OCTOPUS}/products/?brand=OCTOPUS_ENERGY&is_variable=true&page_size=100`);
    const p = list.results?.find((r) => r.display_name === "Agile Octopus" && r.direction === "IMPORT");
    return p?.code ?? AGILE_FALLBACK;
  } catch {
    return AGILE_FALLBACK;
  }
}

async function agile() {
  const code = await agileProduct();
  const tariff = `E-1R-${code}-${AGILE_REGION.code}`;
  const now = new Date();
  const from = new Date(now);
  from.setHours(0, 0, 0, 0);
  const to = new Date(from.getTime() + 24 * 3600e3);
  const rates = (
    await json(
      `${OCTOPUS}/products/${code}/electricity-tariffs/${tariff}/standard-unit-rates/?period_from=${from.toISOString()}&period_to=${to.toISOString()}&page_size=100`
    )
  ).results;
  const current = rates?.find((r) => new Date(r.valid_from) <= now && now < new Date(r.valid_to));
  if (!current) return null;
  // "cheap" means in the cheapest third of today's half-hours
  const sorted = rates.map((r) => r.value_inc_vat).sort((a, b) => a - b);
  const third = sorted[Math.floor((sorted.length - 1) / 3)];
  // today's prices in time order, for the board's curve
  const today = rates
    .map((r) => ({ from: r.valid_from, to: r.valid_to, price: r.value_inc_vat }))
    .sort((a, b) => new Date(a.from) - new Date(b.from));
  const low = today.reduce((a, b) => (b.price < a.price ? b : a));
  const high = today.reduce((a, b) => (b.price > a.price ? b : a));
  return {
    today,
    third,
    low,
    high,
    price: current.value_inc_vat,
    cheap: current.value_inc_vat <= third,
    from: current.valid_from,
    to: current.valid_to,
    region: AGILE_REGION.name,
    product: code,
  };
}

// The night for "Beat the optimiser" (src/ui/agilegame.js): the Agile prices from
// 18:00 to 07:30 London time. Tonight's once Octopus has published them (around
// 16:00, for the next day), otherwise last night's. Throws if they can't be had;
// the game then uses the real night bundled with it, and says so.
export async function agileNight(now = new Date()) {
  const code = await agileProduct();
  const tariff = `E-1R-${code}-${AGILE_REGION.code}`;
  const from = new Date(now.getTime() - 40 * 3600e3);
  const to = new Date(now.getTime() + 40 * 3600e3);
  const rates = (
    await json(
      `${OCTOPUS}/products/${code}/electricity-tariffs/${tariff}/standard-unit-rates/?period_from=${from.toISOString()}&period_to=${to.toISOString()}&page_size=250`
    )
  ).results;
  if (!rates?.length) throw new Error("no Agile prices");
  const at = new Map(rates.map((r) => [new Date(r.valid_from).getTime(), r.value_inc_vat]));
  const hhmm = (ms) => londonTime(new Date(ms).toISOString());
  // nights that start at 18:00 London time, latest first, no later than today's
  const starts = [...at.keys()].filter((ms) => hhmm(ms) === "18:00" && ms <= now.getTime() + 12 * 3600e3).sort((a, b) => b - a);
  for (const start of starts) {
    const slots = [];
    let ms = start;
    while (slots.length < 30 && at.has(ms) && !(slots.length && hhmm(ms) === "07:30")) {
      slots.push({ from: new Date(ms).toISOString(), price: at.get(ms) });
      ms += 30 * 60e3;
    }
    // complete: it reached 07:30 without a gap
    if (hhmm(ms) === "07:30" && slots.length >= 25) return { slots, product: code, region: AGILE_REGION.name };
  }
  throw new Error("no complete night of Agile prices yet");
}

const settle = (p) => p.then((v) => v, () => null);

// Everything at once; each part null if it couldn't be had.
export async function fetchGrid() {
  const [c, w, a] = await Promise.all([settle(carbon()), settle(wind()), settle(agile())]);
  return { carbon: c, wind: w, agile: a, at: new Date() };
}

// Call onData now and every half-hour (only fetching while the page is visible).
export function watchGrid(onData) {
  let last = 0;
  const tick = async () => {
    if (document.hidden || Date.now() - last < 25 * 60e3) return;
    last = Date.now();
    onData(await fetchGrid());
  };
  tick();
  setInterval(tick, 60e3);
  document.addEventListener("visibilitychange", tick);
}
