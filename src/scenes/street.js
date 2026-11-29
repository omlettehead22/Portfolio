// Small life on the street (STREET in src/config.js):
//
//   - details in the paving: manhole covers in the walkway, drain grates in the
//     kerb's face, weeds in its cracks. Drawn here in the paving's own colours,
//     at 2x like the paving, and placed at irregular spots rather than repeating
//     with the paving tile.
//   - puddles by some lamps, which catch a warm reflection after dark that
//     breathes with the lamp;
//   - moths that flutter round the lamps at night;
//   - a leaf blowing along the pavement now and then;
//   - steam rising from one drain.
//
// Everything that moves runs on the ambient clock, so it stops while the game
// is paused, and with "reduce motion" on nothing moves at all (no moths, leaves
// or steam; the puddles still catch the light).

import Phaser from "phaser";
import { WORLD, STREET as S } from "../config.js";

const PX = 2; // paving art is drawn at 2x
// the paving's colours (tools/process_assets.py, "paving")
const C = {
  light: "#948e8e",
  stone: "#80868a",
  shadow: "#4c5767",
  deep: "#223151",
  black: "#141c30",
  green: "#31725e",
  greenLight: "#68a86a",
  leafA: "#c17d54",
  leafB: "#9a5a3c",
  water: "#223151",
};

// Draw a tiny picture from rows of characters (one per art pixel); "." is clear.
function pixelTexture(scene, key, rows, colours) {
  if (scene.textures.exists(key)) return key;
  const h = rows.length;
  const w = rows[0].length;
  const tex = scene.textures.createCanvas(key, w, h);
  const ctx = tex.getContext();
  rows.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === ".") return;
      ctx.fillStyle = colours[ch];
      ctx.fillRect(x, y, 1, 1);
    });
  });
  tex.refresh();
  return key;
}

export default class StreetLife {
  constructor(scene, { calm, ambient, depth, lit }) {
    this.scene = scene;
    this.calm = calm;
    this.ambient = ambient;
    this.depth = depth;
    this.lit = lit;
    this.moths = [];
    this.leaves = [];
    this.puddles = [];
    this.nextLeaf = 1500;
  }

  create() {
    const scene = this.scene;
    const top = WORLD.groundY - 4; // the walkway's back edge (World.addGround)
    const D = this.depth;

    // a manhole cover lying in the walkway, seen at a shallow angle
    const manhole = pixelTexture(scene, "st_manhole", [
      "..dddddd..",
      ".dsmsmsmd.",
      "dmsmsmsmsd",
      ".dllllld..",
    ], { d: C.deep, s: C.shadow, m: C.stone, l: C.light });
    for (const x of S.manholes) {
      this.lit.push(scene.add.image(x, top + 4, manhole).setScale(PX).setDepth(D.detail));
    }

    // drain grates in the kerb's face, just under the walkway's lip
    const drain = pixelTexture(scene, "st_drain", [
      "ddddddd",
      "dbdbdbd",
      "ddddddd",
    ], { d: C.deep, b: C.black });
    for (const x of S.drains) {
      this.lit.push(scene.add.image(x, top + 8, drain).setOrigin(0.5, 0).setScale(PX).setDepth(D.detail));
    }

    // weeds in the cracks where the walkway meets the kerb
    const weeds = [
      pixelTexture(scene, "st_weed_a", ["G..", ".gG", "gGg"], { g: C.green, G: C.greenLight }),
      pixelTexture(scene, "st_weed_b", ["..G.", "g.g.", ".gGg", "gGgg"], { g: C.green, G: C.greenLight }),
    ];
    S.weeds.forEach((x, i) => {
      this.lit.push(
        scene.add.image(x, top + 9, weeds[i % weeds.length]).setOrigin(0.5, 1).setScale(PX).setDepth(D.detail)
      );
    });

    // puddles by the lamps: a dark film on the walkway, and at night a warm
    // streak of the lamp's light on it
    const puddle = pixelTexture(scene, "st_puddle", [
      "..wwwwwwwww..",
      "wwwwwwwwwwwww",
    ], { w: C.water });
    const glint = pixelTexture(scene, "st_glint", [".yyy.", "..y.."], { y: "#ffffff" });
    for (const x of S.puddles) {
      const pool = scene.add.image(x, top + 6, puddle).setScale(PX).setAlpha(0.6).setDepth(D.shadow + 0.01);
      const shine = scene.add
        .image(x, top + 6, glint)
        .setScale(PX)
        .setTint(0xffb45c)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setAlpha(0)
        .setDepth(D.shadow + 0.02);
      // the nearest lamp lends the puddle its light
      const lamp = this.ambient.lamps.reduce((a, b) => (Math.abs(b.glow.x - x) < Math.abs(a.glow.x - x) ? b : a));
      this.puddles.push({ pool, shine, lamp });
    }

    if (this.calm) return;

    // moths round each lamp
    const moth = pixelTexture(scene, "st_moth", ["m"], { m: "#f4ecd2" });
    for (const lamp of this.ambient.lamps) {
      for (let i = 0; i < S.mothsPerLamp; i++) {
        this.moths.push({
          lamp,
          img: scene.add.image(lamp.glow.x, lamp.glow.y, moth).setScale(PX).setDepth(D.moth).setAlpha(0),
          a: Math.random() * Math.PI * 2,
          b: Math.random() * Math.PI * 2,
          wx: 1.6 + Math.random() * 1.4,
          wy: 2.3 + Math.random() * 1.6,
          rx: 6 + Math.random() * 6,
          ry: 4 + Math.random() * 5,
        });
      }
    }

    // leaves to blow along the walkway
    this.leafKeys = [
      pixelTexture(scene, "st_leaf_a", ["aa", ".b"], { a: C.leafA, b: C.leafB }),
      pixelTexture(scene, "st_leaf_b", ["a.", "ab"], { a: C.leafA, b: C.leafB }),
    ];

    // steam from one drain
    if (S.steamDrain !== undefined) {
      this.steam = scene.add
        .particles(S.steamDrain, top + 9, "dust", {
          speedY: { min: -14, max: -8 },
          speedX: { min: -3, max: 3 },
          lifespan: 1800,
          alpha: { start: 0.3, end: 0 },
          scale: { start: 1, end: 2.6 },
          frequency: 240,
          tint: 0xc8d0d8,
        })
        .setDepth(D.steam);
    }
  }

