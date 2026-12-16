// "Melt timing": a minigame for the phase-change microbeads paper in the library,
// in its own window (plain HTML, like the project window, so it works with a
// keyboard and a screen reader). The rules are in src/games/melt.js.
//
// First a short tutorial in plain words, for anyone: why melting soaks up heat,
// what the paper's beads are, what materials like them do in real life. Then
// three made-up gadgets that heat in bursts: pack each with just enough beads to
// keep it under its limit. The fewest grams that work earns three stars.

import { BEADS, LEVELS, STEP, run, stars as starsFor, fmtG, fmtS } from "../games/melt.js";
import { store } from "../state.js";
import { STORAGE } from "../config.js";
import { play } from "../audio.js";
import { h, calm } from "./gamekit.js";

const $ = (id) => document.getElementById(id);
const narrow = () => window.matchMedia("(max-width: 560px)").matches;
const para = (...kids) => h("p", { class: "ag-text" }, ...kids);
const b = (text) => h("b", {}, text);
const degC = (x) => `${x.toFixed(1)} °C`;
const starText = (n) => "★".repeat(n) + "☆".repeat(3 - n);

// The gadget's temperature over the run: yours (drawn up to `upto` seconds), and
// with no beads (dashed), against its limit and the beads' melting point.
function meltChart(level, mine, none, { upto = Infinity, label = "" } = {}) {
  const W = narrow() ? 360 : 600, H = 210, L = 38, R = 10, T = 14, B = 24;
  const temps = [...none.T, ...(mine ? mine.T : []), level.limitC + 4];
  const yMin = Math.floor((level.startC - 1) / 5) * 5;
  const yMax = Math.ceil((Math.max(...temps) + 1) / 5) * 5;
  const x = (t) => L + (t / level.endS) * (W - L - R);
  const y = (c) => T + ((yMax - c) / (yMax - yMin)) * (H - T - B);
  const parts = [`<rect class="pk-bg" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>`];
  for (const [a, z] of level.bursts) parts.push(`<rect class="ml-burst" x="${x(a)}" y="${T}" width="${x(z) - x(a)}" height="${H - T - B}"/>`);
  for (let g = yMin; g <= yMax; g += 10) parts.push(`<line class="pk-grid" x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}"/>`, `<text class="pk-ylab" x="${L - 5}" y="${y(g) + 3}">${g}°</text>`);
  const tick = level.endS > 200 ? 60 : 30;
  for (let s = 0; s <= level.endS; s += tick) parts.push(`<text class="pk-xlab" x="${x(s)}" y="${H - 8}">${fmtS(s)}</text>`);
  parts.push(`<line class="ml-meltline" x1="${L}" x2="${W - R}" y1="${y(BEADS.meltC)}" y2="${y(BEADS.meltC)}"/>`, `<text class="ml-meltlab" x="${W - R - 4}" y="${y(BEADS.meltC) + 12}" text-anchor="end">beads melt, ${BEADS.meltC} °C</text>`);
  parts.push(`<line class="pk-limit" x1="${L}" x2="${W - R}" y1="${y(level.limitC)}" y2="${y(level.limitC)}"/>`, `<text class="pk-limlab" x="${W - R - 4}" y="${y(level.limitC) - 4}">limit ${level.limitC} °C</text>`);
  const line = (r, cls, until) => {
    const pts = r.t.filter((t) => t <= until).map((t, i) => `${x(t).toFixed(1)},${y(r.T[i]).toFixed(1)}`);
    return `<polyline class="pk-line ${cls}" points="${pts.join(" ")}"/>`;
  };
  parts.push(line(none, "ml-none", Infinity));
  if (mine) {
    parts.push(line(mine, "mine", upto));
    if (upto < Infinity) {
      const i = Math.min(mine.t.length - 1, Math.floor(upto));
      parts.push(`<circle class="pk-now mine" cx="${x(mine.t[i])}" cy="${y(mine.T[i])}" r="4"/>`);
    }
  }
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${parts.join("")}</svg>`;
}

// A jar of beads: one for each half-gram, up to its size, clear as they melt.
function jar(grams, melted = 0, max = 40) {
  const n = Math.round(grams / STEP);
  const shown = Math.min(n, max);
  const clear = Math.round(melted * shown);
  return h("div", { class: "ml-jar", role: "img", "aria-label": `${fmtG(grams)} of beads${melted ? `, ${Math.round(melted * 100)} % melted` : ""}` },
    // filled from the bottom up; the top ones melt first
    Array.from({ length: max }, (_, i) => {
      const fromTop = i - (max - shown);
      return h("span", { class: fromTop < 0 ? "empty" : fromTop < clear ? "melted" : "" });
    }),
    n > max ? h("small", {}, `each bead here is ${fmtG((n / max) * STEP)}`) : null);
}

export function setupMeltGame({ onOpen, onClose }) {
  const dialog = $("melt");
  const body = $("ml-body");
  const saved = () => store.get(STORAGE.melt, {});
  const save = (patch) => store.set(STORAGE.melt, { ...saved(), ...patch });
  const best = (id) => saved().stars?.[id] ?? 0;
  const chosen = {}; // grams picked per level this visit
  let timer = 0;

  function heading(kicker, title) {
    $("ml-kicker").textContent = kicker;
    $("ml-title").textContent = title;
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
    const steps = [
      {
        title: "Melting soaks up heat",
        body: () => [
          para("Put ice in a drink and the drink stays near 0 °C until the ice has gone. Melting takes in heat ", b("without getting any warmer"), ": the heat goes into turning solid to liquid instead."),
          para("Every material that melts does this, at its own melting point. Pick one that melts at the right temperature and it works like a heat sponge: it holds whatever it's packed around at that temperature until it has all melted."),
        ],
        visual: () => h("div", { class: "pk-chart", html: `<svg viewBox="0 0 360 150" role="img" aria-label="Illustration: temperature rises, stays flat while melting, then rises again"><rect class="pk-bg" x="30" y="10" width="320" height="110"/><polyline class="pk-line mine" points="30,112 130,62 250,62 350,18"/><text class="ml-meltlab" x="190" y="54" text-anchor="middle">melting: flat</text><text class="pk-xlab" x="190" y="140">heat put in →</text><text class="pk-ylab" x="24" y="66" transform="rotate(-90 14 66)">temperature</text></svg>` }, h("small", {}, "Illustration")),
      },
      {
        title: "Beads that melt at 56 °C",
        body: () => [
          para("In our paper we made beads of palmitic acid, a waxy fat, sealed inside thin shells of calcium alginate so it can melt without leaking out. Each is 0.7 to 1.2 mm across, about the size of a grain of coarse sand."),
          para("Measured in the lab, they melt at about ", b(`${BEADS.meltC} °C`), " and soak up about ", b(`${BEADS.joulesPerGram} J for every gram`), " while they melt: enough to warm a gram of water by about 19 °C."),
        ],
        visual: () => jar(12, 0, 24),
      },
      {
        title: "What they're for in real life",
        body: () => h("ul", { class: "pk-ways" },
          h("li", {}, b("Bursts of heat:"), " electronics and battery packs that work hard for a while and then rest. The material holds them at its melting point through the burst, then freezes again as they cool. PackTherm's battery packs use a wax this way."),
          h("li", {}, b("Storing heat:"), " heat from the sun, or left over from a machine, saved as melt and given back as the material freezes."),
          h("li", {}, b("Why beads:"), " the shell keeps the material in place when it's liquid, and small beads let heat in and out quickly.")),
      },
      {
        title: "Your job",
        body: () => [
          para("Each level is a gadget that heats up in bursts. Pack in just enough beads to keep it at or under its limit."),
          para("Too few, and they all melt and it overheats. Too many is wasted weight. The fewest grams that work earns ", b("three stars"), "."),
          h("p", { class: "ag-note" }, "The gadgets are made up for the game. The beads' melting point and heat are the paper's."),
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

  // --- the gadgets ---------------------------------------------------------------------
  const unlocked = (k) => k === 0 || best(LEVELS[k - 1].id) > 0;
  function levels() {
    heading("Melt timing", "Pick a gadget");
    const total = LEVELS.reduce((n, L) => n + best(L.id), 0);
    const firstOpen = LEVELS.findIndex((L, k) => unlocked(k) && best(L.id) < 3);
    show(
      h("div", { class: "ml-levels" }, LEVELS.map((L, k) => {
        const open = unlocked(k);
        return h("button", {
          class: `ml-level${open ? "" : " locked"}`, type: "button", disabled: !open, onclick: () => plan(k),
          "data-focus": k === (firstOpen < 0 ? 0 : firstOpen),
          "aria-label": `${k + 1}. ${L.name}${open ? `, ${best(L.id)} of 3 stars` : ", locked: pass the one before"}`,
        },
        h("span", { class: "ml-n" }, `${k + 1}`),
        h("b", {}, L.name),
        h("span", { class: "ml-blurb" }, open ? L.blurb : "Pass the one before to open."),
        h("span", { class: "ml-stars", "aria-hidden": "true" }, starText(best(L.id))));
      })),
      total === 9
        ? h("div", { class: "pk-both" }, h("p", { class: "pk-prize-title" }, "All nine stars"), h("p", {}, "The fewest beads for every gadget. The beads themselves are in the library: ", h("a", { href: "https://link.springer.com/chapter/10.1007/978-981-95-8868-8_9", target: "_blank", rel: "noopener" }, "read the paper"), "."))
        : h("p", { class: "ag-note" }, `${total} of 9 stars.`),
      actions(button("How it works", () => tutorial(levels)))
    );
  }

  function spec(L) {
    const parts = L.bursts.map(([a, z, w], i) => `${w} W for ${fmtS(z - a)}${i < L.bursts.length - 1 ? `, then rests ${fmtS(L.bursts[i + 1][0] - z)}` : ""}`);
    return `Heats at ${parts.join(", then ")}. Starts at ${L.startC} °C; must stay at or under ${L.limitC} °C${L.lossWperK ? `; loses heat to the ${L.airC} °C air` : ""}.`;
  }

  function plan(k, focusSel) {
    const L = LEVELS[k];
    const g = chosen[L.id] ?? 0;
    const none = run(L, 0);
    const set = (v, sel) => {
      chosen[L.id] = Math.max(0, Math.min(L.maxGrams, Math.round(v / STEP) * STEP));
      plan(k, sel);
    };
    heading(`Melt timing · ${k + 1} of ${LEVELS.length}`, L.name);
    const slider = h("input", { type: "range", min: 0, max: L.maxGrams, step: STEP, value: g, id: "ml-grams", "aria-label": "Grams of beads" });
    slider.addEventListener("input", () => set(Number(slider.value), "#ml-grams"));
    show(
      para(L.blurb),
      h("p", { class: "ag-source" }, spec(L)),
      h("div", { class: "pk-chart", html: meltChart(L, null, none, { label: `With no beads it would reach ${degC(none.peak)}` }) }),
      h("p", { class: "ag-note" }, h("span", { class: "key ml-none" }), ` with no beads: up to ${degC(none.peak)}. The shaded parts are when it heats.`),
      h("div", { class: "ml-pack" },
        jar(g, 0, 40),
        h("div", { class: "ml-pick" },
          h("label", { for: "ml-grams", class: "ml-label" }, "Beads to pack in"),
          h("div", { class: "ml-row" },
            button("−", () => set(g - STEP, "[data-less]"), false, { "data-less": true, "aria-label": "Half a gram fewer", disabled: g <= 0 }),
            slider,
            button("+", () => set(g + STEP, "[data-more]"), false, { "data-more": true, "aria-label": "Half a gram more", disabled: g >= L.maxGrams })),
          h("p", { class: "ml-amount" }, b(fmtG(g)), ` soaks up ${Math.round(g * BEADS.joulesPerGram)} J while melting`))),
      actions(
        button("Gadgets", levels),
        h("span", { class: "ag-grow" }),
        button("Heat it", () => heat(k), true, { "data-focus": !focusSel })
      )
    );
    if (focusSel) body.querySelector(focusSel)?.focus({ preventScroll: true });
  }

  // --- the run -------------------------------------------------------------------------
  function heat(k) {
    const L = LEVELS[k];
    const g = chosen[L.id] ?? 0;
    const r = run(L, g);
    if (calm()) return result(k, r);
    const none = run(L, 0);
    const box = h("div", { class: "pk-chart", html: meltChart(L, r, none, { upto: 0 }) });
    const clock = h("b", {}, "0 s");
    const temp = h("b", {}, degC(r.T[0]));
    const beads = h("div", {}, jar(g, 0, 40));
    show(
      h("p", { class: "pk-live" }, clock, " · ", temp),
      box,
      beads,
      actions(h("span", { class: "ag-grow" }), button("Skip to the end", () => result(k, r), false, { "data-focus": true }))
    );
    const ms = 4000;
    const t0 = performance.now();
    let lastShown = -1;
    const frame = () => {
      const f = Math.min(1, (performance.now() - t0) / ms);
      const s = Math.floor(f * L.endS);
      if (s !== lastShown) {
        lastShown = s;
        box.innerHTML = meltChart(L, r, none, { upto: s, label: "The gadget's temperature so far" });
        clock.textContent = fmtS(s);
        temp.textContent = degC(r.T[s]);
        temp.classList.toggle("hot", r.T[s] > L.limitC);
        beads.replaceChildren(jar(g, r.melted[s], 40));
      }
      if (f < 1) timer = requestAnimationFrame(frame);
      else result(k, r);
    };
    timer = requestAnimationFrame(frame);
  }

  function result(k, r) {
    const L = LEVELS[k];
    const g = r.grams;
    const n = starsFor(L, g);
    const was = best(L.id);
    if (n > was) save({ stars: { ...(saved().stars ?? {}), [L.id]: n } });
    const none = run(L, 0);
    const next = k + 1 < LEVELS.length ? k + 1 : null;
    const lines = [];
    if (!r.passed) {
      play("close");
      heading(`Melt timing · ${L.name}`, "Too hot");
      lines.push(g > 0 && r.allMeltedAt != null
        ? ["Every bead had melted by ", b(fmtS(r.allMeltedAt)), ", and then it climbed to ", b(degC(r.peak)), `, over its ${L.limitC} °C limit.`]
        : ["With no beads it climbed to ", b(degC(r.peak)), `, over its ${L.limitC} °C limit.`]);
      lines.push(["Try more beads."]);
    } else {
      play(n === 3 ? "fanfare" : "pop");
      heading(`Melt timing · ${L.name}`, n === 3 ? "Kept cool, with the fewest beads" : "Kept cool");
      lines.push([`${fmtG(g)} kept it at or under ${L.limitC} °C: it peaked at `, b(degC(r.peak)), "."]);
      if (L.bursts.length > 1) {
        const restMid = Math.round((L.bursts[0][1] + L.bursts[1][0]) / 2);
        const firstPeak = Math.max(...r.melted.slice(0, L.bursts[0][1] + 1));
        if (r.melted[restMid] < firstPeak) lines.push(["In the rest the beads froze again as it cooled, so the same beads worked through both bursts."]);
      } else if (n === 3 && !L.lossWperK) {
        const w = L.bursts[0][2];
        lines.push([`Every gram melting soaks up ${BEADS.joulesPerGram} J: at ${w} W, that holds it flat at ${BEADS.meltC} °C for another ${Math.round(BEADS.joulesPerGram / w)} seconds.`]);
      }
      if (n < 3) lines.push([n === 2 ? "Within a gram of the fewest that works. Can you trim it?" : "Fewer beads would still work. Try trimming."]);
    }
    show(
      h("p", { class: "ml-starline", "aria-label": `${n} of 3 stars` }, starText(n)),
      h("div", { class: "pk-chart", html: meltChart(L, r, none, { label: `Your gadget peaked at ${degC(r.peak)}` }) }),
      h("p", { class: "ag-note" }, h("span", { class: "key mine" }), ` with ${fmtG(g)}  `, h("span", { class: "key ml-none" }), " with none"),
      lines.map((l) => para(...l)),
      actions(
        button("Change the beads", () => plan(k), !r.passed || n < 3, { "data-focus": !r.passed || n < 3 || next == null }),
        button("Gadgets", levels),
        h("span", { class: "ag-grow" }),
        next != null && r.passed ? button(`Next: ${LEVELS[next].name}`, () => plan(next), n === 3, { "data-focus": n === 3 }) : null
      )
    );
  }

  // --- opening and closing -------------------------------------------------------------
  $("ml-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => {
    cancelAnimationFrame(timer);
    onClose();
  });

  return function open() {
    if (dialog.open) return;
    dialog.showModal();
    onOpen();
    if (saved().tutorial) levels();
    else tutorial(() => (save({ tutorial: true }), levels()));
  };
}
