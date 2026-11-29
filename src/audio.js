// Tiny synthesised sounds: no audio files to download.
// Sound is off until the visitor turns it on.
//
//   - effects: short tones and noise bursts (play(name))
//   - ambience: a soft wind bed, with crickets at night (setAmbience)
//
// Every sound has a short fade in and out so its edges never click.

let ctx = null;
let enabled = false;
let master = null;
let noise = null;

// tone notes: { from, to (Hz), at, len (s), type?, vol? }
// noise notes: { noise: true, freq (band-pass centre), q, at, len, vol? }
const SOUNDS = {
  jump: [{ from: 320, to: 560, at: 0, len: 0.12 }],
  open: [
    { from: 440, to: 440, at: 0, len: 0.08 },
    { from: 660, to: 660, at: 0.08, len: 0.12 },
  ],
  // a soft rustle for turning a page
  page: [
    { from: 900, to: 500, at: 0, len: 0.05 },
    { from: 700, to: 300, at: 0.05, len: 0.08 },
  ],
  close: [
    { from: 660, to: 660, at: 0, len: 0.08 },
    { from: 440, to: 440, at: 0.08, len: 0.12 },
  ],
  // a footstep on stone: a short, dull scuff
  step: [{ noise: true, freq: 900, q: 1.2, at: 0, len: 0.045, vol: 0.09 }],
  // landing: a low thump with a scuff on top
  land: [
    { from: 150, to: 60, at: 0, len: 0.09, type: "sine", vol: 0.12 },
    { noise: true, freq: 700, q: 0.9, at: 0, len: 0.07, vol: 0.1 },
  ],
  // a door comes within reach: one soft, high blip
  near: [{ from: 990, to: 1180, at: 0, len: 0.07, type: "triangle", vol: 0.04 }],
  // a project seen for the first time: its bulb turns to a star
  visit: [
    { from: 784, to: 784, at: 0, len: 0.1, type: "triangle", vol: 0.06 },
    { from: 1047, to: 1047, at: 0.08, len: 0.1, type: "triangle", vol: 0.06 },
    { from: 1568, to: 1568, at: 0.16, len: 0.22, type: "triangle", vol: 0.05 },
  ],
  // every project visited: a rising arpeggio and a held chord
  fanfare: [
    { from: 523, to: 523, at: 0, len: 0.12, vol: 0.045 },
    { from: 659, to: 659, at: 0.12, len: 0.12, vol: 0.045 },
    { from: 784, to: 784, at: 0.24, len: 0.12, vol: 0.045 },
    { from: 1047, to: 1047, at: 0.36, len: 0.5, type: "triangle", vol: 0.06 },
    { from: 659, to: 659, at: 0.36, len: 0.5, type: "triangle", vol: 0.04 },
    { from: 784, to: 784, at: 0.36, len: 0.5, type: "triangle", vol: 0.04 },
  ],
  // a camera shutter, for a postcard
  shutter: [
    { noise: true, freq: 2600, q: 1.5, at: 0, len: 0.03, vol: 0.08 },
    { noise: true, freq: 1800, q: 1.5, at: 0.07, len: 0.04, vol: 0.07 },
  ],
  // a firework bursting far off
  pop: [
    { noise: true, freq: 500, q: 0.7, at: 0, len: 0.25, vol: 0.06 },
    { from: 90, to: 50, at: 0, len: 0.18, type: "sine", vol: 0.05 },
  ],
};

const FADE = 0.005; // seconds of fade at each end of every sound

function ensure() {
  if (ctx) return true;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  master = ctx.createGain();
  master.connect(ctx.destination);
  // two seconds of white noise, shared by every noisy sound
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return true;
}

export function setSound(on) {
  enabled = on;
  if (on && !ensure()) return;
  if (on && ctx.state === "suspended") ctx.resume();
  if (on) play("open");
  updateAmbience();
}

export const soundOn = () => enabled;

function envelope(gain, t, len, vol) {
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(vol, t + FADE);
  gain.gain.exponentialRampToValueAtTime(0.001, t + len);
  gain.gain.linearRampToValueAtTime(0, t + len + FADE);
}

