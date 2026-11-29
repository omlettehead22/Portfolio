// The live energy board by the solar hut (src/grid.js has the data): a small
// dot-matrix sign on a post, drawn here pixel by pixel at 1x like the props.
// Line one: the grid's carbon intensity now (g of CO2 per kWh). Line two: the
// Agile Octopus price now (pence per kWh, London). Walking up to it, a bubble
// gives the full figures and where they come from. With no data it says
// so: nothing is ever made up.

import { WORLD } from "../config.js";

// a 3x5 dot font: each glyph is 5 rows of 3 bits
const FONT = {
  A: ["010", "101", "111", "101", "101"],
  B: ["110", "101", "110", "101", "110"],
  C: ["011", "100", "100", "100", "011"],
  D: ["110", "101", "101", "101", "110"],
  E: ["111", "100", "110", "100", "111"],
  F: ["111", "100", "110", "100", "100"],
  G: ["011", "100", "101", "101", "011"],
  H: ["101", "101", "111", "101", "101"],
  I: ["111", "010", "010", "010", "111"],
  K: ["101", "101", "110", "101", "101"],
  L: ["100", "100", "100", "100", "111"],
  N: ["101", "111", "111", "101", "101"],
  O: ["010", "101", "101", "101", "010"],
  P: ["110", "101", "110", "100", "100"],
  R: ["110", "101", "110", "101", "101"],
  S: ["011", "100", "010", "001", "110"],
  T: ["111", "010", "010", "010", "010"],
  W: ["101", "101", "111", "111", "101"],
  0: ["111", "101", "101", "101", "111"],
  1: ["010", "110", "010", "010", "111"],
  2: ["110", "001", "010", "100", "111"],
  3: ["110", "001", "010", "001", "110"],
  4: ["101", "101", "111", "001", "001"],
  5: ["111", "100", "110", "001", "110"],
  6: ["011", "100", "111", "101", "111"],
  7: ["111", "001", "010", "010", "010"],
  8: ["111", "101", "111", "101", "111"],
  9: ["111", "101", "111", "001", "110"],
  ".": ["000", "000", "000", "000", "010"],
  "-": ["000", "000", "111", "000", "000"],
  " ": ["000", "000", "000", "000", "000"],
};

const W = 52; // board width, art pixels
const PANEL_H = 17;
const POST_H = 26;
const H = PANEL_H + POST_H;
const C = {
  outline: "#0b1633",
  frame: "#4d6b82",
  frameLight: "#77a0bc",
  panel: "#0e1524",
  amber: "#ffb45c",
  green: "#7fe0a0",
  post: "#3b5368",
};

export default class EnergyBoard {
  constructor(scene, { x, depth, lit }) {
    this.scene = scene;
    this.x = x;
    this.data = null;
    // the board takes the street's light; its lit dots shine on their own
    this.tex = scene.textures.createCanvas("energy_board", W, H);
    this.text = scene.textures.createCanvas("energy_board_text", W, H);
    this.img = scene.add.image(x, WORLD.groundY, "energy_board").setOrigin(0.5, 1).setDepth(depth);
    this.dots = scene.add.image(x, WORLD.groundY, "energy_board_text").setOrigin(0.5, 1).setDepth(depth + 0.01);
    lit.push(this.img);
    this.drawBoard();
    this.draw();
  }

  set(data) {
    this.data = data;
    this.draw();
  }

  // The two lines, short enough for the board (11 characters each).
  lines() {
    const d = this.data;
    if (!d) return [["LIVE GRID", C.amber], ["LOADING", C.amber]];
    const co2 = d.carbon ? [`CO2 ${Math.round(d.carbon.value)}G`, C.amber] : ["CO2 OFFLINE", C.amber];
    const price = d.agile
      ? [`AGILE ${d.agile.price.toFixed(1)}P`, d.agile.cheap ? C.green : C.amber]
      : ["AGILE OFF", C.amber];
    return [co2, price];
  }

  drawBoard() {
    const ctx = this.tex.getContext();
    const px = (x, y, w, h, c) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    // the post
    px(W / 2 - 3, PANEL_H, 6, POST_H, C.outline);
    px(W / 2 - 2, PANEL_H, 4, POST_H - 1, C.post);
    px(W / 2 - 2, PANEL_H, 1, POST_H - 1, C.frame);
    px(W / 2 - 6, H - 2, 12, 2, C.outline); // foot
    // the frame and panel
    px(0, 0, W, PANEL_H, C.outline);
    px(1, 1, W - 2, PANEL_H - 2, C.frame);
    px(1, 1, W - 2, 1, C.frameLight);
    px(2, 2, W - 4, PANEL_H - 4, C.panel);
    this.tex.refresh();
  }

  draw() {
    const ctx = this.text.getContext();
    ctx.clearRect(0, 0, W, H);
    const px = (x, y, w, h, c) => {
      ctx.fillStyle = c;
      ctx.fillRect(x, y, w, h);
    };
    this.lines().forEach(([text, colour], row) => {
      let x = Math.max(3, Math.floor((W - text.length * 4 + 1) / 2));
      const y = 3 + row * 6;
      for (const ch of text) {
        const g = FONT[ch] ?? FONT[" "];
        g.forEach((bits, gy) => [...bits].forEach((b, gx) => b === "1" && px(x + gx, y + gy, 1, 1, colour)));
        x += 4;
      }
    });
    this.text.refresh();
  }

  // What the board says in full, in the bubble when the player is close.
  say() {
    const d = this.data;
    if (!d) return "Live grid board: fetching today's figures...";
    const parts = [];
    parts.push(
      d.carbon
        ? `Live: Britain's grid is at ${Math.round(d.carbon.value)} gCO2/kWh (${d.carbon.index})${d.wind ? `, ${Math.round(d.wind.percent)}% from wind` : ""}.`
        : "The grid's carbon figures couldn't be reached just now."
    );
    parts.push(
      d.agile
        ? `Agile Octopus, ${d.agile.region}: ${d.agile.price.toFixed(2)}p/kWh this half-hour${d.agile.cheap ? ", among today's cheapest" : ""}.`
        : "Agile prices couldn't be reached just now."
    );
    parts.push("Sources: Carbon Intensity API (NESO), Octopus Energy API.");
    return parts.join(" ");
  }
}
