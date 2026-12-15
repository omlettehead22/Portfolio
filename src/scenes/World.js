import Phaser from "phaser";
import { TUNING as T, VIEW, WORLD, PARALLAX, SCENERY, NPCS, STORAGE, buildingScale, GROUND_SCALE, DOORS, BECKON_RANGE, VERGE, ENERGY_BOARD, ROOFTOPS, TELESCOPE, NOT_PROJECTS, isProject } from "../config.js";

// Where the "Press E" marker floats: just above head height, in front of the door.
const MARKER_BOTTOM = WORLD.groundY - 46;
const BOOK_MARKER_SCALE = 1;
import { controls, isFrozen, store } from "../state.js";
import { currentHour, isCycling, lightAt, mix, setChosenHour } from "../daynight.js";
import { play, setAmbience } from "../audio.js";
import Ambient from "./ambient.js";
import People, { reached } from "./people.js";
import StreetLife from "./street.js";
import Fireworks from "./fireworks.js";
import Weather from "./weather.js";
import Kit from "./kit.js";
import EnergyBoard from "./board.js";
import { watchGrid } from "../grid.js";
import { moonPhase } from "../moon.js";
import Cat from "./cat.js";

const DEPTH = { sky: 0, stars: 1, sun: 1.5, hills: 2, city: 3, veil: 3.9, back: 4, ground: 5, verge: 5.05, frost: 5.06, detail: 5.07, pool: 5.1, shadow: 5.2, building: 6, prop: 7, glow: 8, steam: 8.5, npc: 9, player: 10, leaf: 10.5, moth: 10.6, fall: 10.7 };

// Props that cast a contact shadow: anything standing on the street in front of
// the buildings that is solid down to the ground (not plants, not the fence).

export default class World extends Phaser.Scene {
  constructor() {
    super("World");
  }

  create() {
    const data = this.cache.json.get("projects");
    this.projects = data.projects;
    // the welcome hall opens "About me": it is built like a project
    this.about = data.about ? { ...data.about, kind: "about" } : null;
    this.calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.frozen = false;
    this.near = null;
    this.hud = { near: null, x: 0, y: 0, progress: 0, talk: null, hint: null, next: null };
    this.lit = [];   // everything that takes the colour of the daylight
    this.shadowAlpha = 0.3; // set properly by refreshLight()

    this.physics.world.setBounds(0, 0, WORLD.width, VIEW.height);
    this.physics.world.gravity.y = T.gravity;

    this.addSky();
    this.ambient = new Ambient(this, { calm: this.calm });
    this.ambient.create();
    this.addGround();
    this.addScenery();
    this.street = new StreetLife(this, { calm: this.calm, ambient: this.ambient, depth: DEPTH, lit: this.lit });
    this.street.create();
    this.fireworks = new Fireworks(this, { depth: DEPTH.city + 0.5 });
    this.weather = new Weather(this, { calm: this.calm, ambient: this.ambient, depth: DEPTH, street: this.street });
    this.weather.create();
    if (this.weather.frost) this.lit.push(this.weather.frost);
    this.addBuildings();
    this.addRooftops();
    this.addPeople();
    this.addPlayer();
    this.kit = new Kit(this, { calm: this.calm, depth: DEPTH, lit: this.lit, sparkle: this.sparkle });
    this.kit.create(this.platforms);
    this.addEnergyBoard();
    this.cat = new Cat(this, { calm: this.calm, depth: DEPTH.npc - 0.1, lit: this.lit });
    this.addTelescope();
    this.game.events.on("change-time", this.changeTime, this);
    this.game.events.once("start", this.walkOutOfHall, this);
    // a postcard: the shutter, and a white flash (not with reduce motion)
    const flash = () => {
      play("shutter");
      if (!this.calm) this.cameras.main.flash(180, 255, 255, 255);
    };
    this.game.events.on("postcard", flash);
    this.events.once("shutdown", () => this.game.events.off("postcard", flash));
    this.events.once("shutdown", () => this.game.events.off("change-time", this.changeTime, this));
    this.addInput();

    const cam = this.cameras.main;
    cam.setBounds(0, 0, WORLD.width, VIEW.height);
    cam.setRoundPixels(true);
    // The camera is moved by hand once physics has placed the player (see
    // followPlayer), so everything that depends on it sees the same position.
    this.events.on("postupdate", this.followPlayer, this);
    this.events.once("shutdown", () => this.events.off("postupdate", this.followPlayer, this));
    this.followPlayer(0, 0);

    // Light follows the clock. Re-check now and then, and whenever the view is resized.
    this.refreshLight();
    this.time.addEvent({ delay: 20000, loop: true, callback: this.refreshLight, callbackScope: this });
    this.scale.on("resize", this.refreshLight, this);

    // Remember where the visitor got to.
    this.time.addEvent({ delay: 1500, loop: true, callback: this.savePosition, callbackScope: this });
    const onHide = () => this.savePosition();
    window.addEventListener("pagehide", onHide);
    this.events.once("shutdown", () => {
      window.removeEventListener("pagehide", onHide);
      this.scale.off("resize", this.refreshLight, this);
    });

    this.addSkyCamera();
    this.game.events.emit("world-ready", data);
    this.emitKitState();
  }

  // --- sky and background ----------------------------------------------------

