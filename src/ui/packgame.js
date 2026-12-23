// "Keep the pack cool": a minigame for PackTherm, in its own window (plain HTML,
// like the project window, so it works with a keyboard and a screen reader). The
// rules are in src/games/pack.js; every design and figure is from PackTherm's
// road-trip study, bundled in public/games/pack_study.json (made by
// tools/make_pack_study.py).
//
// First a short tutorial in plain words, for anyone: why a battery pack gets hot,
// why that matters, the ways to cool one, and what PackTherm does in real life.
// Then the bench: build a cooling design, drive it (the hottest cell's temperature
// over the trip, as PackTherm simulated it) and see whether it passes. Two prizes,
// each with its own win screen: the lightest pack that passes, and the least
// cooling energy. One design can't win both.

import {
  COOLING, FILLERS, PRIZES, options, settle, find, verdict, reasons, passing,
  pickDesign, prizeOf, describe, massPct, energyPct, degC, hm, stage,
} from "../games/pack.js";
import { store } from "../state.js";
import { STORAGE } from "../config.js";
import { play } from "../audio.js";
import { h, calm } from "./gamekit.js";

import { BASE } from "../base.js";
const $ = (id) => document.getElementById(id);
const PACKTHERM = "https://omlettehead22.github.io/PackTherm/";

// On a phone the charts are drawn narrower, so their labels stay readable.
const narrow = () => window.matchMedia("(max-width: 560px)").matches;
const para = (...kids) => h("p", { class: "ag-text" }, ...kids);
const b = (text) => h("b", {}, text);

// --- charts ----------------------------------------------------------------------