export function play(name) {
  if (!enabled || !ctx) return;
  // a little variety, so a run of footsteps doesn't sound like a machine
  const vary = name === "step" || name === "pop" ? 0.85 + Math.random() * 0.3 : 1;
  for (const n of SOUNDS[name] ?? []) {
    const t = ctx.currentTime + n.at;
    const gain = ctx.createGain();
    envelope(gain, t, n.len, n.vol ?? 0.05);
    let src;
    if (n.noise) {
      src = ctx.createBufferSource();
      src.buffer = noise;
      const band = ctx.createBiquadFilter();
      band.type = "bandpass";
      band.frequency.value = n.freq * vary;
      band.Q.value = n.q;
      src.connect(band).connect(gain);
      src.start(t, Math.random() * 1.5);
    } else {
      src = ctx.createOscillator();
      src.type = n.type ?? "square";
      src.frequency.setValueAtTime(n.from * vary, t);
      src.frequency.linearRampToValueAtTime(n.to * vary, t + n.len);
      src.connect(gain);
      src.start(t);
    }
    gain.connect(master);
    src.stop(t + n.len + FADE * 2);
  }
}

// --- ambience ------------------------------------------------------------------
// A wind bed (low-passed noise, slowly swelling) all the time, and crickets
// at night. It plays only while the street is on screen and running: the
// intro, a menu or a pause fades it out.

const amb = { night: 0, rain: 0, active: false, wind: null, windGain: null, rainGain: null, crickets: null };

export function setAmbience({ night = amb.night, active = amb.active, rain = amb.rain } = {}) {
  // rain changes a little every frame while a shower sets in: only act on real changes
  const rainChanged = Math.abs(rain - amb.rain) > 0.02 || (rain === 0) !== (amb.rain === 0);
  if (night === amb.night && active === amb.active && !rainChanged) return;
  amb.night = night;
  amb.active = active;
  if (rainChanged) amb.rain = rain;
  updateAmbience();
}

function updateAmbience() {
  if (!ctx) return;
  const on = enabled && amb.active;
  if (on && !amb.wind) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = "lowpass";
    low.frequency.value = 320;
    // a slow swell, as gusts come and go
    const swell = ctx.createOscillator();
    swell.frequency.value = 0.09;
    const depth = ctx.createGain();
    depth.gain.value = 140;
    swell.connect(depth).connect(low.frequency);
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(low).connect(gain).connect(master);
    src.start();
    swell.start();
    amb.wind = { src, swell };
    amb.windGain = gain;
    // rain: the same noise, high-passed into a soft hiss
    const hiss = ctx.createBufferSource();
    hiss.buffer = noise;
    hiss.loop = true;
    const high = ctx.createBiquadFilter();
    high.type = "highpass";
    high.frequency.value = 1400;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    hiss.connect(high).connect(rainGain).connect(master);
    hiss.start(0, 0.7);
    amb.rainGain = rainGain;
  }
  if (amb.windGain) {
    const target = on ? 0.05 + 0.03 * (1 - amb.night) : 0;
    amb.windGain.gain.setTargetAtTime(target, ctx.currentTime, 0.4);
    amb.rainGain.gain.setTargetAtTime(on ? 0.05 * amb.rain : 0, ctx.currentTime, 0.4);
  }
  const crickets = on && amb.night > 0.5;
  if (crickets && !amb.crickets) amb.crickets = setTimeout(chirp, 400);
  if (!crickets && amb.crickets) {
    clearTimeout(amb.crickets);
    amb.crickets = null;
  }
}

// a cricket: a few quick pulses of a high note, every second or so
function chirp() {
  amb.crickets = setTimeout(chirp, 900 + Math.random() * 1400);
  if (!enabled || !ctx) return;
  const freq = 4300 + Math.random() * 500;
  const pulses = 3 + Math.floor(Math.random() * 2);
  const vol = 0.006 + Math.random() * 0.006;
  for (let i = 0; i < pulses; i++) {
    const t = ctx.currentTime + i * 0.045;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    envelope(gain, t, 0.025, vol);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + 0.04);
  }
}