  addSky() {
    // Everything here is fixed to the screen; the hill layers are scrolled by hand in update().
    this.sky = this.add.graphics().setScrollFactor(0).setDepth(DEPTH.sky);

    this.stars = this.add.container(0, 0).setScrollFactor(0).setDepth(DEPTH.stars);
    const rnd = new Phaser.Math.RandomDataGenerator(["stars"]);
    // 30 stars to every 480 columns of sky, however wide the view gets
    for (let i = 0; i < Math.round((30 * VIEW.maxWidth) / 480); i++) {
      const star = this.add
        .rectangle(rnd.between(2, VIEW.maxWidth - 2), rnd.between(2, WORLD.skyRows - 6), 1, 1, 0xdfe9e4)
        .setAlpha(rnd.realInRange(0.4, 1));
      this.stars.add(star);
      if (!this.calm) {
        this.tweens.add({
          targets: star,
          alpha: 0.15,
          duration: rnd.between(900, 2600),
          delay: rnd.between(0, 3000),
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
      }
    }

    // Above the street's 270 rows, a tall window shows open sky: the sky's top
    // colour and more stars, drawn by their own camera (addSkyCamera).
    const upperRows = VIEW.maxHeight - VIEW.height;
    this.upperSky = this.add.graphics().setScrollFactor(0).setDepth(DEPTH.sky);
    this.upperStars = this.add.container(0, 0).setScrollFactor(0).setDepth(DEPTH.stars);
    // half the density of the sky above the hills, and every other one twinkles
    const upperCount = Math.round(((15 * VIEW.maxWidth) / 480) * (upperRows / WORLD.skyRows));
    for (let i = 0; i < upperCount; i++) {
      const star = this.add
        .rectangle(rnd.between(2, VIEW.maxWidth - 2), rnd.between(2, upperRows - 2), 1, 1, 0xdfe9e4)
        .setAlpha(rnd.realInRange(0.3, 0.9));
      this.upperStars.add(star);
      if (!this.calm && i % 2 === 0) {
        this.tweens.add({
          targets: star,
          alpha: 0.15,
          duration: rnd.between(900, 2600),
          delay: rnd.between(0, 3000),
          yoyo: true,
          repeat: -1,
          ease: "Sine.easeInOut",
        });
      }
    }

    this.sun = this.add.image(0, 0, "sun").setScrollFactor(0).setDepth(DEPTH.sun);
    this.moon = this.add.image(0, 0, "moon").setScrollFactor(0).setDepth(DEPTH.sun);

    // Two copies of each layer: the night painting, and its daylight version on top,
    // faded in and out as the day goes by.
    const rows = VIEW.height - WORLD.skyRows;
    const layer = (key, depth) =>
      this.add.tileSprite(0, WORLD.skyRows, VIEW.maxWidth, rows, key).setOrigin(0).setScrollFactor(0).setDepth(depth);
    this.hills = [layer("bg_hills", DEPTH.hills), layer("bg_hills_day", DEPTH.hills + 0.1)];
    this.city = [layer("bg_city", DEPTH.city), layer("bg_city_day", DEPTH.city + 0.1)];
  }

  // The street's picture is always the bottom 270 rows of the canvas, drawn by
  // the main camera exactly as on a 480x270 screen (everything fixed to the
  // screen is laid out for those rows). Any rows above it (a tall window, see
  // scale.js) are open sky, shown by a second camera that sees only the upper
  // sky and its stars; every other object, including ones added later, is kept
  // out of it, and the main camera never draws the upper sky.
  addSkyCamera() {
    const upper = [this.upperSky, this.upperStars];
    this.skyCam = this.cameras.add(0, 0, this.scale.width, 1).setName("sky");
    this.skyCam.ignore(this.children.list.filter((o) => !upper.includes(o)));
    this.cameras.main.ignore(upper);
    const keepOut = (obj) => upper.includes(obj) || this.skyCam.ignore(obj);
    this.events.on(Phaser.Scenes.Events.ADDED_TO_SCENE, keepOut);
    this.layoutCameras();
    this.scale.on("resize", this.layoutCameras, this);
    this.events.once("shutdown", () => {
      this.events.off(Phaser.Scenes.Events.ADDED_TO_SCENE, keepOut);
      this.scale.off("resize", this.layoutCameras, this);
    });
  }

  layoutCameras() {
    const width = this.scale.width;
    const top = this.scale.height - VIEW.height;
    this.cameras.main.setViewport(0, top, width, VIEW.height);
    this.skyCam.setViewport(0, 0, width, Math.max(1, top)).setVisible(top > 0);
    this.followPlayer(0, 0);
  }

  drawSky(top, bottom) {
    const bands = 11;
    const h = WORLD.skyRows / bands;
    // the open sky above carries on in the sky's top colour
    this.upperSky.clear().fillStyle(top).fillRect(0, 0, VIEW.maxWidth, VIEW.maxHeight - VIEW.height);
    this.sky.clear();
    for (let i = 0; i < bands; i++) {
      this.sky.fillStyle(mix(top, bottom, i / (bands - 1))).fillRect(0, Math.round(i * h), VIEW.maxWidth, Math.ceil(h) + 1);
    }
  }

  // Set every colour in the scene for the current time of day.
  // A soft contact shadow on the paving, so things stand on the street rather
  // than float over it. Drawn pixel by pixel as a stepped oval, so it stays crisp.
  shadowTexture(width) {
    const w = Math.max(4, Math.round(width / 2) * 2);
    const key = `shadow_${w}`;
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, w, 4);
      const ctx = tex.getContext();
      ctx.fillStyle = "#000";
      for (const [row, share] of [[0, 0.7], [1, 1], [2, 1], [3, 0.7]]) {
        const rw = Math.round((w * share) / 2) * 2;
        ctx.fillRect((w - rw) / 2, row, rw, 1);
      }
      tex.refresh();
    }
    return key;
  }