// The hottest cell's temperature over the trip: one line per design, the trip's
// stages behind them and the limit across. upto: draw only this far (minutes).
function tempChart(data, lines, { upto = Infinity, label = "" } = {}) {
  const W = narrow() ? 360 : 600, H = 220, L = 38, R = 10, T = 22, B = 24;
  const tEnd = data.t_end;
  // the scale fits these lines (all of each, so it holds still while one is drawn), the day's air and the limit
  const temps = lines.flatMap(({ d }) => d.T_C).filter((c) => c != null);
  const yMin = Math.floor((Math.min(...temps, data.ambient_C) - 1) / 5) * 5;
  const yMax = Math.ceil((Math.max(...temps, data.T_limit_C + 4) + 1) / 5) * 5;
  const x = (t) => L + (t / tEnd) * (W - L - R);
  const y = (c) => T + ((yMax - c) / (yMax - yMin)) * (H - T - B);
  const { drive_end_min: a, charge_end_min: c } = data.stages;
  const parts = [
    `<rect class="pk-bg" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>`,
    `<rect class="pk-charge" x="${x(a)}" y="${T}" width="${x(c) - x(a)}" height="${H - T - B}"/>`,
    `<text class="pk-stage" x="${(x(0) + x(a)) / 2}" y="${T - 7}">Motorway</text>`,
    `<text class="pk-stage" x="${(x(a) + x(c)) / 2}" y="${T - 7}">Charge</text>`,
    `<text class="pk-stage" x="${(x(c) + x(tEnd)) / 2}" y="${T - 7}">Parked</text>`,
  ];
  for (let g = yMin; g <= yMax; g += 5) {
    parts.push(`<line class="pk-grid" x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}"/>`, `<text class="pk-ylab" x="${L - 5}" y="${y(g) + 3}">${g}°</text>`);
  }
  for (let hr = 0; hr * 60 <= tEnd; hr++) parts.push(`<text class="pk-xlab" x="${x(hr * 60)}" y="${H - 8}">${hr} h</text>`);
  parts.push(`<line class="pk-limit" x1="${L}" x2="${W - R}" y1="${y(data.T_limit_C)}" y2="${y(data.T_limit_C)}"/>`);
  parts.push(`<text class="pk-limlab" x="${W - R - 4}" y="${y(data.T_limit_C) - 4}">limit ${data.T_limit_C} °C</text>`);
  for (const { d, cls = "" } of lines) {
    const pts = [];
    let last = null;
    d.t_min.forEach((t, i) => {
      if (t > upto || d.T_C[i] == null) return;
      pts.push(`${x(t).toFixed(1)},${y(d.T_C[i]).toFixed(1)}`);
      last = [x(t), y(d.T_C[i])];
    });
    parts.push(`<polyline class="pk-line ${cls}" points="${pts.join(" ")}"/>`);
    if (upto < Infinity && last) parts.push(`<circle class="pk-now ${cls}" cx="${last[0]}" cy="${last[1]}" r="4"/>`);
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${parts.join("")}</svg>`;
}

// The hottest cell's temperature at minute t, read off the trace.
function tempAt(d, t) {
  let k = 0;
  while (k < d.t_min.length - 1 && d.t_min[k + 1] <= t) k++;
  const [t0, t1, a, c] = [d.t_min[k], d.t_min[k + 1] ?? d.t_min[k], d.T_C[k], d.T_C[k + 1] ?? d.T_C[k]];
  return t1 > t0 ? a + ((t - t0) / (t1 - t0)) * (c - a) : a;
}

// Every design that passes, by the mass it adds and the energy it uses to run (a
// log scale: they span two hundredfold); yours and the prizes marked.
function tradeChart(data, mine) {
  const W = narrow() ? 360 : 600, H = 230, L = 60, R = 12, T = 12, B = 34;
  const ds = passing(data);
  const xMax = Math.ceil(Math.max(...ds.map((d) => d.mass_pct)) / 5) * 5;
  const lo = Math.log10(0.05), hi = Math.log10(Math.max(...ds.map((d) => d.energy_pct)) * 2);
  const x = (m) => L + (m / xMax) * (W - L - R);
  const y = (e) => T + ((hi - Math.log10(e)) / (hi - lo)) * (H - T - B);
  const light = pickDesign(data, "lightest"), energy = pickDesign(data, "energy");
  const parts = [`<rect class="pk-bg" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>`];
  for (const e of [0.05, 0.1, 0.5, 1, 5, 10]) {
    if (Math.log10(e) > hi) continue;
    parts.push(`<line class="pk-grid" x1="${L}" x2="${W - R}" y1="${y(e)}" y2="${y(e)}"/>`, `<text class="pk-ylab" x="${L - 5}" y="${y(e) + 3}">${e} %</text>`);
  }
  for (let m = 0; m <= xMax; m += 5) parts.push(`<text class="pk-xlab" x="${x(m)}" y="${H - B + 14}">${m} %</text>`);
  parts.push(`<text class="pk-axis" x="${(L + W - R) / 2}" y="${H - 3}">mass added to the pack →</text>`);
  parts.push(`<text class="pk-axis" transform="translate(11 ${(T + H - B) / 2}) rotate(-90)">energy to run it →</text>`);
  for (const d of ds) {
    const cls = d === light ? "light" : d === energy ? "energy" : "";
    parts.push(cls ? `<rect class="pk-dot ${cls}" x="${x(d.mass_pct) - 6}" y="${y(d.energy_pct) - 6}" width="12" height="12" transform="rotate(45 ${x(d.mass_pct)} ${y(d.energy_pct)})"/>` : `<circle class="pk-dot" cx="${x(d.mass_pct)}" cy="${y(d.energy_pct)}" r="4"/>`);
  }
  if (mine && verdict(mine) === "pass") parts.push(`<circle class="pk-mine" cx="${x(mine.mass_pct)}" cy="${y(mine.energy_pct)}" r="9"/>`);
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="The ${ds.length} designs that pass, by mass added and energy to run${mine && verdict(mine) === "pass" ? ", yours ringed" : ""}">${parts.join("")}</svg>`;
}

const chart = (svg, cls = "") => h("div", { class: `pk-chart ${cls}`, html: svg });

// --- the window ------------------------------------------------------------------

export function setupPackGame({ onOpen, onClose }) {
  const dialog = $("pack");
  const body = $("pk-body");
  const saved = () => store.get(STORAGE.pack, {});
  const save = (patch) => store.set(STORAGE.pack, { ...saved(), ...patch });
  const won = () => saved().won ?? {};

  let data = null;
  let choice = null;
  let timer = 0;

  async function load() {
    if (data) return data;
    const res = await fetch(`${BASE}games/pack_study.json`);
    const d = await res.json();
    d.t_end = Math.max(...d.designs.map((x) => x.t_min.at(-1)));
    data = d;
    return d;
  }

  function heading(kicker, title) {
    $("pk-kicker").textContent = kicker;
    $("pk-title").textContent = title;
  }
  function show(...kids) {
    cancelAnimationFrame(timer);
    body.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
    dialog.querySelector(".card").scrollTop = 0;
    body.querySelector("[data-focus]")?.focus({ preventScroll: true });
  }
  const button = (label, onclick, primary = false, extra = {}) =>
    h("button", { class: primary ? "btn primary" : "btn", type: "button", onclick, ...extra }, label);
  const actions = (...kids) => h("div", { class: "ag-actions" }, ...kids);

  // --- tutorial --------------------------------------------------------------------
  function tutorial(done) {
    const d = data;
    const sealed = d.designs.find((x) => x.topology === "none" && x.filler === "none");
    const over = sealed.t_min.find((t, i) => sealed.T_C[i] > d.T_limit_C);
    const steps = [
      {
        title: "Batteries heat up when they work hard",
        body: () => [
          para("An electric car's battery is thousands of small cells packed tightly together. The pack in this game holds 3,360 of them: 96 in a row to make the voltage, 35 side by side for the capacity."),
          para("Driving fast and charging quickly push a lot of current through every cell, and each cell turns some of it into heat. A cell at the edge can lose that heat to the air; a cell in the middle is surrounded by other warm cells and ", b("has nowhere to put it"), "."),
        ],
        visual: () => h("div", { class: "pk-cells", "aria-hidden": "true" }, Array.from({ length: 45 }, (_, i) => {
          const r = Math.floor(i / 9), c = i % 9;
          const heat = Math.max(0, 1 - Math.hypot((c - 4) / 4.5, (r - 2) / 2.5));
          return h("span", { style: `--heat:${heat.toFixed(2)}` });
        }), h("small", {}, "Illustration: the middle runs hottest")),
      },
      {
        title: "Too hot is a problem",
        body: () => [
          para("Heat wears battery cells out faster, and past a point it's unsafe. So a cooling design must keep every cell under a limit: in this game, ", b(`${d.T_limit_C} °C`), ". And a charger won't charge a cell that's too hot (above 50 °C for this cell), so a hot pack can't be charged."),
          para("With no cooling at all, PackTherm finds a hot day's motorway drive takes the hottest cell over the limit in ", b(hm(over)), " and up to ", b(degC(sealed.T_peak_C)), ": then the charger refuses to charge it."),
        ],
        visual: () => chart(tempChart(d, [{ d: sealed, cls: "sealed" }], { label: `The hottest cell with no cooling: up to ${degC(sealed.T_peak_C)}` })),
      },
      {
        title: "Ways to keep a pack cool",
        body: () => h("ul", { class: "pk-ways" },
          h("li", {}, b("Air:"), " fans blow air through the gaps between the cells. Light, but the fans use energy, and more the harder they blow."),
          h("li", {}, b("Liquid:"), " coolant flows through a metal plate under the cells, or a thin ribbon winding along their sides. It moves heat very well, but the metal and coolant add weight."),
          h("li", {}, b("Wax (phase-change material):"), " fills the gaps and soaks up heat as it melts, like ice in a drink. It has to freeze again before the next trip."),
          h("li", {}, b("A chiller:"), " a fridge for the coolant. It holds the cells at the day's temperature, but it costs energy to run.")),
      },
      {
        title: "What PackTherm does in real life",
        body: () => [
          para("Every choice is a trade: weight costs the car range, and energy spent on cooling is energy not spent on driving. With dozens of combinations, building and testing each one would take months."),
          para("PackTherm simulates them all: this study's ", b(`${d.designs.length} designs`), " in under a minute in its fast mode. Its model of the cells is checked against measurements from real ones, to a median error of 0.65 K over 48 blind tests."),
          para(b("Your job:"), " design the cooling for a hot road trip. There are two prizes, and one design can't win both."),
        ],
      },
    ];
    let i = 0;
    const draw = () => {
      const step = steps[i];
      heading("How it works", step.title);
      const last = i === steps.length - 1;
      show(
        h("div", { class: "ag-step" }, step.body(), step.visual?.()),
        h("p", { class: "ag-dots", "aria-label": `Step ${i + 1} of ${steps.length}` }, steps.map((_, k) => h("span", { class: k === i ? "on" : "" }))),
        actions(
          i > 0 ? button("Back", () => ((i -= 1), play("page"), draw())) : h("span"),
          h("span", { class: "ag-grow" }),
          last ? null : button("Skip", done),
          button(last ? "Play" : "Next", () => (last ? done() : ((i += 1), play("page"), draw())), true, { "data-focus": true })
        )
      );
    };
    draw();
  }

  // --- the bench -----------------------------------------------------------------------
  function prizeBadges() {
    const w = won();
    return h("div", { class: "pk-badges" }, Object.entries(PRIZES).map(([k, p]) =>
      h("span", { class: `pk-badge ${k}${w[k] ? " won" : ""}` },
        h("img", { src: `${BASE}assets/ui/trophy.png`, alt: "", width: 20, height: 20 }),
        `${p.name}${w[k] ? ": won" : ""}`)));
  }

  function group(legend, items, note) {
    return h("fieldset", { class: "pk-group" }, h("legend", {}, legend),
      h("div", { class: "pk-seg" }, items), note ? h("p", { class: "pk-note" }, note) : null);
  }
  const seg = (label, on, onclick, disabled = false, extra = {}) =>
    h("button", { class: `pk-opt${on ? " on" : ""}`, type: "button", "aria-pressed": on ? "true" : "false", disabled, onclick, ...extra }, label);

  function bench(focus) {
    const d = data;
    choice = settle(d, choice ?? { topology: "air", flow: 0, filler: "none", chiller: false });
    const o = options(d, choice.topology);
    const design = find(d, choice);
    const pickTo = (patch, sel) => {
      choice = settle(d, { ...choice, ...patch });
      play("pop");
      bench(sel);
    };
    heading("Keep the pack cool", "Design the cooling");
    const coolNote = {
      none: "Nothing between the cells but still air.",
      air: "Fans blow air through the gaps: light, but the fans use energy.",
      bottom: "Coolant runs through a metal plate under the cells.",
      ribbon: "A thin channel of coolant winds along the cells' sides.",
    }[choice.topology];
    show(
      para(`A 61 kWh pack drives at 130 km/h from 90 % to 10 % charge on a ${d.ambient_C} °C day, then rapid-charges to 80 %. To pass, its hottest cell must stay under ${d.T_limit_C} °C, no cell may run more than 5 K hotter in one part than another, the charger must be able to charge it, and it must be ready to go again (cooled down, any wax frozen) within 3 hours.`),
      group("Cooling", COOLING.map((c) => seg(c.name, choice.topology === c.id, () => pickTo({ topology: c.id }, `[data-cool="${c.id}"]`), false, { "data-cool": c.id })), coolNote),
      group("Flow per cell",
        o.flows.length ? o.flows.map((f) => seg(`${f} g/s`, choice.flow === f, () => pickTo({ flow: f }, `[data-flow="${f}"]`), false, { "data-flow": f })) : [seg("None", true, null, true)],
        o.flows.length ? (choice.topology === "air" ? "Grams of air a second past each cell." : "Grams of coolant a second for each cell.") : "No air or coolant flows."),
      group("Filler between the cells",
        FILLERS.map((f) => seg(f.name, choice.filler === f.id, () => pickTo({ filler: f.id }, `[data-fill="${f.id}"]`), !o.fillers.includes(f.id), { "data-fill": f.id })),
        o.fillers.length === 1 ? "Air needs the gaps clear, so no filler." : "Wax that melts as it soaks up heat: RT42 melts at 42 °C, RT31 at 31 °C, and graphite helps heat into the wax."),
      group("Chiller",
        [seg("Off", !choice.chiller, () => pickTo({ chiller: false }, '[data-chill="off"]'), !o.chiller, { "data-chill": "off" }), seg("On", choice.chiller, () => pickTo({ chiller: true }, '[data-chill="on"]'), !o.chiller, { "data-chill": "on" })],
        o.chiller ? "A fridge that cools the coolant to 15 °C before it reaches the cells." : "Only with liquid cooling."),
      h("div", { class: "pk-summary" },
        h("p", {}, b("Your design: "), describe(design), "."),
        h("p", {}, "It adds ", b(massPct(design.mass_pct)), " to the pack's mass.")),
      prizeBadges(),
      actions(
        button("How it works", () => tutorial(() => bench())),
        h("span", { class: "ag-grow" }),
        button("Drive", () => drive(design), true, { "data-focus": !focus })
      )
    );
    if (focus) body.querySelector(focus)?.focus({ preventScroll: true });
  }

  // --- the drive -----------------------------------------------------------------------
  function drive(design) {
    if (calm()) return result(design);
    const d = data;
    heading("Keep the pack cool · driving", describe(design).replace(/^./, (c) => c.toUpperCase()));
    const box = chart(tempChart(d, [{ d: design, cls: "mine" }], { upto: 0, label: "The hottest cell's temperature so far" }));
    const clock = h("b", {}, "0 min");
    const where = h("span", {}, stage(d, 0));
    const temp = h("b", {}, degC(design.T_C[0]));
    show(
      h("p", { class: "pk-live", "aria-live": "off" }, clock, " · ", where, " · hottest cell ", temp),
      box,
      para("The hottest cell in the pack, as PackTherm simulated it for this design."),
      actions(h("span", { class: "ag-grow" }), button("Skip to the end", () => result(design), false, { "data-focus": true }))
    );
    const ms = 5200;
    const t0 = performance.now();
    const frame = () => {
      const f = Math.min(1, (performance.now() - t0) / ms);
      const t = f * d.t_end;
      box.innerHTML = tempChart(d, [{ d: design, cls: "mine" }], { upto: t, label: "The hottest cell's temperature so far" });
      clock.textContent = hm(t);
      where.textContent = stage(d, t);
      const c = tempAt(design, t);
      temp.textContent = degC(c);
      temp.classList.toggle("hot", c > d.T_limit_C);
      if (f < 1) timer = requestAnimationFrame(frame);
      else result(design);
    };
    timer = requestAnimationFrame(frame);
  }

  // --- the result ----------------------------------------------------------------------
  function stats(d) {
    const row = (name, value, note) => h("div", { class: "pk-stat" }, h("span", {}, name), b(value), note ? h("small", {}, note) : null);
    return h("div", { class: "pk-stats" },
      row("Hottest cell", degC(d.T_peak_C), `limit ${data.T_limit_C} °C`),
      row("Mass added", massPct(d.mass_pct), "of the pack"),
      row("Energy to run it", energyPct(d.energy_pct), "of the energy moved"),
      d.recovery_min != null ? row("Ready again", hm(d.recovery_min), "limit 3 hours") : null);
  }

  function why(d) {
    const out = [];
    for (const r of reasons(d)) {
      if (r === "hot") out.push(`Too hot: its hottest cell reached ${degC(d.T_peak_C)}, over the ${data.T_limit_C} °C limit.`);
      else if (r === "uneven") out.push("Too uneven: one part of a cell ran more than 5 K hotter than another. A chiller pulling the heat out through the base alone does that.");
      else if (r === "slow") out.push(d.filler.startsWith("RT31")
        ? "Not ready in time: RT31 melts at 31 °C, below today's air, so only the cooling can freeze it again, and it hadn't within 3 hours."
        : d.filler === "none" ? "Not ready in time: it was still hot 3 hours after the charge."
        : "Not ready in time: it hadn't cooled down, and its wax frozen again, within 3 hours.");
      else if (r === "not charged") out.push(`The charger wouldn't charge it: the cells stayed too hot to charge, and ${Math.round(d.charge_left_pct)} % of the charge never went in.`);
      else out.push(`It fails PackTherm's "${r}" check.`);
    }
    return out;
  }
  function tip(d) {
    const rs = reasons(d);
    if (rs.includes("not charged")) return "Without cooling the charger can't do its job. Add some.";
    if (rs.includes("slow") && d.filler.startsWith("RT31")) return "Try RT42, which melts above today's air temperature, or no wax.";
    if (rs.includes("uneven")) return "Try the side ribbon, which cools the whole side of each cell, or the plate without the chiller.";
    if (rs.includes("hot")) return "Try more cooling: a higher flow, liquid instead of air, or a chiller.";
    return "Try another combination.";
  }

  function result(design) {
    const d = data;
    const v = verdict(design);
    const prizes = prizeOf(d, design);
    if (v === "pass" && prizes.length) return win(design, prizes[0]);
    const line = chart(tempChart(d, [{ d: design, cls: "mine" }], { label: `The hottest cell over the trip: up to ${degC(design.T_peak_C)}` }));
    const again = actions(
      button("Change the design", () => bench(), true, { "data-focus": true }),
      h("span", { class: "ag-grow" }),
      button("How it works", () => tutorial(() => bench()))
    );
    if (v === "fail") {
      heading("Keep the pack cool · result", "It doesn't pass");
      return show(line, why(design).map((t) => para(t)), h("p", { class: "pk-tip" }, b("Tip: "), tip(design)), stats(design), again);
    }
    if (v === "fragile") {
      heading("Keep the pack cool · result", "It passes, but only just");
      return show(line,
        para("It passes with new cells. But PackTherm checks the best trade-offs again as an aged pack, with each cell's resistance at its datasheet's maximum plus 20 % for ageing, and then ",
          design.T_peak_worst_C != null ? ["its hottest cell reaches ", b(degC(design.T_peak_worst_C)), "."] : "it fails.",
          " A design that only passes while the cells are new isn't one to build, so it can't win a prize."),
        h("p", { class: "pk-tip" }, b("Tip: "), "a little more cooling gives it the margin."),
        stats(design), again);
    }
    // passes (and, if PackTherm re-checked it, aged too): where it sits among the others, and how far from each prize
    heading("Keep the pack cool · result", "It passes");
    const light = pickDesign(d, "lightest"), energy = pickDesign(d, "energy");
    const near = [];
    if (design.mass_pct <= light.mass_pct + 1e-9) near.push(`As light as it gets, but it uses ${energyPct(design.energy_pct)} to run: at this mass, a design that passes can use less.`);
    else near.push(`The lightest design that passes adds only ${massPct(light.mass_pct)}.`);
    near.push(`The one that uses least energy needs just ${energyPct(energy.energy_pct)}.`);
    show(line,
      para(design.T_peak_worst_C != null
        ? "It passes with new cells and again as an aged pack. It just isn't the best at either thing."
        : "It passes with new cells. PackTherm checks only the best trade-offs again as an aged pack, and this isn't one of them."),
      stats(design),
      h("h3", { class: "ag-h3" }, "Every design that passes"),
      chart(tradeChart(d, design), "trade"),
      h("p", { class: "ag-note" }, h("span", { class: "key mine" }), " yours  ", h("span", { class: "key light" }), " lightest  ", h("span", { class: "key energy" }), " least energy"),
      near.map((t) => para(t)),
      prizeBadges(),
      again);
  }

  function win(design, prize) {
    const d = data;
    const was = won();
    save({ won: { ...was, [prize]: true } });
    const both = Object.keys(PRIZES).every((k) => won()[k]);
    play("fanfare");
    const other = prize === "lightest" ? "energy" : "lightest";
    const otherD = pickDesign(d, other);
    const balanced = d.designs.find((x) => x.design === d.picks.balanced);
    heading("Keep the pack cool · prize", PRIZES[prize].name);
    const ratio = prize === "lightest" ? design.energy_pct / otherD.energy_pct : design.mass_pct / otherD.mass_pct;
    const banner = prize === "lightest"
      ? h("div", { class: "pk-prize light" },
          h("img", { src: `${BASE}assets/ui/tile_wind.png`, alt: "", width: 66, height: 68 }),
          h("div", {}, h("p", { class: "pk-prize-title" }, `${massPct(design.mass_pct)} added: nothing lighter passes`),
            h("p", {}, `Of the ${passing(d).length} designs that pass, leaving out those that fail with aged cells, this adds the least to the pack's mass, so the car keeps the most of its range.`)))
      : h("div", { class: "pk-prize energy" },
          h("img", { src: `${BASE}assets/ui/tile_battery.png`, alt: "", width: 66, height: 67 }),
          h("div", {}, h("p", { class: "pk-prize-title" }, `${energyPct(design.energy_pct)} of the energy: nothing that passes uses less`),
            h("p", {}, `Of the ${passing(d).length} designs that pass, leaving out those that fail with aged cells, this spends the least on pumps, fans and chillers, so more of the battery goes on driving.`)));
    const catchLine = prize === "lightest"
      ? ["The catch: its fans use ", b(energyPct(design.energy_pct)), " of the energy moved, about ", b(`${Math.round(ratio)} times`), " the design that uses least."]
      : ["The catch: its hardware, coolant and wax add ", b(massPct(design.mass_pct)), " to the pack's mass, about ", b(`${Math.round(ratio)} times`), " the lightest design that passes."];
    show(
      banner,
      stats(design),
      chart(tempChart(d, [{ d: design, cls: prize === "lightest" ? "light" : "energy" }], { label: `The hottest cell over the trip: up to ${degC(design.T_peak_C)}` })),
      para(...catchLine),
      both
        ? h("div", { class: "pk-both" },
            h("p", { class: "pk-prize-title" }, "Both prizes, with two different designs"),
            h("p", {}, "That's the trade-off PackTherm exists for: the lightest pack and the cheapest to run are never the same design. Between them it also suggests a balanced one: ", b(describe(balanced)), `, adding ${massPct(balanced.mass_pct)} and using ${energyPct(balanced.energy_pct)}.`))
        : null,
      prizeBadges(),
      actions(
        both ? button("Design another", () => bench(), true, { "data-focus": true })
          : button("Go for the other prize", () => bench(), true, { "data-focus": true }),
        h("span", { class: "ag-grow" }),
        h("a", { class: "btn", href: PACKTHERM, target: "_blank", rel: "noopener" }, "Run your own study in PackTherm")
      )
    );
  }

  // --- opening and closing -------------------------------------------------------------
  $("pk-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => {
    cancelAnimationFrame(timer);
    onClose();
  });

  return async function open() {
    if (dialog.open) return;
    dialog.showModal();
    onOpen();
    heading("Keep the pack cool", "Loading PackTherm's study…");
    show(para("Loading…"));
    try {
      await load();
    } catch {
      heading("Keep the pack cool", "The study couldn't be loaded");
      return show(para("Check the connection and try again."), actions(button("Try again", () => { dialog.close(); open(); }, true, { "data-focus": true })));
    }
    if (saved().tutorial) bench();
    else tutorial(() => (save({ tutorial: true }), bench()));
  };
}
