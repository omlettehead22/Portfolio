import { ui, isFrozen, store, startOver } from "./state.js";
import { savePostcard } from "./ui/postcard.js";
import { STORAGE, WORLD } from "./config.js";
import { setSound, soundOn, play } from "./audio.js";
import { setupModal } from "./ui/modal.js";
import { setupBook } from "./ui/book.js";
import { setupTouch } from "./ui/touch.js";
import { fitGame } from "./scale.js";
import { setupHud } from "./ui/hud.js";

const $ = (id) => document.getElementById(id);

const stage = $("stage");
const viewport = $("viewport");
const intro = $("intro");
const startBtn = $("start");
const pauseBtn = $("pause-toggle");
const soundBtn = $("sound-toggle");
const introSound = $("intro-sound");
const pausedVeil = $("paused");
const minimap = $("minimap");
const aboutBtn = $("about-open");
aboutBtn.addEventListener("click", () => about && openModal(about));
const mmCount = $("mm-count");

let game = null;
let projects = [];
let about = null;
const visited = new Set(store.get(STORAGE.visited, []));

const focusGame = () => game?.canvas?.focus({ preventScroll: true });

// --- sound (off by default) --------------------------------------------------
function applySound(on) {
  setSound(on);
  soundBtn.textContent = `Sound: ${on ? "on" : "off"}`;
  soundBtn.setAttribute("aria-pressed", String(on));
  introSound.checked = on;
}
soundBtn.addEventListener("click", () => {
  applySound(!soundOn());
  if (!ui.intro) focusGame();
});
introSound.addEventListener("change", () => applySound(introSound.checked));

// --- pause -------------------------------------------------------------------
function setPaused(paused) {
  if (ui.intro || ui.modal) return;
  ui.paused = paused;
  pausedVeil.hidden = !paused;
  pauseBtn.textContent = paused ? "Resume" : "Pause";
  pauseBtn.setAttribute("aria-pressed", String(paused));
  touch.release();
  if (paused) $("resume").focus();
  else focusGame();
}
pauseBtn.addEventListener("click", () => setPaused(!ui.paused));
$("resume").addEventListener("click", () => setPaused(false));
// --- controls help: the intro's lists, in a window (? key, or the pause menu) ---
const help = $("help");
$("help-lists").append(...[...document.querySelectorAll("#intro dl.controls")].map((dl) => dl.cloneNode(true)));
function openHelp() {
  if (help.open || ui.intro) return;
  if (ui.paused) setPaused(false);
  ui.modal = true;
  touch.release();
  help.showModal();
}
$("help-close").addEventListener("click", () => help.close());
help.addEventListener("click", (e) => e.target === help && help.close());
help.addEventListener("close", () => {
  ui.modal = false;
  focusGame();
});
$("help-open-pause").addEventListener("click", openHelp);

// Postcard mode: the view as it is, framed and saved. From the pause menu the
// menu closes first, so the picture is of the street and not the menu's veil
// (the menu is HTML and never in the picture anyway).
function postcard() {
  if (!game) return;
  savePostcard(game, {
    onShot: () => game.events.emit("postcard"),
    onSaved: () => showBanner("Postcard saved to your downloads", 2200),
  });
}
$("postcard-btn").addEventListener("click", () => {
  setPaused(false);
  requestAnimationFrame(() => requestAnimationFrame(postcard));
});

// Start over: asks once more on the button itself, then clears progress and reloads.
const startOverBtn = $("start-over");
startOverBtn.addEventListener("click", () => {
  if (startOverBtn.dataset.sure) return startOver();
  startOverBtn.dataset.sure = "1";
  startOverBtn.textContent = "Clear progress and restart?";
  setTimeout(() => {
    delete startOverBtn.dataset.sure;
    startOverBtn.textContent = "Start over";
  }, 4000);
});

$("time-btn").addEventListener("click", () => {
  setPaused(false);
  game?.events.emit("change-time");
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && game && !isFrozen()) setPaused(true);
});

// --- project window ----------------------------------------------------------
const modalCallbacks = {
  onOpen(project) {
    ui.modal = true;
    touch.release();
    play("open");
    if (!project.draft && project.kind !== "about" && !visited.has(project.id)) {
      visited.add(project.id);
      store.set(STORAGE.visited, [...visited]);
      drawVisited();
      game?.events.emit("visited", project.id);
      const ready = projects.filter((p) => !p.draft);
      if (ready.length && ready.every((p) => visited.has(p.id)) && !store.get(STORAGE.celebrated, false)) {
        store.set(STORAGE.celebrated, true);
        game?.events.emit("all-visited");
      }
    }
  },
  onClose() {
    ui.modal = false;
    play("close");
    focusGame();
  },
};
const openModal = setupModal(modalCallbacks);

// The publications library opens a book rather than the project window.
// The owner's name is filled in once projects.json has loaded.
const site = { owner: "" };
const openBook = setupBook({
  onOpen: (entry) => modalCallbacks.onOpen(entry),
  onClose: () => modalCallbacks.onClose(),
  get owner() {
    return site.owner;
  },
});
const openEntry = (entry) => (entry.kind === "publications" ? openBook(entry) : openModal(entry));