  // The part of a sprite you can stand on: the longest run of columns whose
  // first drawn pixel is at (or within a pixel of) the sprite's top, read from
  // the art itself, so a cable, a bonnet or a lower ledge beside it is not
  // mistaken for a surface. Returns [left, top, width] in sprite pixels.
  topEdge(atlas, frame) {
    const f = this.textures.getFrame(atlas, frame);
    const tops = [];
    for (let x = 0; x < f.width; x++) {
      let y = 0;
      while (y < f.height && this.textures.getPixelAlpha(x, y, atlas, frame) === 0) y++;
      tops.push(y);
    }
    const highest = Math.min(...tops);
    let best = [0, 0];
    for (let x = 0, start = -1; x <= tops.length; x++) {
      const on = x < tops.length && tops[x] <= highest + 1;
      if (on && start < 0) start = x;
      if (!on && start >= 0) {
        if (x - start > best[1]) best = [start, x - start];
        start = -1;
      }
    }
    // a pixel in from each end, so you do not stand on the outline's corner
    return [best[0] + 1, highest, Math.max(2, best[1] - 2)];
  }

  // How wide a prop meets the ground: the span of its lowest few rows (legs,
  // wheels and posts included), in sprite pixels.
  footprint(atlas, frame) {
    const f = this.textures.getFrame(atlas, frame);
    let lo = f.width;
    let hi = -1;
    for (let y = Math.max(0, f.height - 3); y < f.height; y++) {
      for (let x = 0; x < f.width; x++) {
        if (this.textures.getPixelAlpha(x, y, atlas, frame) > 0) {
          lo = Math.min(lo, x);
          hi = Math.max(hi, x);
        }
      }
    }
    return hi >= lo ? hi - lo + 1 : f.width;
  }

  addShadow(x, width) {
    this.shadows ??= [];
    const s = this.add.image(Math.round(x), WORLD.groundY + 1, this.shadowTexture(width)).setDepth(DEPTH.shadow);
    this.shadows.push(s);
    return s;
  }

  // The player's shadow sits on whatever is below them, shrinking and fading
  // as they rise, so a jump reads clearly.
  movePlayerShadow() {
    const body = this.player.body;
    const x = this.player.x;
    let surface = WORLD.groundY;
    for (const p of this.platforms) {
      const pb = p.body;
      if (x >= pb.left && x <= pb.right && pb.top >= body.bottom - 2 && pb.top < surface) surface = pb.top;
    }
    const height = Math.max(0, surface - body.bottom);
    const width = height > 40 ? 8 : height > 16 ? 12 : 16;
    const s = this.playerShadow;
    s.setTexture(this.shadowTexture(width));
    s.setPosition(Math.round(x), surface + 1);
    s.setAlpha(this.shadowAlpha * Phaser.Math.Clamp(1 - height / 90, 0.3, 1));
  }

  refreshLight() {
    const L = lightAt(currentHour());
    // shadows are firmer in daylight, softer at night
    this.shadowAlpha = 0.22 + 0.2 * (1 - L.night);
    for (const s of this.shadows ?? []) s.setAlpha(this.shadowAlpha);
    const width = this.scale.width;

    this.drawSky(L.sky, L.horizon);
    this.stars.setAlpha(L.stars);
    this.upperStars.setAlpha(L.stars);
    for (const day of [this.hills[1], this.city[1]]) day.setAlpha(1 - L.night).setTint(L.light);

    // sun and moon cross the sky on an arc and sink behind the hills
    const place = (body, p) => {
      body.setVisible(p > -0.05 && p < 1.05);
      body.setPosition(Math.round(24 + p * (width - 48)), Math.round(WORLD.skyRows + 8 - Math.sin(Math.PI * p) * 58));
    };
    place(this.sun, L.sun);
    place(this.moon, L.moon);

    for (const obj of this.lit) obj.setTint(L.light);
    this.ambient.setLight(L);
    setAmbience({ night: L.night });
    this.dust?.setParticleTint(L.light);
    this.game.events.emit("light", L);
  }

  // --- street ----------------------------------------------------------------

  addGround() {
    const h = VIEW.height - WORLD.groundY;
    // The paving's walkable top is a light band 8 pixels deep. Drawn from
    // groundY, everything would stand on its very back row, against the
    // backdrop, and look pasted on. Raised by half the band, feet, bases,
    // wheels and walls stand in the middle of the walkway, their shadows on it.
    const sink = 4;
    this.lit.push(
      this.add
        .tileSprite(0, WORLD.groundY - sink, WORLD.width, h + sink, "props", "tile_street")
        .setTileScale(GROUND_SCALE)
        .setOrigin(0)
        .setDepth(DEPTH.ground)
    );
    // A green verge behind the walkway: the lower edge of the grass tile (its
    // lawn and the fringe of blades), drawn at 1x like the props. Its blades
    // hang two pixels over the walkway's back edge, so grass meets paving.
    const V = VERGE;
    this.lit.push(
      this.add
        .tileSprite(0, WORLD.groundY - sink + V.overlap, WORLD.width, V.rows, "props", "tile_grass")
        .setOrigin(0, 1)
        .setTilePosition(0, V.fromRow)
        .setDepth(DEPTH.verge)
    );
    this.ground = this.add.zone(WORLD.width / 2, WORLD.groundY + h / 2, WORLD.width, h);
    this.physics.add.existing(this.ground, true);
  }

