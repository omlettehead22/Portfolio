// "Beat the optimiser": a minigame for the Agile Flex Optimiser, in its own window
// (plain HTML, like the project window, so it works with a keyboard and a screen
// reader). The rules are in src/games/agile.js; tonight's prices come from
// src/grid.js, and the real day from the optimiser's back-test is bundled in
// public/games/agile_day.json (made by tools/make_agile_day.py).
//
// First a short tutorial in plain words, for anyone: what a half-hourly price
// is, why the time you charge matters, and what this does in real life. Then
// level 1 (the car, tonight's prices); matching the best possible unlocks
// level 2 (the car and a home battery, over one real day the optimiser planned).

import { agileNight } from "../grid.js";
import {
  SLOTS_NEEDED, NEED, PER_SLOT, nightBill, bestPicks, plugInBill, samePenny,
  dayBill, planBill, dayPlugInBill, isPlugged, londonTime, pounds,
} from "../games/agile.js";
import { store } from "../state.js";
import { STORAGE } from "../config.js";
import { play } from "../audio.js";

const BASE = import.meta.env.BASE_URL;
const $ = (id) => document.getElementById(id);
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// h("p", { class: "x", onclick }, "text", child…): a small element builder
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style") el.style.cssText = v;
    else if (k === "html") el.innerHTML = v; // only ever our own fixed strings
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
  return el;
}

const dateLabel = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", day: "numeric", month: "long" });
const nightName = (slots) => {
  const a = new Date(slots[0].from);
  const b = new Date(slots.at(-1).from);
  return `${dateLabel.format(a).split(" ")[0]} to ${dateLabel.format(b)}`;
};
const p = (pence) => `${pence < 0 ? "−" : ""}${Math.abs(pence).toFixed(2)}p`;

