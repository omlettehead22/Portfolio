// The scientist's lost lab kit (KIT in src/config.js): a few pieces of kit
// left about the street, on crates and roofs or tucked out of the way. Walking
// or jumping into one picks it up. Finding them all lets the visitor change
// the time of day with T. What has been found is saved.

import Phaser from "phaser";
import { WORLD, KIT, STORAGE } from "../config.js";
import { store } from "../state.js";
import { play } from "../audio.js";

const REACH = 16; // how close the player's middle must come to a piece

export default class Kit {
  constructor(scene, { calm, depth, lit, sparkle }) {
    this.scene = scene;
    this.calm = calm;
    this.depth = depth;
    this.lit = lit;
    this.sparkle = sparkle;
    this.found = new Set(store.get(STORAGE.kit, []));
    this.pieces = [];
  }

  get total() {
    return KIT.length;
  }

  get complete() {
    return KIT.every((k) => this.found.has(k.id));
  }

  // the top of whatever stands at x: the highest platform there, or the ground
  surfaceAt(x, platforms) {
    let top = WORLD.groundY;
    for (const p of platforms) {
      const b = p.body;
      if (x >= b.left && x <= b.right && b.top < top) top = b.top;
    }
    return top;
  }

  create(platforms) {
    const scene = this.scene;
    for (const k of KIT) {
      if (this.found.has(k.id)) continue;
      const base = k.on ? this.surfaceAt(k.x, platforms) : WORLD.groundY;
      const img = scene.add
        .image(k.x, base - (k.lift ?? 2), "props", k.frame)
        .setOrigin(0.5, 1)
        .setDepth(this.depth);
      const glow = scene.add
        .image(k.x, img.y - img.height / 2, "glow_small")
        .setScale(2)
        .setAlpha(0.35)
        .setBlendMode(Phaser.BlendModes.ADD)
        .setDepth(this.depth - 0.01);
      this.lit.push(img);
      if (!this.calm) {
        scene.tweens.add({ targets: [img, glow], y: "-=2", duration: 900, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: Math.random() * 900 });
      }
      this.pieces.push({ k, img, glow });
    }
  }

  // Called each frame while the street runs. Returns what was picked up, if anything.
  update(player) {
    const px = player.x;
    const py = player.body.center.y;
    for (const piece of this.pieces) {
      const { img } = piece;
      const cy = img.y - img.height / 2;
      if (Math.abs(img.x - px) < REACH + img.width / 2 - 6 && Math.abs(cy - py) < REACH + img.height / 2) {
        return this.pick(piece);
      }
    }
    return null;
  }

  pick(piece) {
    this.pieces = this.pieces.filter((p) => p !== piece);
    this.found.add(piece.k.id);
    store.set(STORAGE.kit, [...this.found]);
    const { img, glow } = piece;
    if (!this.calm) this.sparkle.explode(12, img.x, img.y - img.height / 2);
    img.destroy();
    glow.destroy();
    const i = this.lit.indexOf(img);
    if (i >= 0) this.lit.splice(i, 1);
    play(this.complete ? "fanfare" : "visit");
    return { name: piece.k.name, found: KIT.filter((k) => this.found.has(k.id)).length, total: this.total, complete: this.complete };
  }
}
