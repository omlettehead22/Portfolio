// Weather and seasons (WEATHER in src/config.js).
//
//   - Now and then a spell of drizzle: slanting drops, small splashes on the
//     paving, rings in the puddles, a slightly greyer sky and the sound of rain.
//   - In the winter months the spells are snow instead, and the verge has a
//     rime of frost all day.
//
// ?weather=rain|snow|clear in the address fixes the weather (for testing).
// Falling things run on the ambient clock: they stop while paused, and with
// "reduce motion" on there is no rain or snow at all (the frost stays).

import Phaser from "phaser";
import { WORLD, VIEW, WEATHER as W } from "../config.js";
import { setAmbience } from "../audio.js";

const param = new URLSearchParams(window.location.search).get("weather");

function texture(scene, key, rows, colour) {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, rows[0].length, rows.length);
  const ctx = tex.getContext();
  ctx.fillStyle = colour;
  rows.forEach((row, y) => [...row].forEach((c, x) => c !== "." && ctx.fillRect(x, y, 1, 1)));
  tex.refresh();
  return key;
}

export const isWinter = (date = new Date()) => W.winterMonths.includes(date.getMonth() + 1);

export default class Weather {
  constructor(scene, { calm, ambient, depth, street }) {
    this.scene = scene;
    this.calm = calm;
    this.ambient = ambient;
    this.depth = depth;
    this.street = street;
    this.kind = isWinter() ? "snow" : "rain";
    if (param === "rain" || param === "snow") this.kind = param;
    this.level = 0; // 0 clear .. 1 full spell, eased in and out
    this.target = 0;
    this.ripples = [];
    // the first spell: soon if forced, otherwise maybe after a while
    this.wait = param === "rain" || param === "snow" ? 0 : param === "clear" ? Infinity : this.nextWait(true);
    this.spell = 0;
  }

  nextWait(first = false) {
    if (Math.random() > W.chance && first) return Phaser.Math.Between(W.waitMs[0], W.waitMs[1]) * 2;
    return Phaser.Math.Between(W.waitMs[0], W.waitMs[1]);
  }

  create() {
    const scene = this.scene;
    const D = this.depth;

    // frost along the top of the verge in winter: scattered pale pixels
    if (isWinter() || param === "snow") {
      const key = "wx_frost";
      if (!scene.textures.exists(key)) {
        const tex = scene.textures.createCanvas(key, 64, 4);
        const ctx = tex.getContext();
        const rnd = new Phaser.Math.RandomDataGenerator(["frost"]);
        for (let x = 0; x < 64; x++) {
          for (let y = 0; y < 4; y++) {
            if (rnd.frac() < [0.7, 0.45, 0.22, 0.08][y]) {
              ctx.fillStyle = y === 0 ? "#eef6f8" : "#cfe2ea";
              ctx.fillRect(x, y, 1, 1);
            }
          }
        }
        tex.refresh();
      }
      this.frost = scene.add
        .tileSprite(0, WORLD.groundY - 4 - 12, WORLD.width, 4, key)
        .setOrigin(0, 0)
        .setAlpha(0.85)
        .setDepth(D.frost);
    }

    // a grey veil over the sky while it rains or snows
    this.veil = scene.add
      .rectangle(0, 0, 10, 10, 0x8a96a8)
      .setOrigin(0, 0)
      .setScrollFactor(0)
      .setAlpha(0)
      .setDepth(D.veil);

    if (this.calm) return;

    const drop = texture(scene, "wx_drop", ["c", "c", "c"], "#c8d8ec");
    const flake = texture(scene, "wx_flake", ["c"], "#f4f8fb");
    const splash = texture(scene, "wx_splash", ["c.c"], "#c8d8ec");
    texture(scene, "wx_ring_a", [".ccc.", "c...c", ".ccc."], "#a9bdd4");
    texture(scene, "wx_ring_b", ["..ccccc..", "c.......c", "..ccccc.."], "#a9bdd4");

    const view = () => ({ w: scene.scale.width, h: VIEW.height }); // the street's picture
    if (this.kind === "rain") {
      this.fall = scene.add
        .particles(0, 0, drop, {
          x: { min: -40, max: view().w + 40 },
          y: -8,
          speedY: { min: 260, max: 320 },
          speedX: { min: -70, max: -55 },
          lifespan: 1200,
          scale: 2,
          alpha: 0.5,
          frequency: 1000 / W.rainPerSecond,
          emitting: false,
          // stop at the paving
          deathZone: { type: "onLeave", source: new Phaser.Geom.Rectangle(-200, -50, 4000, WORLD.groundY + 4 + 50) },
        })
        .setScrollFactor(0)
        .setDepth(D.fall);
      this.splash = scene.add
        .particles(0, 0, splash, {
          lifespan: 160,
          scale: 2,
          alpha: { start: 0.6, end: 0 },
          speedY: { min: -20, max: -8 },
          emitting: false,
        })
        .setDepth(D.fall);
    } else {
      this.fall = scene.add
        .particles(0, 0, flake, {
          x: { min: -40, max: view().w + 40 },
          y: -4,
          speedY: { min: 22, max: 38 },
          speedX: { min: -14, max: 6 },
          lifespan: 12000,
          scale: 2,
          alpha: { min: 0.6, max: 0.95 },
          frequency: 1000 / W.snowPerSecond,
          emitting: false,
          deathZone: { type: "onLeave", source: new Phaser.Geom.Rectangle(-200, -50, 4000, WORLD.groundY + 2 + 50) },
        })
        .setScrollFactor(0)
        .setDepth(D.fall);
    }
  }