export function setupAgileGame({ onOpen, onClose }) {
  const dialog = $("agile");
  const body = $("ag-body");
  const saved = () => store.get(STORAGE.agile, {});
  const save = (patch) => store.set(STORAGE.agile, { ...saved(), ...patch });

  let night = null; // { slots, live, label }
  let day = null; // the bundled real day
  let picks = [];
  let timer = 0;

  async function loadDay() {
    if (day) return day;
    const res = await fetch(`${BASE}games/agile_day.json`);
    const d = await res.json();
    day = { ...d, slots: d.slots.map((s) => ({ ...s, plugged: isPlugged(s.from) })) };
    return day;
  }

  async function loadNight() {
    if (night) return night;
    try {
      const n = await agileNight();
      night = { slots: n.slots, live: true, when: "tonight", label: `tonight, ${nightName(n.slots)} (live)` };
    } catch {
      // the live prices couldn't be had: the real night from the optimiser's data, dated
      const d = await loadDay();
      const slots = d.slots.filter((s) => s.plugged).map(({ from, price }) => ({ from, price }));
      night = { slots, live: false, when: `the night of ${d.label}`, label: `the night of ${d.label} (real prices from the optimiser's data: tonight's couldn't be reached)` };
    }
    return night;
  }

  function heading(kicker, title) {
    $("ag-kicker").textContent = kicker;
    $("ag-title").textContent = title;
  }
  // A new screen starts at the top. Redrawing the same screen after a pick
  // (keep) holds the window and the sideways charts where they were, so a
  // phone doesn't jump back to 18:00 after every tap.
  let keep = false;
  function show(...kids) {
    cancelAnimationFrame(timer);
    const card = dialog.querySelector(".card");
    const top = card.scrollTop;
    const lefts = [...body.querySelectorAll(".ag-scroll")].map((e) => e.scrollLeft);
    body.replaceChildren(...kids.flat().filter((k) => k != null && k !== false));
    const scrolls = [...body.querySelectorAll(".ag-scroll")];
    scrolls.forEach((e) => {
      e.classList.toggle("more", e.scrollWidth > e.clientWidth + 1);
      e.onscroll = () => e.classList.toggle("more", e.scrollLeft + e.clientWidth < e.scrollWidth - 1);
    });
    if (keep) {
      card.scrollTop = top;
      scrolls.forEach((e, k) => (e.scrollLeft = lefts[k] ?? 0));
      keep = false;
      return;
    }
    card.scrollTop = 0;
    body.querySelector("[data-focus]")?.focus();
  }
  const refocus = (sel) => body.querySelector(sel)?.focus({ preventScroll: true });
  const button = (label, onclick, primary = false, extra = {}) =>
    h("button", { class: primary ? "btn primary" : "btn", type: "button", onclick, ...extra }, label);
  const actions = (...kids) => h("div", { class: "ag-actions" }, ...kids);

  // --- prices as bars --------------------------------------------------------
  // A row of bars, one per half-hour, above or below a zero line. With onPick,
  // each bar is a button that picks or unpicks its half-hour.
  function bars(slots, { picked = [], best = [], onPick = null, now = -1, tall = 150 } = {}) {
    const max = Math.max(...slots.map((s) => Math.abs(s.price)), 1);
    const neg = Math.max(0, ...slots.map((s) => -s.price));
    const below = Math.round((neg / max) * tall);
    const tick = slots.length > 30 ? 8 : 6;
    const cols = slots.map((s, i) => {
      const up = Math.round((Math.max(0, s.price) / max) * tall);
      const down = Math.round((Math.max(0, -s.price) / max) * tall);
      const cls = ["ag-bar", picked.includes(i) && "on", best.includes(i) && "best", s.price < 0 && "neg", i === now && "now"].filter(Boolean).join(" ");
      const label = `${londonTime(s.from)}, ${p(s.price)} per kWh${picked.includes(i) ? ", picked" : ""}`;
      const inner = [
        h("span", { class: "top" }, h("span", { class: "up", style: `height:${up}px` })),
        h("span", { class: "zero" }),
        h("span", { class: "bot" }, h("span", { class: "down", style: `height:${down}px` })),
      ];
      const bar = onPick
        ? h("button", { class: cls, type: "button", "aria-pressed": picked.includes(i) ? "true" : "false", "aria-label": label, onclick: () => onPick(i) }, inner)
        : h("span", { class: cls, role: "img", "aria-label": label }, inner);
      return h("div", { class: "ag-col" }, bar, h("span", { class: "ag-tick" }, i % tick === 0 || (i === slots.length - 1 && i % tick >= 3) ? londonTime(s.from) : ""));
    });
    return h("div", { class: "ag-chart", style: `--above:${tall}px;--below:${below}px` }, cols);
  }

  // --- the tutorial ------------------------------------------------------------
  // In plain words, with tonight's own numbers where they help.
  function tutorial(steps, done, { kicker = "How it works" } = {}) {
    let i = 0;
    const draw = () => {
      const step = steps[i];
      heading(kicker, step.title);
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

  const para = (...kids) => h("p", { class: "ag-text" }, ...kids);
  const b = (text) => h("b", {}, text);

  function nightTutorial(n) {
    const prices = n.slots.map((s) => s.price);
    const now = plugInBill(prices).pence;
    const best = nightBill(prices, bestPicks(prices)).pence;
    const dear = Math.max(...prices);
    const cheap = Math.min(...prices);
    const hours = (n.slots.length / 2).toFixed(1).replace(".0", "");
    return [
      {
        title: "Electricity has a price that changes",
        body: () => [
          para("On a tariff like Octopus Agile, the price of electricity changes every half-hour. It's set the day before, from the wholesale market: dearest in the early evening, when the whole country is cooking and the sun has set, and cheapest overnight."),
          para("When there's more wind and solar power than the country needs, it can even drop below zero: you're paid to use electricity."),
          para(n.live ? "Tonight's prices run from " : `On ${n.when}, prices ran from `, b(p(dear)), " down to ", b(p(cheap)), " for each unit of electricity."),
        ],
        visual: () => h("div", { class: "ag-visual" }, bars(n.slots, { tall: 90 }), h("p", { class: "ag-note" }, "Each bar is one half-hour, from 18:00 to 07:30. Bars below the line are prices below zero.")),
      },
      {
        title: "An electric car is a big battery on wheels",
        body: () => [
          para("Tonight the car needs ", b(`${NEED} kWh`), ` by 07:30. A kWh (kilowatt-hour) is the unit you pay for: ${NEED} kWh is about four days of a typical home's electricity (Ofgem's typical home uses 2,700 kWh a year).`),
          para(`It's plugged in from 18:00 and its charger adds ${PER_SLOT} kWh every half-hour. So it only needs to charge for about four and a half of the ${hours} hours it's parked: you choose which.`),
        ],
      },
      {
        title: "When you charge matters more than how much",
        body: () => [
          para(`The same ${NEED} kWh ${n.live ? "tonight" : `on ${n.when}`}:`),
          h("ul", { class: "ag-compare" },
            h("li", {}, h("span", {}, "Charging the moment you plug in"), h("b", {}, pounds(now))),
            h("li", {}, h("span", {}, "Charging in the cheapest half-hours"), h("b", { class: best < 0 ? "paid" : "" }, pounds(best)))),
          para("Your job: pick the half-hours, and see if you can match the best possible bill."),
        ],
      },
      {
        title: "What this does in real life",
        body: () => [
          para("Smart chargers and apps already do this: you say when you need the car, and software picks the cheap half-hours for you."),
          para(`That's what my Agile Flex Optimiser does, over a whole year of real prices and with a home battery as well. It cut the household's bill by 40 % (£3,591 to £2,142) and moved 3,055 kWh out of the 16:00 to 19:00 peak, when the grid is at its busiest. The household's emissions fell by 22 %.`),
        ],
      },
    ];
  }

  // --- level 1 ---------------------------------------------------------------
  async function level1() {
    heading("The solar hut · minigame", "Beat the optimiser");
    show(h("p", { class: "ag-text" }, "Fetching tonight's prices…"));
    const n = await loadNight();
    if (!saved().tutorial) {
      save({ tutorial: true });
      return tutorial(nightTutorial(n), level1);
    }
    plan1(n);
  }

  function plan1(n) {
    heading("Beat the optimiser · level 1", "Pick the half-hours");
    const prices = n.slots.map((s) => s.price);
    const full = picks.length >= SLOTS_NEEDED;
    const bill = nightBill(prices, picks);
    const kwh = Math.min(NEED, picks.length * PER_SLOT);
    const pick = (i) => {
      if (picks.includes(i)) picks = picks.filter((x) => x !== i);
      else if (picks.length < SLOTS_NEEDED) picks = [...picks, i];
      else return; // nine is enough: unpick one first
      play("pop");
      keep = true;
      plan1(n);
      refocus(`.ag-col:nth-child(${i + 1}) button`);
    };
    show(
      para(`The car needs ${NEED} kWh by 07:30, and charges ${PER_SLOT} kWh in each half-hour you pick. Pick ${SLOTS_NEEDED}: the last 2 kWh goes in the dearest one you picked.`),
      h("p", { class: "ag-source" }, `Agile Octopus, London · ${n.label}`),
      h("div", { class: "ag-scroll" }, bars(n.slots, { picked: picks, onPick: pick })),
      h("p", { class: "ag-swipe" }, "Swipe sideways for the rest of the night →"),
      h("div", { class: "ag-progress" },
        h("div", { class: "ag-meter" },
          h("div", { class: "ag-meter-row" }, h("b", {}, `${kwh.toFixed(1)} of ${NEED} kWh`), h("span", { class: "ag-bill" }, `Bill so far: ${pounds(bill.pence)}`)),
          h("div", { class: "ag-meter-bar", role: "progressbar", "aria-valuemin": 0, "aria-valuemax": NEED, "aria-valuenow": kwh }, h("span", { style: `width:${(kwh / NEED) * 100}%` })))),
      actions(
        button("How it works", () => tutorial(nightTutorial(n), () => plan1(n))),
        picks.length ? button("Clear", () => ((picks = []), plan1(n))) : null,
        h("span", { class: "ag-grow" }),
        full ? null : h("span", { class: "ag-hint" }, `Pick ${SLOTS_NEEDED - picks.length} more`),
        button("Plug in", () => charge1(n), true, { disabled: !full })
      )
    );
  }

  // the night plays out: a marker runs along the bars and the bill adds up
  function charge1(n) {
    const prices = n.slots.map((s) => s.price);
    const { kwh } = nightBill(prices, picks);
    if (calm()) return result1(n);
    heading("Beat the optimiser · level 1", "Charging…");
    const t0 = performance.now();
    const ms = 2400;
    const frame = () => {
      const k = Math.min(n.slots.length - 1, Math.floor(((performance.now() - t0) / ms) * n.slots.length));
      const so = prices.slice(0, k + 1).reduce((a, pr, i) => a + pr * kwh[i], 0);
      body.replaceChildren(
        para(`${londonTime(n.slots[k].from)} · ${kwh.slice(0, k + 1).reduce((a, x) => a + x, 0).toFixed(1)} kWh in the car`),
        h("div", { class: "ag-scroll" }, bars(n.slots, { picked: picks, now: k })),
        h("p", { class: "ag-bill big", "aria-live": "off" }, pounds(so))
      );
      if (performance.now() - t0 < ms) timer = requestAnimationFrame(frame);
      else result1(n);
    };
    timer = requestAnimationFrame(frame);
  }

  // bills around a zero line: paying to the right, being paid to the left
  function billRows(rows) {
    const scale = Math.max(...rows.map((r) => Math.abs(r.pence)), 1);
    return h("div", { class: "ag-bills" },
      rows.map((r) => h("div", { class: `ag-billrow${r.you ? " you" : ""}` },
        h("div", { class: "ag-billname" }, h("span", {}, r.name), h("small", {}, r.note)),
        h("div", { class: "ag-billbar" }, h("span", { class: r.pence < 0 ? "paid" : "pay", style: `width:${(Math.abs(r.pence) / scale) * 50}%` })),
        h("b", { class: r.pence < 0 ? "paid" : "" }, pounds(r.pence)))),
      h("div", { class: "ag-billaxis" }, h("span", {}, "you're paid"), h("span", {}, "you pay")));
  }

  function result1(n) {
    const prices = n.slots.map((s) => s.price);
    const you = nightBill(prices, picks).pence;
    const bestSet = bestPicks(prices);
    const best = nightBill(prices, bestSet).pence;
    const now = plugInBill(prices).pence;
    const won = samePenny(you, best);
    if (won && !saved().level2) save({ level2: true });
    if (won) play("fanfare");
    heading("Beat the optimiser · level 1", won ? "You matched the optimiser" : `${Math.round(you - best)}p more than the best`);
    const times = bestSet.map((i) => londonTime(n.slots[i].from)).join(", ");
    show(
      billRows([
        { name: "Plug in at 18:00", note: "charge straight away", pence: now },
        { name: "You", note: won ? "the best there is tonight" : "your half-hours", pence: you, you: true },
        { name: "Best possible", note: "the optimiser's answer", pence: best },
      ]),
      h("div", { class: "ag-scroll" }, bars(n.slots, { picked: picks, best: bestSet, tall: 70 })),
      h("p", { class: "ag-note" }, h("span", { class: "key on" }), " your half-hours ", h("span", { class: "key best" }, ""), " the cheapest nine: ", times),
      won
        ? h("div", { class: "ag-unlock" },
            h("img", { src: `${BASE}assets/ui/battery_cell.png`, width: 40, height: 40, alt: "" }),
            h("div", {}, h("p", { class: "ag-unlock-title" }, "Level 2 unlocked: add a home battery"),
              h("p", {}, "A 10 kWh battery stores cheap power and runs the house through the evening peak. Same rules as the full optimiser.")),
            button("Play level 2", level2, true, { "data-focus": true }))
        : para("Tip: the cheapest half-hours aren't always the ones in the middle of the night. Look for the lowest bars, wherever they are."),
      actions(
        button("Try again", () => ((picks = []), plan1(n)), !won, won ? {} : { "data-focus": true }),
        !won && saved().level2 ? button("Level 2", level2) : null,
        h("span", { class: "ag-grow" }),
        h("a", { class: "btn", href: "https://github.com/omlettehead22/Agile-Flex-Optimiser", target: "_blank", rel: "noopener" }, "See the Agile Flex Optimiser")
      )
    );
  }

  // --- level 2 ---------------------------------------------------------------
  let car2 = [];
  let bat2 = [];

  async function level2() {
    const d = await loadDay();
    if (!bat2.length) bat2 = d.slots.map(() => "");
    if (!saved().tutorial2) {
      save({ tutorial2: true });
      return tutorial(
        [{
          title: "Now with a home battery",
          body: () => [
            para("A home battery is a big power bank for the house. It can fill up when electricity is cheap and run the house, and the car, when it's dear."),
            para("Each half-hour it can take in or give out 2.5 kWh, and about a tenth is lost on the way in and out. It has to end the day as full as it started, so you can't win by just emptying it."),
            para(`This level is one real day, ${d.label}, that my optimiser planned. Your plan goes against its real answer.`),
          ],
        }],
        () => plan2(d),
        { kicker: "Level 2" }
      );
    }
    plan2(d);
  }

  function plan2(d) {
    heading("Beat the optimiser · level 2", "Plan a whole day");
    const slots = d.slots;
    const r = dayBill(slots, car2, bat2);
    const carDone = r.short <= 1e-9;
    const max = Math.max(...slots.map((s) => Math.abs(s.price)));
    const above = Math.round((Math.max(0, ...slots.map((s) => s.price)) / max) * 90);
    const below = Math.round((Math.max(0, ...slots.map((s) => -s.price)) / max) * 90);
    const pickCar = (i) => {
      if (car2.includes(i)) car2 = car2.filter((x) => x !== i);
      else if (car2.length < SLOTS_NEEDED) car2 = [...car2, i];
      else return;
      play("pop");
      keep = true;
      plan2(d);
      refocus(`[data-car="${i}"]`);
    };
    const cycle = (i) => {
      bat2 = bat2.map((m, k) => (k === i ? { "": "charge", charge: "power", power: "" }[m] : m));
      play("pop");
      keep = true;
      plan2(d);
      refocus(`[data-bat="${i}"]`);
    };
    const cols = slots.map((s, i) => {
      const t = londonTime(s.from);
      const up = Math.round((Math.max(0, s.price) / max) * 90);
      const down = Math.round((Math.max(0, -s.price) / max) * 90);
      const mode = bat2[i];
      return h("div", { class: "ag-col2" },
        h("span", { class: `ag-bar${s.price < 0 ? " neg" : ""}`, role: "img", "aria-label": `${t}, ${p(s.price)} per kWh` },
          h("span", { class: "top" }, h("span", { class: "up", style: `height:${up}px` })),
          h("span", { class: "zero" }),
          h("span", { class: "bot" }, h("span", { class: "down", style: `height:${down}px` }))),
        s.plugged
          ? h("button", { class: `ag-cell car${car2.includes(i) ? " on" : ""}`, type: "button", "data-car": i, "aria-pressed": car2.includes(i) ? "true" : "false", "aria-label": `${t}: charge the car`, onclick: () => pickCar(i) })
          : h("span", { class: "ag-cell away", title: "The car is out" }),
        h("button", { class: `ag-cell bat ${mode}`, type: "button", "data-bat": i, "aria-label": `${t}: battery ${mode === "charge" ? "charging" : mode === "power" ? "powering the house" : "idle"}`, onclick: () => cycle(i) }, mode === "charge" ? "▲" : mode === "power" ? "▼" : ""),
        h("span", { class: "ag-soc" }, h("span", { style: `height:${(r.socs[i] / 10) * 100}%` })),
        h("span", { class: "ag-tick" }, i % 8 === 0 ? t : ""));
    });
    const ok = carDone && r.endsFull;
    show(
      para("The car still needs 30 kWh by 07:30 (it's out from 07:30 to 18:00). Tap the battery row to cycle each half-hour: ▲ charge, ▼ power the house and car, or idle. The battery starts full and must end full."),
      h("p", { class: "ag-source" }, `Agile Octopus, London · ${d.label} · the optimiser's typical household · battery 90 % round trip`),
      h("div", { class: "ag-scroll" },
        h("div", { class: "ag-grid2", style: `--above:${above}px;--below:${below}px` },
          h("div", { class: "ag-rowlabels" }, h("span", { class: "price" }, "Price"), h("span", {}, "Car"), h("span", {}, "Battery"), h("span", { class: "soc" }, "Battery level")),
          h("div", { class: "ag-cols2" }, cols))),
      h("p", { class: "ag-swipe" }, "Swipe sideways for the rest of the day →"),
      h("div", { class: "ag-status" },
        h("span", { class: carDone ? "good" : "" }, `Car: ${Math.min(NEED, car2.filter((i) => slots[i].plugged).length * PER_SLOT).toFixed(1)} of ${NEED} kWh${carDone ? " ✓" : ""}`),
        h("span", { class: r.endsFull ? "good" : "warn" }, r.endsFull ? "Battery ends full ✓" : `Battery ends at ${r.socs.at(-1).toFixed(1)} of 10 kWh`),
        h("span", { class: "ag-grow" }),
        h("span", { class: "ag-bill" }, `Your bill: ${pounds(r.pence)}`)),
      actions(
        button("Back to level 1", () => level1()),
        button("Clear", () => ((car2 = []), (bat2 = slots.map(() => "")), plan2(d))),
        h("span", { class: "ag-grow" }),
        button("Run the day", () => result2(d), true, { disabled: !ok })
      )
    );
  }

  function socLine(socs, cls) {
    const pts = socs.map((s, i) => `${i * 10 + 20},${(64 - (s / 10) * 58).toFixed(1)}`).join(" ");
    return `<polyline class="${cls}" points="${pts}" />`;
  }

  function result2(d) {
    const slots = d.slots;
    const r = dayBill(slots, car2, bat2);
    const opt = planBill(slots);
    const base = dayPlugInBill(slots);
    const off = Math.max(0, Math.round(r.pence - opt));
    const best = saved().best2;
    if (best == null || off < best) save({ best2: off });
    if (off === 0) play("fanfare");
    heading("Beat the optimiser · level 2", off === 0 ? "You matched the optimiser" : `${off}p off the optimiser`);
    const ticks = slots.map((s, i) => (i % 8 === 0 ? `<text x="${i * 10 + 20}" y="80">${londonTime(s.from)}</text>` : "")).join("");
    show(
      billRows([
        { name: "Plug in at 18:00, no battery", note: "the starting point", pence: base },
        { name: "You", note: "your plan", pence: r.pence, you: true },
        { name: "The optimiser", note: "its real plan for this day", pence: opt },
      ]),
      h("h3", { class: "ag-h3" }, "Battery level through the day"),
      h("div", {}, h("div", {
        class: "ag-socchart",
        html: `<svg viewBox="0 0 510 86" role="img" aria-label="Battery level through the day, yours and the optimiser's"><rect x="15" y="4" width="480" height="62"/>${socLine(slots.map((s) => s.soc), "opt")}${socLine(r.socs, "you")}${ticks}</svg>`,
      })),
      h("p", { class: "ag-note" }, h("span", { class: "key opt" }), " the optimiser  ", h("span", { class: "key you" }), " you"),
      para("What it did: it ran the car, not just the house, from the battery through the 18:00 peak, then refilled the battery three times while prices were below zero, overnight and again at midday. It can also split power more finely than the half-hours here allow."),
      best != null && off > best ? h("p", { class: "ag-note" }, `Your best so far: ${best}p off.`) : null,
      actions(
        button("Try again", () => plan2(d), false, { "data-focus": true }),
        h("span", { class: "ag-grow" }),
        h("a", { class: "btn primary", href: "https://github.com/omlettehead22/Agile-Flex-Optimiser", target: "_blank", rel: "noopener" }, "See the Agile Flex Optimiser")
      )
    );
  }

  // --- the window ------------------------------------------------------------
  $("ag-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());
  dialog.addEventListener("close", () => {
    cancelAnimationFrame(timer);
    onClose();
  });

  return function open() {
    if (dialog.open) return;
    dialog.showModal();
    onOpen();
    level1();
  };
}
