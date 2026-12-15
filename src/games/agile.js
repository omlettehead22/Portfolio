// "Beat the optimiser": the rules, kept apart from the window so they can be tested
// (tests/agile.test.mjs). They are the Agile Flex Optimiser's own (its config.yaml):
// a 7 kW charger, so 3.5 kWh a half-hour; the car needs 30 kWh by 07:30 and is
// plugged in from 18:00; a 10 kWh home battery, 5 kW (2.5 kWh a half-hour) each
// way, 90 % round trip, split evenly between charging and discharging; nothing
// exported to the grid; the battery ends the day as full as it started.
// Prices are in pence per kWh; bills are worked out in pence.

export const PER_SLOT = 3.5; // kWh a half-hour on a 7 kW charger
export const NEED = 30; // kWh the car needs by 07:30
export const SLOTS_NEEDED = Math.ceil(NEED / PER_SLOT); // 9: eight full half-hours and a top-up
export const BATTERY = { capacity: 10, perSlot: 2.5, eta: Math.sqrt(0.9) };

// The car's charge in the half-hours picked: 3.5 kWh in each, cheapest first, and
// what's left of the 30 kWh (the top-up) in the dearest one. This is how the
// optimiser would share 30 kWh between the same half-hours, so a player who picks
// its half-hours gets its bill exactly.
export function carCharge(prices, picks, need = NEED) {
  const kwh = new Array(prices.length).fill(0);
  let left = need;
  for (const i of [...picks].sort((a, b) => prices[a] - prices[b] || a - b)) {
    const e = Math.min(PER_SLOT, left);
    kwh[i] = e;
    left -= e;
    if (left <= 1e-9) break;
  }
  return { kwh, short: Math.max(0, left) };
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const cost = (prices, kwh) => sum(prices.map((p, i) => p * kwh[i]));

// Level 1: the night from 18:00 to 07:30, the car only.
export function nightBill(prices, picks) {
  const { kwh, short } = carCharge(prices, picks);
  return { pence: cost(prices, kwh), kwh, short };
}

// The best possible: the cheapest half-hours. Ties go to the earlier one.
export function bestPicks(prices, n = SLOTS_NEEDED) {
  return prices
    .map((p, i) => [p, i])
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .slice(0, n)
    .map(([, i]) => i)
    .sort((a, b) => a - b);
}

// Plugging in and charging straight away, as a car does with no timer: the
// optimiser's baseline. The top-up is the last half-hour.
export function plugInBill(prices) {
  const kwh = new Array(prices.length).fill(0);
  let left = NEED;
  for (let i = 0; i < prices.length && left > 1e-9; i++) {
    kwh[i] = Math.min(PER_SLOT, left);
    left -= kwh[i];
  }
  return { pence: cost(prices, kwh), kwh };
}

// Bills are shown to the penny, so a plan matches the best when it rounds to the same penny.
export const samePenny = (a, b) => Math.round(a) === Math.round(b);

// Level 2: a whole day from 16:00, the car (plugged in 18:00 to 07:30) and the
// home battery. battery[i] is "" (idle), "charge" or "power" (run the house and
// the car). Charging takes at most 2.5 kWh and never past full; powering gives
// at most 2.5 kWh, never more than the house and car are using (no export) and
// never more than is stored.
export function dayBill(day, carPicks, battery) {
  const prices = day.map((s) => s.price);
  const plugged = day.map((s) => s.plugged);
  const picks = carPicks.filter((i) => plugged[i]);
  const { kwh: ev, short } = carCharge(prices, picks);
  const { capacity, perSlot, eta } = BATTERY;
  let soc = capacity;
  let pence = 0;
  const socs = [];
  const flows = [];
  for (let i = 0; i < day.length; i++) {
    let charge = 0;
    let discharge = 0;
    if (battery[i] === "charge") {
      charge = Math.max(0, Math.min(perSlot, (capacity - soc) / eta));
      soc += charge * eta;
    } else if (battery[i] === "power") {
      discharge = Math.max(0, Math.min(perSlot, day[i].house + ev[i], soc * eta));
      soc -= discharge / eta;
    }
    const grid = day[i].house + ev[i] + charge - discharge;
    pence += day[i].price * grid;
    socs.push(soc);
    flows.push({ ev: ev[i], charge, discharge, grid });
  }
  return { pence, ev, short, socs, flows, endsFull: soc >= capacity - 1e-6 };
}

// The optimiser's real plan for the bundled day, priced by the same rules: the
// tests check this equals the bill its back-test recorded.
export function planBill(day) {
  return sum(day.map((s) => s.price * (s.house + s.ev + s.charge - s.discharge)));
}

// Level 2's starting point: the car charging as soon as it's plugged in, no battery.
export function dayPlugInBill(day) {
  const first = day.findIndex((s) => s.plugged);
  const picks = [];
  for (let i = first; i < day.length && picks.length < SLOTS_NEEDED; i++) if (day[i].plugged) picks.push(i);
  // charging straight away fills in time order, top-up last
  const prices = day.map((s) => s.price);
  const kwh = new Array(day.length).fill(0);
  let left = NEED;
  for (const i of picks) {
    kwh[i] = Math.min(PER_SLOT, left);
    left -= kwh[i];
  }
  return sum(day.map((s, i) => s.price * (s.house + kwh[i])));
}

// London clock time of an instant, "HH:MM" (Agile half-hours are set on London time).
const london = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const londonTime = (iso) => london.format(new Date(iso));

// Plugged in from 18:00 until 07:30, London time.
export function isPlugged(iso) {
  const [h, m] = londonTime(iso).split(":").map(Number);
  return h >= 18 || h < 7 || (h === 7 && m < 30);
}

// Pence to "£1.04", "−£1.04".
export const pounds = (p) => `${p < -0.5 ? "−" : ""}£${Math.abs(p / 100).toFixed(2)}`;
