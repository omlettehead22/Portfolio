// The project window is ordinary HTML, not drawn by the game, so its text is
// selectable, its links are real links and screen readers can read it.
// A native <dialog> opened with showModal() keeps keyboard focus inside it and
// closes on Esc without extra code.

import { keepUnits } from "../units.js";
import { BASE } from "../base.js";

const $ = (id) => document.getElementById(id);

const LABELS = { offers: "Practical skills", results: "Key results", tools: "Tools used", links: "Links" };

// The picture at the top of the window: a category tile for a project (by its
// building, or a piece of street equipment at 1x, eq_*), a piece of equipment
// for the other buildings, a hard hat for a building still waiting for its
// project. From public/assets/ui.
const ART = {
  battery_lab: "tile_battery",
  wind_solar_hub: "eq_ev_charger", // Agile Flex: when to charge the car
  data_centre: "tile_chip",
  pcm_lab: "tile_flask",
  hydrogen_plant: "tile_flame",
  cold_station: "tile_snow",
  ev_hub: "tile_snow", // Cabin Comfort: heating and cooling a car
  workshop: "toolbox", // what I can offer
  sim_centre: "tile_chip",
  library: "tile_star",
  home_base: "bulb",
  cafe: "certificate",
  post_office: "globe",
};
const artFor = (entry) => (entry.draft ? "hard_hat" : ART[entry.sprite]);

// A link whose address is still a TODO placeholder is left out rather than
// shown broken: it appears once the address is filled in.
export const isReal = (link) => Boolean(link.url) && !/^\s*TODO/i.test(link.url);

// Other TODO placeholders (a summary, a highlight, a skill) are shown on the
// dev server as reminders, and left out of the built site.
const isTodo = (s) => /^\s*TODO/i.test(String(s ?? ""));
const shown = (s) => Boolean(s) && (import.meta.env.DEV || !isTodo(s));

// Shown for a building that does not have its project yet.
const DRAFT = {
  title: "Coming soon",
  summary: "This building is waiting for its project. Check back later.",
  offers: [],
  results: [],
  tools: [],
  links: [],
};

// Text as it should be set: numbers keep their units beside them, and the 2 of CO₂ is a real subscript.
function rich(text) {
  return keepUnits(text)
    .split(/(₂)/)
    .map((part) => (part === "₂" ? Object.assign(document.createElement("sub"), { textContent: "2" }) : part));
}

function fillList(ul, items, render) {
  // hide the list and its heading when there is nothing to show
  ul.hidden = ul.previousElementSibling.hidden = items.length === 0;
  ul.replaceChildren(
    ...items.map((item) => {
      const li = document.createElement("li");
      li.append(...[render(item)].flat());
      return li;
    })
  );
}

export function setupModal({ onOpen, onClose, onGame }) {
  const dialog = $("project-modal");

  $("pm-close").addEventListener("click", () => dialog.close());
  // A click on the dimmed area around the card lands on the dialog element itself.
  // Only count it if the press started there too: the tap that opened the window
  // ends after the window has appeared, and must not close it again.
  let pressedBackdrop = false;
  dialog.addEventListener("pointerdown", (e) => {
    pressedBackdrop = e.target === dialog;
  });
  dialog.addEventListener("click", (e) => {
    if (e.target === dialog && pressedBackdrop) dialog.close();
    pressedBackdrop = false;
  });
  dialog.addEventListener("close", onClose);

  return function open(entry) {
    if (dialog.open) return;
    pressedBackdrop = false;
    const project = entry.draft ? { ...DRAFT, id: entry.id } : entry;
    $("pm-title").textContent = project.title;
    const art = $("pm-art");
    const name = artFor(entry);
    art.hidden = !name;
    if (name) {
      art.src = `${BASE}assets/ui/${name}.png`;
      art.className = `pm-art ${/^(tile|eq)_/.test(name) ? "tile" : "item"}`;
    }
    // with every field still a TODO (left out of the built site), say so rather than show an empty window
    const empty =
      !shown(project.summary) &&
      !(project.offers ?? []).some((o) => shown(o.title)) &&
      !(project.results ?? []).some(shown) &&
      !(project.tools ?? []).some(shown) &&
      !(project.links ?? []).some(isReal);
    const summary = shown(project.summary) ? project.summary : empty ? "More here soon." : "";
    $("pm-summary").replaceChildren(...rich(summary));
    $("pm-summary").hidden = !summary;
    $("pm-role").textContent = [project.role, shown(project.workRights) && `${project.workRights}.`].filter(Boolean).join(" ");
    $("pm-role").hidden = !shown(project.role);
    for (const key of Object.keys(LABELS)) $(`pm-h-${key}`).textContent = project.labels?.[key] ?? LABELS[key];
    // a practical skill: what it is, what it means for a team, and the work that shows it
    fillList($("pm-offers"), (project.offers ?? []).filter((o) => shown(o.title)), (offer) => {
      const box = document.createDocumentFragment();
      const title = document.createElement("strong");
      title.textContent = offer.title;
      box.append(title);
      if (shown(offer.detail)) {
        const detail = document.createElement("span");
        detail.className = "detail";
        detail.append(...rich(offer.detail));
        box.append(detail);
      }
      if (shown(offer.proof)) {
        const proof = document.createElement("span");
        proof.className = "proof";
        proof.append(...rich(`Shown in: ${offer.proof}`));
        box.append(proof);
      }
      return box;
    });
    fillList($("pm-results"), (project.results ?? []).filter(shown), (text) => rich(text));
    fillList($("pm-tools"), (project.tools ?? []).filter(shown), (text) => text);
    fillList($("pm-links"), (project.links ?? []).filter(isReal), (link) => {
      const a = document.createElement("a");
      // the site's own files (cv/…, cabin/…) are beside the landing page, not under play/
      a.href = new URL(link.url, new URL(BASE, location.href)).href;
      const icon = new Image(20, 20);
      icon.src = `${BASE}assets/ui/link.png`;
      icon.alt = "";
      a.append(icon, link.label);
      if (!link.url.startsWith("mailto:")) {
        a.target = "_blank";
        a.rel = "noopener";
      }
      return a;
    });
    // a project with a minigame: a button to play it (src/ui/agilegame.js)
    const game = !entry.draft && entry.game;
    $("pm-play-row").hidden = !game;
    if (game) {
      $("pm-play").textContent = game.label;
      $("pm-play").onclick = () => onGame?.(game.id);
    }
    // a building still waiting for its project has no link worth sharing
    $("pm-copy").parentElement.hidden = Boolean(entry.draft);
    dialog.showModal();
    dialog.querySelector(".card").scrollTop = 0;
    onOpen(entry);
  };
}
