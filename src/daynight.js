import { DAY, SUN, HORIZON, CYCLE_SECONDS } from "./config.js";

const NAMED = { dawn: 6.5, day: 12, dusk: 18.5, night: 23 };

// ?time=21.5, ?time=dusk or ?time=cycle in the address overrides the clock.
const param = new URLSearchParams(window.location.search).get("time");
const fixedHour = param in NAMED ? NAMED[param] : param !== null && param !== "cycle" && !Number.isNaN(Number(param)) ? Number(param) % 24 : null;
const cycling = param === "cycle";
const startedAt = performance.now();

// The hour of day as a decimal, e.g. 18.5 for half past six in the evening.
// The finished lab kit lets the visitor pick the time of day (T): this wins
// over the clock and ?time= until set back to null.
let chosenHour = null;
export function setChosenHour(hour) {
  chosenHour = hour;
}

export function currentHour() {
  if (chosenHour !== null) return chosenHour;
  if (fixedHour !== null) return fixedHour;
  if (cycling) return (((performance.now() - startedAt) / 1000 / CYCLE_SECONDS) * 24 + 5) % 24;
  const now = new Date();
  return sceneHour(now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600, now);
}

// --- real sunrise and sunset ---------------------------------------------------
// The DAY timetable in config.js is drawn for a sunrise at SCENE_RISE and a
// sunset at SCENE_SET. Real days are longer in summer and shorter in winter,
// so the clock is stretched to fit: today's real sunrise becomes SCENE_RISE,
// today's real sunset SCENE_SET, and the night between is squeezed to match.
//
// Where: London for visitors on London time; elsewhere a latitude of 51.5° on
// the visitor's own time-zone meridian (the page can't know where they are).
const SCENE_RISE = 6.5;
const SCENE_SET = 18.5;
const LONDON = { lat: 51.5074, lon: -0.1278 };

function place() {
  try {
    if (Intl.DateTimeFormat().resolvedOptions().timeZone === "Europe/London") return LONDON;
  } catch {
    /* fall through */
  }
  const year = new Date().getFullYear();
  // the standard (winter) offset, so summer time doesn't shift the meridian
  const standard = Math.max(new Date(year, 0, 1).getTimezoneOffset(), new Date(year, 6, 1).getTimezoneOffset());
  return { lat: LONDON.lat, lon: (-standard / 60) * 15 };
}

const rad = Math.PI / 180;
// Sunrise and sunset for a day, as local hours (the usual sunrise equation;
// accurate to a minute or two). Null in polar day or night.
export function sunTimes(date = new Date(), { lat, lon } = place()) {
  const noon = new Date(date);
  noon.setHours(12, 0, 0, 0);
  const n = Math.round(noon.getTime() / 864e5 + 2440587.5 - 2451545.0);
  const js = n - lon / 360;
  const M = (357.5291 + 0.98560028 * js) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const L = (M + C + 180 + 102.9372) % 360;
  const transit = 2451545.0 + js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * L * rad);
  const dec = Math.asin(Math.sin(L * rad) * Math.sin(23.4397 * rad));
  const cosW = (Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec));
  if (cosW < -1 || cosW > 1) return null;
  const w = Math.acos(cosW) / rad / 360;
  const hourOf = (jd) => {
    const d = new Date((jd - 2440587.5) * 864e5);
    return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600;
  };
  return { rise: hourOf(transit - w), set: hourOf(transit + w) };
}

let today = null;
// A real hour of the day, stretched onto the scene's timetable.
export function sceneHour(hour, date = new Date()) {
  const key = date.toDateString();
  if (today?.key !== key) today = { key, sun: sunTimes(date) };
  const sun = today.sun;
  if (!sun || !(sun.rise < sun.set)) return hour;
  const { rise, set } = sun;
  if (hour >= rise && hour <= set) return SCENE_RISE + ((hour - rise) / (set - rise)) * (SCENE_SET - SCENE_RISE);
  // the night: from sunset round midnight to sunrise
  const nightReal = 24 - (set - rise);
  const nightScene = 24 - (SCENE_SET - SCENE_RISE);
  const into = (hour - set + 24) % 24;
  return (SCENE_SET + (into / nightReal) * nightScene) % 24;
}

export const isCycling = () => cycling;

const channels = (c) => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
const pack = (r, g, b) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);

export function mix(a, b, t) {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  return pack(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}

export function multiply(a, b) {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  return pack((ar * br) / 255, (ag * bg) / 255, (ab * bb) / 255);
}

// Everything the scene needs to know about the light at a given hour.
export function lightAt(hour) {
  let i = DAY.findIndex((k) => k.hour > hour);
  if (i <= 0) i = DAY.length - 1;
  const a = DAY[i - 1];
  const b = DAY[i];
  const t = (hour - a.hour) / (b.hour - a.hour);
  const lerp = (key) => a[key] + (b[key] - a[key]) * t;

  const light = mix(a.light, b.light, t);
  const night = lerp("night");
  const dayLength = SUN.set - SUN.rise;
  return {
    sky: mix(a.sky, b.sky, t),
    // where the sky meets the hills: whatever colour the hills layer shows there
    horizon: mix(multiply(HORIZON.day, light), HORIZON.night, night),
    light,
    night,
    stars: lerp("stars"),
    glow: lerp("glow"),
    // 0 at rising, 1 at setting; outside 0-1 the body is below the horizon
    sun: (hour - SUN.rise) / dayLength,
    moon: ((hour - SUN.set + 24) % 24) / (24 - dayLength),
  };
}