  addScenery() {
    this.platforms = [];
    for (const item of SCENERY) {
      const atlas = item.atlas ?? "props";
      const scale = item.scale ?? 1;
      const depth = item.back ? DEPTH.back : atlas === "buildings" ? DEPTH.building : DEPTH.prop;
      if (item.turbine) {
        this.lit.push(this.ambient.addStreetTurbine(item.x, item.turbine, scale, depth));
        continue;
      }
      if (item.slab) {
        // a concrete plinth: lit edge on top, darker face below
        this.lit.push(
          this.add.tileSprite(item.x, WORLD.groundY, item.slab, 6, "slab").setOrigin(0.5, 1).setDepth(DEPTH.prop - 0.1)
        );
        continue;
      }
      if (!this.textures.get(atlas).has(item.sprite)) continue;
      const img = this.add
        .image(item.x, WORLD.groundY - (item.lift ?? 0), atlas, item.sprite)
        .setOrigin(0.5, 1)
        .setScale(scale)
        .setDepth(item.front ? depth + 0.2 : depth);
      this.lit.push(img);
      if (item.id === "charger") this.chargerSprite = img;

      if (item.platform) {
        // Solid only from above: you can land on it, but walk and jump through it.
        // Either the whole sprite, or listed surfaces ([left, top, width] in sprite pixels).
        const left = item.x - img.displayWidth / 2;
        const top = WORLD.groundY - img.displayHeight;
        const surfaces = Array.isArray(item.platform)
          ? item.platform.map(([sx, sy, sw]) => [left + sx * scale, top + sy * scale, sw * scale])
          : [this.topEdge(atlas, item.sprite)].map(([sx, sy, sw]) => [left + sx * scale, top + sy * scale, sw * scale]);
        for (const [zx, zy, zw] of surfaces) {
          // standing inside a structure (the scaffolding's ledgers), the player
          // is drawn behind its front: its posts and braces, the hard hat
          this.addSurface(zx, zy, zw, item.inside ? img.depth - 0.01 : null);
        }
      }
      if (item.glow) {
        this.ambient.addLamp(
          this.add
            .image(item.x, WORLD.groundY - img.displayHeight + 7 * scale, "glow")
            .setScale(scale)
            .setBlendMode(Phaser.BlendModes.ADD)
            .setTint(0xffb45c)
            .setDepth(DEPTH.glow),
          // the pool of light the lamp throws on the paving
          this.add
            .image(item.x, WORLD.groundY + 4, "pool")
            .setBlendMode(Phaser.BlendModes.ADD)
            .setTint(0xffb45c)
            .setDepth(DEPTH.pool)
        );
      }
      if (atlas === "buildings") this.ambient.addFixtures(item.sprite, item.x, scale);
      // every prop standing on the paving gets a contact shadow, as wide as
      // the part of it that meets the ground (lifted props stand on a slab)
      if (!item.lift && !item.back && (atlas === "props" || atlas === "equipment")) this.addShadow(item.x, Math.max(6, this.footprint(atlas, item.sprite) * scale + 4));
    }
  }

  addBuildings() {
    const visited = new Set(store.get(STORAGE.visited, []));
    const atlas = this.textures.get("buildings");

    const entries = this.about ? [this.about, ...this.projects] : this.projects;
    this.buildings = entries.map((project) => {
      // "sprite" is a name from the buildings atlas, or the key of a single image
      let sprite;
      if (atlas.has(project.sprite)) sprite = this.add.image(project.x, WORLD.groundY, "buildings", project.sprite);
      else if (this.textures.exists(project.sprite)) sprite = this.add.image(project.x, WORLD.groundY, project.sprite);
      else sprite = this.add.image(project.x, WORLD.groundY, "buildings", "battery_lab");
      const k = buildingScale(sprite.frame.name);
      sprite.setOrigin(0.5, 1).setScale(k).setDepth(DEPTH.building);
      this.ambient.addFixtures(sprite.frame.name, project.x, k);
      this.lit.push(sprite);
      // the door, where the marker floats and "Press E" is measured from
      const door = project.x + (DOORS[sprite.frame.name] ?? 0) * k;

      // Clicking or tapping a building opens it, wherever the player is standing.
      sprite.setInteractive({ useHandCursor: true });
      sprite.on("pointerup", (pointer) => {
        if (this.frozen || pointer.getDistance() > 12) return;
        this.openProject(project);
      });

      // A floating marker shows it can be entered: a lightbulb, then a star once
      // visited; a scroll over the About hall. Buildings still waiting for their
      // project have none.
      if (project.draft) return { project, sprite, door, marker: null };
      const seen = visited.has(project.id);
      // the library's marker is a little closed book, drawn on the characters' grid: 1x
      const [key, frame, scale] =
        project.kind === "publications"
          ? ["book_closed", undefined, BOOK_MARKER_SCALE]
          : ["props", NOT_PROJECTS.includes(project.kind) ? "scroll" : seen ? "star" : "bulb", 1];
      const marker = this.add
        .image(door, MARKER_BOTTOM, key, frame)
        .setScale(scale)
        .setOrigin(0.5, 1)
        .setDepth(DEPTH.glow);
      const bobbing = [marker];
      if (project.kind === "publications") {
        // the book is dark red on red brick: a soft warm glow behind it lifts it
        // off the wall, as the bulb and star light themselves
        const glow = this.add
          .image(door, MARKER_BOTTOM - marker.displayHeight / 2, "glow_small")
          .setScale(3)
          .setAlpha(0.55)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setDepth(DEPTH.glow - 0.1);
        bobbing.push(glow);
      }
      if (!this.calm) {
        this.tweens.add({ targets: bobbing, y: "-=4", duration: 1100, yoyo: true, repeat: -1, ease: "Sine.easeInOut" });
      }
      return { project, sprite, door, marker };
    });
  }

  addPeople() {
    this.people = new People(this, NPCS, {
      calm: this.calm,
      depth: DEPTH.npc,
      addShadow: (x, w) => this.addShadow(x, w),
      lit: this.lit,
    });
    this.npcs = this.people.all; // the ones with a line to say are looked up in updateHud
  }

