// "Keep the pack cool": the rules, as plain functions over PackTherm's road-trip
// study (public/games/pack_study.json, made by tools/make_pack_study.py from the
// study PackTherm's README is built on). Nothing here simulates: every design the
// player can build is one PackTherm ran, and its figures are PackTherm's own.

export const COOLING = [
  { id: "none", name: "None", long: "no cooling" },
  { id: "air", name: "Air", long: "forced air between the cells" },
  { id: "bottom", name: "Cold plate", long: "a liquid cold plate under the cells" },
  { id: "ribbon", name: "Side ribbon", long: "a liquid ribbon along the cells' sides" },
];
export const FILLERS = [
  { id: "none", name: "None", long: "no filler" },
  { id: "RT42", name: "RT42", long: "RT42 wax (melts at 42 °C)" },
  { id: "RT31", name: "RT31", long: "RT31 wax (melts at 31 °C)" },
  { id: "RT31-EG", name: "RT31 + graphite", long: "RT31 wax with graphite" },
];
export const PRIZES = {
  lightest: { pick: "lightest", name: "Lightest pack that passes" },
  energy: { pick: "lowest_energy", name: "Least cooling energy" },
};

const same = (a, b) => Math.abs(a - b) < 1e-9;

// What the bench offers for a cooling type, from the designs PackTherm ran.
export function options(data, topology) {
  const ds = data.designs.filter((d) => d.topology === topology);
  const uniq = (xs) => [...new Set(xs)];
  return {
    flows: uniq(ds.map((d) => d.flow)).filter((f) => f > 0).sort((a, b) => a - b),
    fillers: FILLERS.map((f) => f.id).filter((f) => ds.some((d) => d.filler === f)),
    chiller: uniq(ds.map((d) => d.chiller)).length > 1,
  };
}

// A choice made whole: anything the cooling type doesn't offer falls back to what it does.
export function settle(data, choice) {
  const o = options(data, choice.topology);
  const flow = o.flows.length ? (o.flows.some((f) => same(f, choice.flow)) ? choice.flow : o.flows[0]) : 0;
  const filler = o.fillers.includes(choice.filler) ? choice.filler : o.fillers[0];
  const chiller = o.chiller ? Boolean(choice.chiller) : false;
  return { topology: choice.topology, flow, filler, chiller };
}

export function find(data, choice) {
  const c = settle(data, choice);
  return data.designs.find(
    (d) => d.topology === c.topology && same(d.flow, c.flow) && d.filler === c.filler && d.chiller === c.chiller
  );
}

export const choiceOf = (d) => ({ topology: d.topology, flow: d.flow, filler: d.filler, chiller: d.chiller });

// fail: breaks a limit; fragile: passes, but not once the cells have aged (PackTherm's
// re-check at worst-case resistance); pass: passes, and didn't fail that re-check
// (PackTherm runs it only on the trade-off front; T_peak_worst_C is null for the rest).
export function verdict(d) {
  if (!d.feasible) return "fail";
  return d.robust ? "pass" : "fragile";
}
export const reasons = (d) => (d.fail ? d.fail.split(" · ").map((r) => r.trim()).filter(Boolean) : []);

export const passing = (data) => data.designs.filter((d) => verdict(d) === "pass");
export const pickDesign = (data, prize) => data.designs.find((d) => d.design === data.picks[PRIZES[prize].pick]);
export const prizeOf = (data, d) =>
  Object.keys(PRIZES).filter((k) => data.picks[PRIZES[k].pick] === d.design);

export function describe(d) {
  const cool = COOLING.find((c) => c.id === d.topology).long;
  const parts = [cool];
  if (d.flow > 0) parts.push(`${d.flow} g/s per cell`);
  parts.push(FILLERS.find((f) => f.id === d.filler).long);
  if (d.chiller) parts.push("a chiller");
  return parts.join(", ");
}

// Percents as PackTherm's README writes them: mass to one place, energy to two.
export const massPct = (x) => `${x.toFixed(1)} %`;
export const energyPct = (x) => `${x.toFixed(2)} %`;
export const degC = (x) => `${x.toFixed(1)} °C`;
export const hm = (min) => {
  const m = Math.round(min);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")} min`;
};

// The stage of the trip at minute t.
export function stage(data, t) {
  const { drive_end_min: a, charge_end_min: b } = data.stages;
  return t < a ? "Motorway, 130 km/h" : t < b ? "Rapid charging" : "Parked";
}
