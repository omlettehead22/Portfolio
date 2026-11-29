// Tonight's moon, worked out from the date: the moon goes round its phases
// every 29.53 days, counted from a known new moon (6 January 2000, 18:14 UTC).
// Good to within about half a day, plenty for naming the phase.

const SYNODIC = 29.530588853; // days
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const NAMES = [
  [1.84566, "new moon"],
  [5.53699, "waxing crescent"],
  [9.22831, "first quarter"],
  [12.91963, "waxing gibbous"],
  [16.61096, "full moon"],
  [20.30228, "waning gibbous"],
  [23.99361, "last quarter"],
  [27.68493, "waning crescent"],
  [Infinity, "new moon"],
];

export function moonPhase(date = new Date()) {
  const days = (date.getTime() - NEW_MOON) / 864e5;
  const age = ((days % SYNODIC) + SYNODIC) % SYNODIC;
  const lit = (1 - Math.cos((2 * Math.PI * age) / SYNODIC)) / 2;
  return { age, lit, name: NAMES.find(([upTo]) => age < upTo)[1] };
}