  addPlayer() {
    const saved = store.get(STORAGE.position, WORLD.startX);
    const x = Phaser.Math.Clamp(Number(saved) || WORLD.startX, 16, WORLD.width - 16);

    // 48x48 frames with the feet on the bottom row; the body is the figure, not the frame
    const player = this.physics.add.sprite(x, WORLD.groundY - 24, "character", 0).setDepth(DEPTH.player);
    player.body.setSize(12, 36).setOffset(18, 12);
    player.body.setMaxVelocity(T.speed, T.maxFall);
    player.setCollideWorldBounds(true);
    player.play("idle");
    this.player = player;
    this.playerShadow = this.add.image(x, WORLD.groundY + 1, this.shadowTexture(16)).setDepth(DEPTH.shadow);
    this.lit.push(player);

    // what the player last landed on: the ground (null) or a platform
    this.standingOn = null;
    this.physics.add.collider(player, this.ground, () => this.landOn(null));
    // land on a platform only when coming down onto its top, and not while dropping through
    this.dropUntil = -1;
    this.physics.add.collider(
      player,
      this.platforms,
      (p, plat) => this.landOn(plat),
      (p, plat) => this.time.now >= this.dropUntil && p.body.prev.y + p.body.height <= plat.body.top + 4
    );

    this.dust = this.add
      .particles(0, 0, "dust", {
        speed: { min: 15, max: 45 },
        angle: { min: 190, max: 350 },
        lifespan: { min: 200, max: 380 },
        alpha: { start: 0.7, end: 0 },
        gravityY: 120,
        emitting: false,
      })
      .setDepth(DEPTH.npc);
    // gold sparks for a marker turning from bulb to star
    this.sparkle = this.add
      .particles(0, 0, "dust", {
        speed: { min: 20, max: 55 },
        angle: { min: 0, max: 360 },
        lifespan: { min: 350, max: 650 },
        alpha: { start: 1, end: 0 },
        tint: 0xffd36b,
        blendMode: Phaser.BlendModes.ADD,
        emitting: false,
      })
      .setDepth(DEPTH.glow + 0.1);

    // a footstep each time a foot comes down (the two stride frames of the walk)
    player.on(Phaser.Animations.Events.ANIMATION_UPDATE, (anim, frame) => {
      if ((anim.key === "walk" || anim.key === "run") && (frame.index === 1 || frame.index === 3)) play("step");
    });

    this.groundedAt = 0;       // last moment the player stood on something
    this.jumpPressedAt = -1e9; // last moment jump was pressed
    this.rising = false;       // still in the upward part of a jump that can be cut short
    this.wasOnGround = true;
    this.fallSpeed = 0;
    this.heldDir = 0;          // direction held, and since when (for running on touch)
    this.heldSince = 0;
    this.running = false;
  }

  addInput() {
    const K = Phaser.Input.Keyboard.KeyCodes;
    this.keys = this.input.keyboard.addKeys({
      left: K.LEFT, right: K.RIGHT, up: K.UP, down: K.DOWN,
      a: K.A, d: K.D, w: K.W, s: K.S, space: K.SPACE, e: K.E, shift: K.SHIFT,
    });

    // Jump and E are taken from key-press events rather than polled, so even the
    // quickest tap is never missed between two frames.
    this.touchJumpWasDown = false;
    const pressJump = (e) => {
      if (!e.repeat && !this.frozen) this.jumpPressedAt = this.time.now;
    };
    this.input.keyboard.on("keydown-UP", pressJump);
    this.input.keyboard.on("keydown-W", pressJump);
    this.input.keyboard.on("keydown-SPACE", pressJump);
    this.touchDownWasDown = false;
    const pressDown = (e) => {
      if (!e.repeat && !this.frozen) this.dropDown();
    };
    this.input.keyboard.on("keydown-DOWN", pressDown);
    this.input.keyboard.on("keydown-S", pressDown);
    this.input.keyboard.on("keydown-T", (e) => {
      if (!e.repeat && !this.frozen) this.changeTime();
    });
    this.input.keyboard.on("keydown-E", (e) => {
      if (!e.repeat) this.interact();
    });
    this.game.events.on("action", this.interact, this);
    this.game.events.on("go-to", this.goTo, this);
    this.game.events.on("visited", this.onVisited, this);
    this.game.events.on("all-visited", this.onAllVisited, this);
    this.events.once("shutdown", () => {
      this.game.events.off("action", this.interact, this);
      this.game.events.off("go-to", this.goTo, this);
      this.game.events.off("visited", this.onVisited, this);
      this.game.events.off("all-visited", this.onAllVisited, this);
    });
  }

  // --- actions ---------------------------------------------------------------

  // Standing on a crate stack, the van or the cart: fall through it.
  dropDown() {
    const body = this.player.body;
    const onPlatform = body.touching.down && body.bottom < WORLD.groundY - 1;
    if (!onPlatform) return;
    this.dropUntil = this.time.now + T.dropMs;
    body.setVelocityY(40); // a nudge downwards, so it reads as stepping off
  }

  interact() {
    if (!this.frozen && this.near) this.openProject(this.near.project);
  }

  // "Go to" (the menu by the minimap, or a link to #id): straight to a building's
  // door, stepping out of nowhere as at the welcome hall, and into its window.
  goTo(id, { open = true } = {}) {
    const b = this.buildings.find((b) => b.project.id === id || (id === "about" && b.project.kind === "about"));
    if (!b) return;
    this.player.body.reset(b.door, WORLD.groundY - 24);
    this.player.setFlipX(false);
    this.landOn(null); // off any platform (out from behind the scaffolding)
    this.followPlayer(0, 0);
    if (!this.calm) {
      this.player.setAlpha(0);
      this.tweens.addCounter({
        from: 0,
        to: 3,
        duration: 240,
        onUpdate: (tw) => this.player.setAlpha(Math.floor(tw.getValue()) / 3),
        onComplete: () => this.player.setAlpha(1),
      });
    }
    this.savePosition();
    if (open && !b.project.draft) this.openProject(b.project);
  }

  openProject(project) {
    this.savePosition();
    const marker = this.buildings.find((b) => b.project === project)?.marker;
    if (isProject(project) && project.kind !== "publications") marker?.setFrame("star");
    this.game.events.emit("open-project", project);
  }

  // Standing on the ground or a platform. Inside the scaffolding the player
  // goes behind its front, and stays there until landing somewhere else.
  landOn(platform) {
    if (this.standingOn === platform) return;
    this.standingOn = platform;
    this.player.setDepth(platform?.insideDepth ?? DEPTH.player);
  }