// --- touch buttons -----------------------------------------------------------
const touch = setupTouch({ onAction: () => game?.events.emit("action") });

// --- keyboard shortcuts that belong to the page rather than the game ----------
window.addEventListener("keydown", (e) => {
  if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.key === "c" || e.key === "C") && !ui.modal && !ui.intro && !e.repeat && !e.ctrlKey && !e.metaKey) postcard();
  else if (e.key === "?" && !ui.modal) openHelp();
  else if (e.key === "p" || e.key === "P") setPaused(!ui.paused);
  else if (e.key === "Escape" && ui.paused) setPaused(false);
});

// --- minimap -----------------------------------------------------------------
function buildMinimap() {
  const track = minimap.querySelector(".mm-track");
  if (about) {
    const home = document.createElement("span");
    home.className = "mm-home";
    home.style.left = `${(about.x / WORLD.width) * 100}%`;
    track.append(home);
  }
  for (const p of projects) {
    const dot = document.createElement("span");
    dot.className = p.draft ? "mm-building draft" : "mm-building";
    dot.dataset.id = p.id;
    dot.style.left = `${(p.x / WORLD.width) * 100}%`;
    track.append(dot);
  }
  minimap.hidden = false;
  drawVisited();
}

function drawVisited() {
  for (const dot of minimap.querySelectorAll(".mm-building")) {
    dot.classList.toggle("visited", visited.has(dot.dataset.id));
  }
  const ready = projects.filter((p) => !p.draft);
  const seen = ready.filter((p) => visited.has(p.id)).length;
  mmCount.textContent = ready.length ? `${seen}/${ready.length} visited` : "";
}

// --- the all-visited banner -----------------------------------------------------
function showBanner(text, ms = 5500) {
  const banner = $("banner");
  banner.textContent = text;
  // replay the drop-in for a new message
  banner.hidden = true;
  void banner.offsetWidth;
  banner.hidden = false;
  clearTimeout(showBanner.timer);
  showBanner.timer = setTimeout(() => (banner.hidden = true), ms);
}

// --- intro -------------------------------------------------------------------
startBtn.addEventListener("click", () => {
  // a first visit: the scientist steps out of the welcome hall's door
  game?.events.emit("start", { fresh: store.get(STORAGE.position, null) === null });
  ui.intro = false;
  intro.hidden = true;
  pauseBtn.disabled = false;
  focusGame();
});

function showLoadError(message) {
  $("load-text").textContent = message;
  $("load-bar").hidden = true;
  $("loading").classList.add("error");
}

// --- start the game ----------------------------------------------------------
async function boot() {
  let createGame;
  try {
    ({ createGame } = await import("./game.js"));
  } catch {
    showLoadError("The game could not be loaded. The project list still works.");
    return;
  }

  game = createGame("game");
  if (import.meta.env.DEV) window.__game = game; // handy in the browser console while developing
  game.canvas.tabIndex = 0;
  game.canvas.setAttribute(
    "aria-label",
    "Game: a night-time street with one building for each project. The same content is on the View as list page."
  );
  fitGame(game, stage, viewport);

  game.events.on("load-progress", (p) => ($("load-bar").value = p));
  game.events.on("load-failed", (keys) =>
    showLoadError(`Could not load: ${keys.join(", ")}. The project list still works.`)
  );

  game.events.on("world-ready", (data) => {
    projects = data.projects;
    site.owner = data.site?.owner ?? "";
    about = data.about ? { ...data.about, kind: "about" } : null;
    aboutBtn.disabled = !about;
    buildMinimap();
    $("loading").hidden = true;
    startBtn.disabled = false;
    startBtn.textContent = store.get(STORAGE.position, null) === null ? "Start" : "Continue";
    startBtn.focus({ preventScroll: true });
  });

  game.events.on("open-project", openEntry);
  game.events.on("celebrate", () => {
    const count = projects.filter((p) => !p.draft).length;
    showBanner(`All ${count} projects visited. Thanks for walking the street!`);
  });
  game.events.on("banner", showBanner);
  game.events.on("kit-state", ({ found, total, complete }) => {
    $("time-btn").hidden = !complete;
    $("help-time").hidden = !complete;
    $("help-kit").hidden = complete;
    $("kit-count").textContent = found ? `Lab kit: ${found}/${total} found` : "";
  });
  game.events.on("kit", (got) =>
    showBanner(
      got.complete
        ? document.body.classList.contains("touch")
          ? "Lab kit complete! Change the time of day from the pause menu."
          : "Lab kit complete! Press T to change the time of day."
        : `Found ${got.name} from the lab kit (${got.found}/${got.total})`,
      got.complete ? 6000 : 2600
    )
  );

  // prompt, speech, hint, minimap marker and the phone card
  setupHud(game, { onOpen: () => game.events.emit("action") });
}

boot();
