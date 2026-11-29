// The street cat (CAT in src/config.js): it sits by the bench, and when the
// scientist comes close it gets up and trots after them for a few steps, then
// wanders back and sits down again. Sprites from critters.png (the cat faces
// right; flipped to go left). It runs on unpaused time, and with "reduce
// motion" on it simply stays sitting.

import { WORLD, CAT } from "../config.js";

const WALK = ["cat_walk0", "cat_walk1", "cat_walk2", "cat_walk3"];

export default class Cat {
  constructor(scene, { calm, depth, lit }) {
    this.scene = scene;
    this.calm = calm;
    this.x = CAT.home;
    this.state = "sit"; // sit | follow | home
    this.frame = 0;
    this.frameTime = 0;
    this.img = scene.add.image(this.x, WORLD.groundY, "critters", "cat_sit").setOrigin(0.5, 1).setDepth(depth);
    this.img.setFlipX(CAT.facesLeft);
    lit.push(this.img);
  }

  // dt: ms of unpaused time (0 while frozen); player: the scientist's sprite
  update(dt, player) {
    if (this.calm || dt === 0) return;
    const px = player.x;
    const onGround = player.body.bottom >= WORLD.groundY - 1;
    const near = Math.abs(px - this.x) < CAT.notice && onGround;

    // noticed up close; then followed until the scientist is well past the
    // cat's patch (it waits at the edge of it until then)
    if (this.state !== "follow" && near && Math.abs(px - CAT.home) < CAT.roam) this.state = "follow";
    if (this.state === "follow" && Math.abs(px - CAT.home) > CAT.roam + CAT.notice) this.state = "home";

    let target = this.x;
    if (this.state === "follow") {
      // keep a little way behind, on the side it came from
      const side = this.x < px ? -1 : 1;
      target = Math.max(CAT.home - CAT.roam, Math.min(CAT.home + CAT.roam, px + side * CAT.keep));
    } else if (this.state === "home") {
      target = CAT.home;
      if (Math.abs(this.x - CAT.home) <= 2) {
        this.state = "sit";
        this.x = CAT.home;
      }
    }

    const gap = target - this.x;
    const moving = this.state !== "sit" && Math.abs(gap) > 2;
    if (moving) {
      const step = Math.sign(gap) * Math.min(Math.abs(gap), (CAT.speed * dt) / 1000);
      this.x += step;
      this.img.setFlipX(step < 0);
      this.frameTime += dt;
      if (this.frameTime >= 1000 / CAT.fps) {
        this.frameTime = 0;
        this.frame = (this.frame + 1) % WALK.length;
      }
      this.img.setFrame(WALK[this.frame]);
    } else {
      this.img.setFrame("cat_sit");
      if (this.state === "sit") this.img.setFlipX(CAT.facesLeft);
    }
    this.img.x = Math.round(this.x);
  }
}