  savePosition() {
    if (this.player) store.set(STORAGE.position, Math.round(this.player.x));
  }

  // Stop or restart everything that moves. Called when a menu opens or closes.
  setFrozen(frozen) {
    this.frozen = frozen;
    if (frozen) {
      this.physics.world.pause();
      this.anims.pauseAll();
      this.tweens.pauseAll();
      this.dust.pause();
      this.ambient.setFrozen(true);
      this.sparkle.pause();
      setAmbience({ active: false });
      // let Space and the arrow keys reach the page (scrolling, buttons) while a menu is open
      this.input.keyboard.disableGlobalCapture();
    } else {
      this.jumpPressedAt = -1e9;
      this.input.keyboard.resetKeys();
      this.input.keyboard.enableGlobalCapture();
      this.physics.world.resume();
      this.anims.resumeAll();
      this.tweens.resumeAll();
      this.dust.resume();
      this.ambient.setFrozen(false);
      this.sparkle.resume();
      setAmbience({ active: true });
      this.afterMenu();
    }
  }

  // --- every frame -----------------------------------------------------------

  update(time, delta) {
    const frozen = isFrozen();
    if (frozen !== this.frozen) this.setFrozen(frozen);
    if (isCycling() && !frozen) this.refreshLight();

    if (!frozen) {
      this.movePlayer(time);
      const got = this.kit.update(this.player, this.game.loop.delta);
      if (got) {
        this.game.events.emit("kit", got);
        this.emitKitState();
      }
      this.people.update(this.player.x, Math.min(delta, 50) / 1000);
    }
  }

  // Runs after physics has moved the player this frame. The camera follows the
  // player's *rounded* position: following the exact position made the player
  // wobble a pixel back and forth on screen while walking, because the camera
  // and the sprite were each rounded to whole pixels separately. Everything
  // that scrolls with the camera is then placed from the same position.
  followPlayer(time, delta) {
    const cam = this.cameras.main;
    const width = this.scale.width;
    cam.scrollX = Phaser.Math.Clamp(Math.round(this.player.x) - Math.floor(width / 2), 0, WORLD.width - width);

    for (const l of this.hills) l.tilePositionX = Math.round(cam.scrollX * PARALLAX.hills);
    for (const l of this.city) l.tilePositionX = Math.round(cam.scrollX * PARALLAX.city);
    this.movePlayerShadow();
    this.ambient.update(time, delta);
    const dt = this.ambient.frozen ? 0 : delta;
    this.street?.update(dt);
    this.fireworks?.update(dt);
    this.weather?.update(dt);
    if (this.cat && this.player) this.cat.update(dt, this.player);
    if (this.celebrateIn > 0 && (this.celebrateIn -= dt) <= 0) this.celebrate();
    this.updateHud(cam);
  }

  movePlayer(time) {
    const { keys, player } = this;
    const body = player.body;
    const onGround = body.blocked.down || body.touching.down;

    // --- running: push towards top speed, slide to a stop --------------------
    const left = keys.left.isDown || keys.a.isDown || controls.left;
    const right = keys.right.isDown || keys.d.isDown || controls.right;
    let dir = (right ? 1 : 0) - (left ? 1 : 0);
    // stepping out of the welcome hall: walk to the start, unless the visitor takes over
    if (this.walkOut) {
      if (dir !== 0 || player.x >= WORLD.startX) this.walkOut = false;
      else dir = 1;
    }
    const grip = onGround ? 1 : T.airControl;

    // --- running: Shift, or on touch a direction held for a moment ------------
    if (dir !== this.heldDir) {
      this.heldDir = dir;
      this.heldSince = time;
    }
    const touchRun = (controls.left || controls.right) && time - this.heldSince >= T.runAfterMs;
    const running = dir !== 0 && (keys.shift.isDown || touchRun);
    // raise the speed limit at once, but lower it gradually so letting go of
    // run eases back to a walk instead of snapping to it
    const limit = running ? T.runSpeed : T.speed;
    const dt = this.game.loop.delta / 1000;
    body.maxVelocity.x = limit >= body.maxVelocity.x ? limit : Math.max(limit, body.maxVelocity.x - T.friction * dt);
    this.running = running;

    if (dir !== 0) {
      const reversing = body.velocity.x * dir < 0;
      body.setAccelerationX(dir * T.acceleration * grip * (reversing ? T.turnBoost : 1));
      body.setDragX(0);
      player.setFlipX(dir < 0);
    } else {
      body.setAccelerationX(0);
      body.setDragX(T.friction * grip);
    }

    // --- dropping through a platform (touch: the down button) ------------------
    if (controls.down && !this.touchDownWasDown) this.dropDown();
    this.touchDownWasDown = controls.down;

    // --- jumping --------------------------------------------------------------
    const touchJump = controls.jump && !this.touchJumpWasDown;
    this.touchJumpWasDown = controls.jump;
    if (touchJump) this.jumpPressedAt = time;
    const jumpHeld = keys.up.isDown || keys.w.isDown || keys.space.isDown || controls.jump;

    if (onGround) this.groundedAt = time;
    const buffered = time - this.jumpPressedAt <= T.jumpBufferMs;
    const canJump = time - this.groundedAt <= T.coyoteMs;
    if (buffered && canJump && !this.rising) {
      // Physics moves by each frame's real time, which makes a jump a little
      // lower the longer the frames are. Adding half a frame of gravity to the
      // take-off speed cancels that, so the jump is the same height at 30, 60
      // or 144 frames a second.
      body.setVelocityY(-(T.jump + (T.gravity * this.game.loop.delta) / 2000));
      this.rising = true;
      this.jumpPressedAt = -1e9;
      this.groundedAt = -1e9;
      play("jump");
      this.puff(3);
    } else if (this.rising) {
      if (body.velocity.y >= 0) this.rising = false;
      else if (!jumpHeld) {
        body.setVelocityY(body.velocity.y * T.jumpCut); // let go early: short hop
        this.rising = false;
      }
    }

    // fall faster than you rise
    body.setGravityY(body.velocity.y > 0 ? T.gravity * (T.fallGravity - 1) : 0);

    // --- landing --------------------------------------------------------------
    if (onGround && !this.wasOnGround && this.fallSpeed > 120) play("land");
    if (onGround && !this.wasOnGround && this.fallSpeed > 180) this.puff(6);
    if (!onGround) this.fallSpeed = body.velocity.y;
    this.wasOnGround = onGround;

    // --- animation ------------------------------------------------------------
    const moving = Math.abs(body.velocity.x) > 8;
    if (!onGround) player.play(body.velocity.y < 0 ? "rise" : "fall", true);
    else if (moving) {
      // running leans into the stride; a walk stands up straight
      const gait = this.running && Math.abs(body.velocity.x) > T.speed + 10 ? "run" : "walk";
      if (player.anims.currentAnim?.key !== gait) {
        // carry on from the same point of the stride when switching
        const at = player.anims.isPlaying ? player.anims.currentFrame?.index ?? 1 : 1;
        player.play({ key: gait, startFrame: Math.max(0, at - 1) }, true);
      }
      // legs keep pace with the ground speed
      // (capped when running: these are walking legs, and at full running pace
      // the cycle turns into a blur)
      player.anims.timeScale = Phaser.Math.Clamp(Math.abs(body.velocity.x) / T.speed, 0.4, T.runSpeed / T.speed);
    } else player.play("idle", true);
    if (!moving || !onGround) player.anims.timeScale = 1;
  }

