// The scientist's lost lab kit (KIT in src/config.js): five small pieces of
// kit tucked into the street, half out of sight: in a flower bed, under a
// bench, behind a bush, on top of the transformer, up on the scaffolding.
// Walking or jumping into one picks it up. Only a faint glint now and then
// gives them away. Finding them all lets the visitor change the time of day
// with T. What has been found is saved.
//
// The pieces are tiny, so they are drawn here pixel by pixel (at 1x, like the
// props) in the props' own outline navy, rather than shrinking the big prop
// sprites, which would blur them.

import Phaser from "phaser";
import { WORLD, KIT, STORAGE } from "../config.js";
import { store } from "../state.js";
import { play } from "../audio.js";

const COLOURS = {
  o: "#0b1633", // outline
  y: "#d99a3a", // brass
  Y: "#f6d77a",
  g: "#a9d3df", // glass
  G: "#e4f4f8",
  l: "#f08a3a", // liquid
  w: "#e9eef0", // dial face
  r: "#d8473f", // needle
  s: "#6f8aa0", // steel
  b: "#2f4a5e", // battery case
  B: "#4d6b82",
  t: "#c9cfd6", // terminals
  z: "#f6a23a", // bolt
  c: "#b8642e", // copper
  C: "#e8955a",
};

const ICONS = {
  key: [".ooo......", "oYyyoooooo", "oy.yyYyyyo", "oyyyooyoyo", ".ooo..o.o."],
  beaker: ["..ooo..", "..oGo..", "..ogo..", ".oGggo.", "oggggGo", "olllllo", "olllllo", ".ooooo."],
  gauge: ["..oooo..", ".owwwwo.", "owwwwrwo", "owwwrwwo", "owwowwwo", ".owwwwo.", "..oooo..", "...ss...", "..osso.."],
  battery: [".ot...to.", "ooooooooo", "oBBBzBBBo", "obbzzbbbo", "obbbzzbbo", "obbbzbbbo", "ooooooooo"],
  coil: ["o.o.o.o.o", "oCoCoCoCo", "ocococoCo", "oCoCoCoco", "ooooooooo"],
};

function pixels(scene, key, rows, colours) {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, rows[0].length, rows.length);
  const ctx = tex.getContext();
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      if (ch === ".") return;
      ctx.fillStyle = colours[ch];
      ctx.fillRect(x, y, 1, 1);
    })
  );
  tex.refresh();
  return key;
}

export default class Kit {
  constructor(scene, { calm, depth, lit, sparkle }) {
    this.scene = scene;
    this.calm = calm;
    this.depth = depth; // the world's DEPTH table
    this.lit = lit;
    this.sparkle = sparkle;
    this.found = new Set(store.get(STORAGE.kit, []));
    this.pieces = [];
    this.nextGlint = 2500;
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
    const D = this.depth;
    this.glint = pixels(scene, "kit_glint", [".w.", "www", ".w."], { w: "#ffffff" });
    for (const k of KIT) {
      if (this.found.has(k.id)) continue;
      const base = k.on ? this.surfaceAt(k.x, platforms) : WORLD.groundY;
      const img = scene.add
        .image(k.x, base - (k.lift ?? 0), pixels(scene, `kit_${k.icon}`, ICONS[k.icon], COLOURS))
        .setOrigin(0.5, 1)
        // tucked behind the prop it hides by, or lying on top of it
        .setDepth(k.behind ? D.prop - 0.05 : D.prop + 0.05);
      this.lit.push(img);
      this.pieces.push({ k, img });
    }
  }

  // Called each frame while the street runs (dt: ms). Returns what was picked up, if anything.
  update(player, dt) {
    this.twinkle(dt);
    const px = player.x;
    const py = player.body.center.y;
    for (const piece of this.pieces) {
      const { img } = piece;
      const cy = img.y - img.height / 2;
      if (Math.abs(img.x - px) < 8 + img.width / 2 && Math.abs(cy - py) < 18 + img.height / 2) {
        return this.pick(piece);
      }
    }
    return null;
  }

  // Now and then one piece catches the light for a moment: the only clue.
  twinkle(dt) {
    if (this.calm || !this.pieces.length) return;
    this.nextGlint -= dt;
    if (this.nextGlint > 0) return;
    this.nextGlint = Phaser.Math.Between(2500, 5000);
    const { img } = Phaser.Utils.Array.GetRandom(this.pieces);
    const g = this.scene.add
      .image(img.x + Math.round(img.width / 2) - 1, img.y - img.height + 1, this.glint)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(this.depth.glow)
      .setAlpha(0);
    this.scene.tweens.add({
      targets: g,
      alpha: { from: 0, to: 0.9 },
      duration: 160,
      yoyo: true,
      hold: 80,
      onComplete: () => g.destroy(),
    });
  }

  pick(piece) {
    this.pieces = this.pieces.filter((p) => p !== piece);
    this.found.add(piece.k.id);
    store.set(STORAGE.kit, [...this.found]);
    const { img } = piece;
    if (!this.calm) this.sparkle.explode(10, img.x, img.y - img.height / 2);
    img.destroy();
    const i = this.lit.indexOf(img);
    if (i >= 0) this.lit.splice(i, 1);
    play(this.complete ? "fanfare" : "visit");
    return { name: piece.k.name, found: KIT.filter((k) => this.found.has(k.id)).length, total: this.total, complete: this.complete };
  }
}