  // dt in ms of unpaused time; light is the day/night light (daynight.js)
  update(dt) {
    const light = this.ambient.light;
    if (!light) return;
    const night = light.night;

    // puddles: the lamp's light on the water, as bright as the lamp itself
    for (const p of this.puddles) {
      const level = p.lamp.glow.alpha; // already follows night, breath and stutter
      p.shine.setAlpha(Math.min(1, level * 0.9));
      p.pool.setAlpha(0.5 + 0.2 * night);
    }

    const frozen = this.ambient.frozen;
    if (this.steam && this.steam.active === frozen) frozen ? this.steam.pause() : this.steam.resume();
    if (this.calm || frozen) return;
    const t = this.ambient.clock / 1000;

    // moths: lazy loops round the lamp head, only in the dark
    for (const m of this.moths) {
      const g = m.lamp.glow;
      m.img
        .setPosition(
          Math.round(g.x + Math.sin(t * m.wx + m.a) * m.rx + Math.sin(t * 7.3 + m.b) * 1.5),
          Math.round(g.y + 2 + Math.sin(t * m.wy + m.b) * m.ry)
        )
        .setAlpha(night > 0.3 ? Math.min(1, (night - 0.3) * 2) * 0.9 : 0);
    }

    // leaves: one now and then, from just off the left of the view
    this.nextLeaf -= dt;
    if (this.nextLeaf <= 0) {
      this.nextLeaf = Phaser.Math.Between(S.leafEveryMs[0], S.leafEveryMs[1]);
      this.spawnLeaf();
    }
    const cam = this.scene.cameras.main;
    for (const leaf of this.leaves) {
      leaf.x += leaf.vx * (dt / 1000);
      leaf.age += dt / 1000;
      const hop = Math.max(0, Math.sin(leaf.age * leaf.hop)) * 3;
      leaf.img
        .setPosition(Math.round(leaf.x), Math.round(leaf.y - hop))
        .setTexture(this.leafKeys[Math.floor(leaf.age * 5) % 2]);
    }
    this.leaves = this.leaves.filter((leaf) => {
      if (leaf.x < cam.scrollX + cam.width + 20) return true;
      leaf.img.destroy();
      const i = this.lit.indexOf(leaf.img);
      if (i >= 0) this.lit.splice(i, 1);
      return false;
    });
  }

  spawnLeaf() {
    const cam = this.scene.cameras.main;
    const top = WORLD.groundY - 4;
    const img = this.scene.add.image(0, 0, this.leafKeys[0]).setScale(PX).setOrigin(0.5, 1).setDepth(this.depth.leaf);
    this.lit.push(img);
    if (this.ambient.light) img.setTint(this.ambient.light.light);
    this.leaves.push({
      img,
      x: cam.scrollX - 10,
      y: top + Phaser.Math.Between(3, 7),
      vx: Phaser.Math.Between(S.leafSpeed[0], S.leafSpeed[1]),
      hop: 2 + Math.random() * 2,
      age: 0,
    });
  }
}
