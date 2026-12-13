// Fireworks over the street, for the moment every project has been visited.
// A few rockets rise from behind the buildings and burst in the sky, in the
// street's own lamp and sign colours. Runs on unpaused time (update gets 0
// while frozen) and never starts with "reduce motion" on.

import Phaser from "phaser";
import { play } from "../audio.js";
import { VIEW } from "../config.js";

const COLOURS = [0xffb45c, 0x7fe0c8, 0xff7a8a, 0xfff1a8, 0x9ab8ff];
const SHOW = [
  // [ms after start, x across the view (0..1), burst height (px from top)]
  [0, 0.3, 54],
  [450, 0.68, 40],
  [900, 0.5, 64],
  [1500, 0.2, 46],
  [1850, 0.8, 58],
  [2400, 0.42, 36],
  [2700, 0.6, 50],
];
const RISE_MS = 520;

export default class Fireworks {
  constructor(scene, { depth }) {
    this.scene = scene;
    this.depth = depth;
    this.queue = [];
    this.rockets = [];
    this.t = 0;
    this.bursts = COLOURS.map((tint) =>
      scene.add
        .particles(0, 0, "dust", {
          speed: { min: 35, max: 85 },
          angle: { min: 0, max: 360 },
          lifespan: { min: 800, max: 1300 },
          alpha: { start: 1, end: 0 },
          gravityY: 30,
          tint,
          emitting: false,
        })
        .setScrollFactor(0)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(depth)
    );
  }

  start() {
    this.t = 0;
    this.queue = SHOW.map(([at, fx, y], i) => ({ at, fx, y, colour: i % COLOURS.length }));
  }

  get running() {
    return this.queue.length > 0 || this.rockets.length > 0;
  }

  // dt: ms of unpaused time (0 while frozen)
  update(dt) {
    for (const b of this.bursts) dt === 0 ? b.pause() : b.resume();
    if (!this.running || dt === 0) return;
    this.t += dt;
    const width = this.scene.scale.width;
    const height = VIEW.height; // the street's picture, not the open sky above it
    while (this.queue.length && this.queue[0].at <= this.t) {
      const s = this.queue.shift();
      const x = Math.round(s.fx * width);
      const trail = this.scene.add
        .image(x, height - 70, "dust")
        .setScrollFactor(0)
        .setTint(COLOURS[s.colour])
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(this.depth);
      this.rockets.push({ trail, x, from: height - 70, to: s.y, age: 0, colour: s.colour });
    }
    for (const r of this.rockets) {
      r.age += dt;
      const p = Math.min(1, r.age / RISE_MS);
      const eased = 1 - (1 - p) * (1 - p);
      r.trail.setPosition(r.x + Math.round(Math.sin(r.age / 40)), Math.round(r.from + (r.to - r.from) * eased));
      if (p >= 1) {
        this.bursts[r.colour].explode(40, r.x, r.to);
        play("pop");
        r.trail.destroy();
        r.done = true;
      }
    }
    this.rockets = this.rockets.filter((r) => !r.done);
  }
}