  get raining() {
    return this.level > 0.05;
  }

  update(dt) {
    const scene = this.scene;
    const frozen = dt === 0;
    for (const p of [this.fall, this.splash]) if (p && p.active === frozen) frozen ? p.pause() : p.resume();
    this.veil.setSize(scene.scale.width, WORLD.groundY);
    if (frozen) return;

    // spells come and go
    if (this.target === 0) {
      this.wait -= dt;
      if (this.wait <= 0) {
        this.target = 1;
        this.spell = param ? Infinity : Phaser.Math.Between(W.spellMs[0], W.spellMs[1]);
      }
    } else {
      this.spell -= dt;
      if (this.spell <= 0) {
        this.target = 0;
        this.wait = this.nextWait();
      }
    }
    const step = dt / W.fadeMs;
    this.level = Phaser.Math.Clamp(this.level + (this.target > this.level ? step : -step), 0, 1);
    this.veil.setAlpha(W.veil * this.level);
    setAmbience({ rain: this.kind === "rain" && !this.calm ? this.level : 0 });

    if (!this.fall) return;
    const want = this.level > 0.15;
    if (want !== this.fall.emitting) want ? this.fall.start() : this.fall.stop();
    if (this.fall.emitting) this.fall.frequency = (1000 / (this.kind === "rain" ? W.rainPerSecond : W.snowPerSecond)) / this.level;

    for (const r of this.ripples) {
      r.age += dt;
      if (r.age > 180 && r.img.texture.key === "wx_ring_a") r.img.setTexture("wx_ring_b").setAlpha(0.45);
      if (r.age > 400) r.img.destroy();
    }
    this.ripples = this.ripples.filter((r) => r.age <= 400);

    if (this.kind !== "rain" || this.level < 0.3) return;
    const cam = scene.cameras.main;
    // splashes on the walkway
    if (Math.random() < (dt / 1000) * W.splashesPerSecond * this.level) {
      this.splash.explode(2, cam.scrollX + Math.random() * cam.width, WORLD.groundY - 4 + Math.floor(Math.random() * 7));
    }
    // rings spreading in the puddles: two frames, a small ring then a wider one
    for (const p of this.street?.puddles ?? []) {
      if (Math.random() < (dt / 1000) * W.ripplesPerSecond * this.level) {
        const img = scene.add
          .image(p.pool.x + Phaser.Math.Between(-8, 8), p.pool.y, "wx_ring_a")
          .setScale(2)
          .setAlpha(0.7)
          .setDepth(p.shine.depth + 0.01);
        this.ripples.push({ img, age: 0 });
      }
    }
  }
}