  // --- answering the player ---------------------------------------------------

  // A door comes within reach: a soft blip, and its marker lights up for a moment.
  reachDoor(b) {
    play("near");
    if (this.calm || !b.marker) return;
    const flash = this.add
      .image(b.door, MARKER_BOTTOM - b.marker.displayHeight / 2, "glow_small")
      .setScale(3)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setDepth(DEPTH.glow - 0.05)
      .setAlpha(0.8);
    this.tweens.add({ targets: flash, alpha: 0, duration: 380, ease: "Cubic.easeOut", onComplete: () => flash.destroy() });
  }

  // A project was opened for the first time (while its window is open: the
  // star appears once the visitor is back on the street).
  onVisited(id) {
    this.pendingStars = [...(this.pendingStars ?? []), id];
  }

  // Every project has now been visited: celebrate once back on the street.
  onAllVisited() {
    this.pendingCelebrate = true;
  }

  // Called when a menu or window closes and the street runs again.
  afterMenu() {
    for (const id of this.pendingStars ?? []) {
      const b = this.buildings.find((x) => x.project.id === id);
      if (!b?.marker || b.marker.texture.key !== "props" || b.marker.frame.name !== "bulb") continue;
      b.marker.setFrame("star");
      play("visit");
      if (!this.calm) this.sparkle.explode(14, b.door, MARKER_BOTTOM - b.marker.displayHeight / 2);
    }
    this.pendingStars = [];
    if (this.pendingCelebrate) {
      this.pendingCelebrate = false;
      this.celebrateIn = 700; // let the star land first
    }
  }

  // A surface the player can land on: solid only from above, so you can walk
  // and jump up through it. Deep enough that even a slow frame (see fps.min in
  // game.js) cannot carry a falling player straight through.
  addSurface(x, y, width, insideDepth = null) {
    const zone = this.add.zone(x + width / 2, y + 12, width, 24);
    this.physics.add.existing(zone, true);
    const c = zone.body.checkCollision;
    c.down = c.left = c.right = false;
    zone.insideDepth = insideDepth;
    this.platforms.push(zone);
    return zone;
  }

  // Flat roofs (ROOFTOPS): the top edge of the building art over the given columns.
  addRooftops() {
    for (const roof of ROOFTOPS) {
      const b = this.buildings.find((x) => x.project.id === roof.project);
      if (!b) continue;
      const s = b.sprite;
      const top = this.topEdgeAt(s.texture.key, s.frame.name, roof.from, roof.width);
      const left = s.x - s.displayWidth / 2;
      const k = s.scaleX;
      const y = s.y - s.displayHeight + top * k;
      this.addSurface(left + roof.from * k, y, roof.width * k);
      (this.roofs ??= {})[roof.project] = y;
    }
  }

  // The highest opaque row across a range of columns of a frame.
  topEdgeAt(key, frame, from, width) {
    const f = this.textures.getFrame(key, frame);
    let top = f.height;
    for (let x = from; x < from + width; x++) {
      for (let y = 0; y < f.height; y++) {
        if (this.textures.getPixelAlpha(x, y, key, frame) > 0) {
          top = Math.min(top, y);
          break;
        }
      }
    }
    return top;
  }

  // The telescope on the control room roof: stand by it for tonight's moon.
  addTelescope() {
    const roof = this.roofs?.[TELESCOPE.roof];
    if (roof === undefined) return;
    this.telescope = this.add.image(TELESCOPE.x, roof, "critters", "telescope").setOrigin(0.5, 1).setDepth(DEPTH.prop);
    this.lit.push(this.telescope);
  }

  // What the telescope shows: tonight's moon, worked out from the date.
  moonLine() {
    const m = moonPhase();
    const lit = Math.round(m.lit * 100);
    const what =
      m.name === "new moon"
        ? "a new moon: nothing to see but stars"
        : m.name.endsWith("quarter")
          ? `the moon at ${m.name}, ${lit}% lit`
          : m.name === "full moon"
            ? "a full moon"
            : `a ${m.name} moon, ${lit}% lit`;
    const dark = (this.ambient.light?.night ?? 1) > 0.5;
    return dark ? `Through the telescope tonight: ${what}.` : `Come back after dark. Tonight's moon: ${what}.`;
  }

