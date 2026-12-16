// "Melt timing": the rules. A device heats in bursts; the player packs it with
// phase-change microbeads, which hold it at their melting point while they melt.
// The beads' melting point and melting heat are the published figures from the
// microbeads paper in the library (about 80 J/g at 56 °C, from DSC). Everything
// else (the devices, their heat, how fast they lose it) is made up for the game.
//
// The model is the simplest honest one: the device is one lump with a heat
// capacity, the beads add only their melting heat (not their own warming), and
// the temperature follows from the heat it holds (an enthalpy method), so melting
// and freezing again both happen at the melting point.

export const BEADS = { meltC: 56, joulesPerGram: 80 };
export const STEP = 0.5; // grams the player adds or takes away at a time
export const DT = 0.25; // seconds per step of the model

// Each level: heat capacity C (J/K), start and air temperature, the limit, how
// fast it loses heat to the air (W/K) and its bursts of heat ([from s, to s, W]).
export const LEVELS = [
  {
    id: "pod",
    name: "Sensor pod",
    blurb: "A sealed sensor pod transmits flat out for two minutes.",
    C: 20, startC: 30, airC: 30, limitC: 60, lossWperK: 0,
    bursts: [[0, 120, 8]], endS: 180, maxGrams: 12,
  },
  {
    id: "drone",
    name: "Drone controller",
    blurb: "A drone's motor controller climbs hard for two and a half minutes on a hot day.",
    C: 40, startC: 35, airC: 35, limitC: 65, lossWperK: 0,
    bursts: [[0, 150, 20]], endS: 210, maxGrams: 40,
  },
  {
    id: "radio",
    name: "Radio beacon",
    blurb: "A radio beacon sends two bursts with a two-minute rest between, and loses some heat to the air.",
    C: 20, startC: 25, airC: 25, limitC: 60, lossWperK: 0.15,
    bursts: [[0, 60, 15], [180, 240, 15]], endS: 300, maxGrams: 20,
  },
];

export const powerAt = (level, t) => level.bursts.reduce((p, [a, b, w]) => (t >= a && t < b ? p + w : p), 0);
export const burstEnd = (level) => Math.max(...level.bursts.map((b) => b[1]));
export const heatIn = (level) => level.bursts.reduce((j, [a, b, w]) => j + (b - a) * w, 0);

// Temperature and melted share from the heat held above the start (J).
function state(level, grams, H) {
  const toMelt = level.C * (BEADS.meltC - level.startC);
  const latent = grams * BEADS.joulesPerGram;
  if (H <= toMelt) return { T: level.startC + H / level.C, melted: 0 };
  if (H <= toMelt + latent) return { T: BEADS.meltC, melted: latent > 0 ? (H - toMelt) / latent : 1 };
  return { T: BEADS.meltC + (H - toMelt - latent) / level.C, melted: 1 };
}

// The run: temperature and melted share every second, the peak, and when every bead had melted.
export function run(level, grams) {
  let H = 0;
  let peak = level.startC;
  let allMeltedAt = null;
  const t = [], T = [], melted = [];
  const every = Math.round(1 / DT);
  const steps = Math.round(level.endS / DT);
  for (let k = 0; k <= steps; k++) {
    const now = k * DT;
    const s = state(level, grams, H);
    if (k % every === 0) {
      t.push(now);
      T.push(Math.round(s.T * 100) / 100);
      melted.push(Math.round(s.melted * 1000) / 1000);
    }
    peak = Math.max(peak, s.T);
    if (grams > 0 && s.melted >= 1 && allMeltedAt == null) allMeltedAt = now;
    H += (powerAt(level, now) - level.lossWperK * (s.T - level.airC)) * DT;
  }
  const passed = peak <= level.limitC + 1e-9;
  return { t, T, melted, peak, passed, allMeltedAt, grams };
}

// The fewest grams, in the player's steps, that keep the device under its limit.
export function least(level) {
  for (let g = 0; g <= level.maxGrams + 1e-9; g += STEP) {
    if (run(level, g).passed) return Math.round(g * 10) / 10;
  }
  return null;
}

// Three stars for the least that works, two for within a gram of it, one for any pass.
export function stars(level, grams) {
  if (!run(level, grams).passed) return 0;
  const best = least(level);
  if (grams <= best + 1e-9) return 3;
  return grams <= best + 1 + 1e-9 ? 2 : 1;
}

export const fmtG = (g) => `${g.toFixed(1)} g`;
export const fmtS = (s) => {
  const m = Math.floor(s / 60);
  const r = Math.round(s % 60);
  return m ? `${m}:${String(r).padStart(2, "0")}` : `${r} s`;
};