  // The live energy board, the turbines' pace and the van charger's glow all
  // follow the real grid (src/grid.js).
  addEnergyBoard() {
    this.board = new EnergyBoard(this, { x: ENERGY_BOARD.x, depth: DEPTH.prop, lit: this.lit });
    const charger = this.chargerSprite;
    this.chargerGlow = charger
      ? this.add
          .image(charger.x, charger.y - charger.displayHeight * 0.62, "glow_small")
          .setScale(1.5)
          .setTint(0x7fe0a0)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(0)
          .setDepth(DEPTH.glow)
      : null;
    watchGrid((data) => {
      if (!this.sys.isActive()) return;
      this.board.set(data);
      this.ambient.setWind(data.wind ? data.wind.percent : null);
      this.chargerGlow?.setAlpha(data.agile?.cheap ? 0.75 : 0);
    });
  }

  // A first visit: the scientist appears in the welcome hall's doorway and
  // walks out to the starting spot. (With reduce motion, they are simply there.)
  walkOutOfHall({ fresh }) {
    if (!fresh || this.calm) return;
    const hall = this.buildings.find((b) => b.project.kind === "about");
    if (!hall) return;
    this.player.body.reset(hall.door, WORLD.groundY - 24);
    this.walkOut = true;
    // fade in by whole steps, as if stepping out of the dark doorway
    this.player.setAlpha(0);
    this.tweens.addCounter({
      from: 0,
      to: 3,
      duration: 360,
      onUpdate: (tw) => this.player.setAlpha(Math.floor(tw.getValue()) / 3),
      onComplete: () => this.player.setAlpha(1),
    });
  }

  emitKitState() {
    const found = this.kit.total - this.kit.pieces.length;
    this.game.events.emit("kit-state", { found, total: this.kit.total, complete: this.kit.complete });
  }

  // With the lab kit complete, T steps through the times of day, then back to the clock.
  changeTime() {
    if (!this.kit.complete) return;
    const steps = [["dawn", 6.5], ["day", 12], ["dusk", 18.5], ["night", 23], ["the real time", null]];
    this.timeStep = ((this.timeStep ?? -1) + 1) % steps.length;
    const [name, hour] = steps[this.timeStep];
    setChosenHour(hour);
    this.refreshLight();
    play("page");
    this.game.events.emit("banner", `Time: ${name}`, 1600);
  }

  celebrate() {
    play("fanfare");
    this.game.events.emit("celebrate");
    if (!this.calm) this.fireworks.start();
  }

  puff(count) {
    if (this.calm) return;
    this.dust.explode(count, this.player.x, this.player.body.bottom);
  }

  updateHud(cam) {
    const hud = this.hud;
    const px = this.player.x;

    // nearest door within reach, if any; and the nearest real project either way
    let near = null;
    let best = T.interactRange;
    let next = null;
    let nextDist = Infinity;
    for (const b of this.buildings) {
      const d = Math.abs(b.door - px);
      if (d <= best) {
        best = d;
        near = b;
      }
      if (isProject(b.project) && d < nextDist) {
        nextDist = d;
        next = b;
      }
    }
    if (near && near !== this.near && !this.frozen) this.reachDoor(near);
    this.near = near;
    hud.near = near ? near.project : null;
    if (near) {
      hud.x = near.door - cam.scrollX;
      // above the marker (and its 4-pixel bob), however tall the marker is
      hud.y = MARKER_BOTTOM - Math.max(34, (near.marker?.displayHeight ?? 0) + 12);
    }
    hud.next = next ? { project: next.project, dir: Math.sign(next.door - px) } : null;

    // an NPC close by says their line, in a bubble over their head
    hud.talk = null;
    for (const npc of this.npcs) {
      if (npc.say && reached(npc.sprite, px)) {
        const top = npc.cfg.sheet ? npc.sprite.height + 2 : 42; // over their head
        hud.talk = { say: npc.say, x: npc.sprite.x - cam.scrollX, y: WORLD.groundY - Math.max(42, top) };
        npc.heard = true;
        break;
      }
    }
    // someone further off with something to say: a small bubble over their head
    hud.beckon = null;
    if (!hud.talk) {
      let best = BECKON_RANGE + 1;
      for (const npc of this.npcs) {
        const d = Math.abs(npc.sprite.x - px);
        if (npc.say && !npc.cfg.ride && !npc.cfg.walk && d < best) {
          best = d;
          const top = npc.cfg.sheet ? npc.sprite.height + 2 : 42;
          hud.beckon = { alert: !npc.heard, x: npc.sprite.x - cam.scrollX, y: WORLD.groundY - Math.max(42, top) };
        }
      }
    }
    // the telescope, for someone up on the roof beside it
    const t = this.telescope;
    if (!hud.talk && t && Math.abs(t.x - px) <= 26 && Math.abs(this.player.body.bottom - t.y) < 3) {
      hud.talk = { say: this.moonLine(), x: t.x - cam.scrollX, y: t.y - t.height - 4 };
    }
    // the energy board reads out its figures, and where they come from
    if (!hud.talk && this.board && reached(this.board.img, px)) {
      hud.talk = { say: this.board.say(), x: this.board.x - cam.scrollX, y: WORLD.groundY - this.board.img.height - 4 };
    }

    // how to walk, over the player, until they have walked a little way
    if (this.hintFrom === undefined || this.walkOut) this.hintFrom = px; // the walk out of the hall doesn't count
    if (Math.abs(px - this.hintFrom) > 48) this.hintDone = true;
    hud.hint = this.hintDone ? null : { x: px - cam.scrollX, y: this.player.body.top - 6 };

    hud.progress = px / WORLD.width;
    this.game.events.emit("hud", hud);
  }

}
