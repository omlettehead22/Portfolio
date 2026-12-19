import { ui, isFrozen, store, startOver } from "./state.js";
import { savePostcard } from "./ui/postcard.js";
import { STORAGE, WORLD, isProject } from "./config.js";
import { setSound, soundOn, play } from "./audio.js";
import { setupModal } from "./ui/modal.js";
import { setupBook } from "./ui/book.js";
import { setupTouch } from "./ui/touch.js";
import { fitGame } from "./scale.js";
import { setupHud } from "./ui/hud.js";
import { setupAgileGame } from "./ui/agilegame.js";
import { setupPackGame } from "./ui/packgame.js";
import { setupMeltGame } from "./ui/meltgame.js";
import { BASE } from "./base.js";

const $ = (id) => document.getElementById(id);

// The page's head watches for files that fail to arrive (index.html): tell it the code is running.
window.__booted = true;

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

// the interface art (public/assets/ui, cut by tools/process_assets.py "ui")
const UI_ART = `${BASE}assets/ui/`;
// set a button's label and swap its icon, keeping both
function label(id, text, icon) {
  $(`${id}-lbl`).textContent = text;
  if (icon) $(`${id}-ico`).src = UI_ART + icon;
}

// --- sound (off by default) --------------------------------------------------
function applySound(on) {
  setSound(on);
  label("sound", `Sound: ${on ? "on" : "off"}`, on ? "sound_on.png" : "sound_off.png");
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
  label("pause", paused ? "Resume" : "Pause", paused ? "play.png" : "pause.png");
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

// --- Go to: straight to a building (the button by the minimap, or G) ------------
// The welcome hall and every building with something in it, in street order.
const gotoDialog = $("goto");
let gotoChoice = null;
function buildGoto() {
  const places = [...(about ? [{ ...about, id: "about", title: about.title || "About me" }] : []), ...projects.filter((p) => !p.draft)].sort(
    (a, b) => a.x - b.x
  );
  $("goto-list").replaceChildren(
    ...places.map((p) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn";
      btn.textContent = p.id === "about" ? "About me" : p.title;
      btn.addEventListener("click", () => {
        gotoChoice = p.id;
        gotoDialog.close();
      });
      li.append(btn);
      return li;
    })
  );
}
function openGoto() {
  if (gotoDialog.open || ui.intro || ui.modal || !game) return;
  if (ui.paused) setPaused(false);
  ui.modal = true;
  touch.release();
  gotoChoice = null;
  gotoDialog.showModal();
  $("goto-list").querySelector("button")?.focus(); // the first building, not the close button
}
$("goto-open").addEventListener("click", openGoto);
$("goto-close").addEventListener("click", () => gotoDialog.close());
gotoDialog.addEventListener("click", (e) => e.target === gotoDialog && gotoDialog.close());
// the jump happens once the menu has closed, so the window it opens isn't counted as the menu's
gotoDialog.addEventListener("close", () => {
  ui.modal = false;
  if (gotoChoice) game.events.emit("go-to", gotoChoice);
  else focusGame();
});

// Postcard mode: the view as it is, framed and saved. From the pause menu the
// menu closes first, so the picture is of the street and not the menu's veil
// (the menu is HTML and never in the picture anyway).
function postcard() {
  if (!game) return;
  savePostcard(game, {
    onShot: () => game.events.emit("postcard"),
    onSaved: () => showBanner("Postcard saved to your downloads", 2200, "download.png"),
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
    setAddress(`#${linkId(project)}`);
    touch.release();
    play("open");
    if (isProject(project) && !visited.has(project.id)) {
      visited.add(project.id);
      store.set(STORAGE.visited, [...visited]);
      drawVisited();
      game?.events.emit("visited", project.id);
      const ready = projects.filter(isProject);
      if (ready.length && ready.every((p) => visited.has(p.id)) && !store.get(STORAGE.celebrated, false)) {
        store.set(STORAGE.celebrated, true);
        game?.events.emit("all-visited");
      }
    }
  },
  onClose() {
    ui.modal = false;
    setAddress("");
    play("close");
    focusGame();
  },
};
const openModal = setupModal({ ...modalCallbacks, onGame: (id) => playGame(id) });

// --- minigames -------------------------------------------------------------------
// Each from its building's window or a link to its own #id: Beat the optimiser
// (src/ui/agilegame.js) at Agile Flex, Keep the pack cool (src/ui/packgame.js) at PackTherm,
// Melt timing (src/ui/meltgame.js) from the microbeads paper in the library.
const gameCallbacks = (id) => ({
  onOpen() {
    ui.modal = true;
    touch.release();
    setAddress(`#${id}`);
    play("open");
  },
  onClose() {
    ui.modal = false;
    setAddress("");
    play("close");
    focusGame();
  },
});
const GAME_INFO = {
  "beat-the-optimiser": { building: "agile-flex", open: setupAgileGame(gameCallbacks("beat-the-optimiser")) },
  "keep-the-pack-cool": { building: "packtherm", open: setupPackGame(gameCallbacks("keep-the-pack-cool")) },
  "melt-timing": { building: "publications", open: setupMeltGame(gameCallbacks("melt-timing")) },
};
const GAMES = Object.keys(GAME_INFO);
// From the project window or the library book: once it has closed, so its close doesn't count as the game's.
function playGame(id) {
  if (!GAMES.includes(id)) return;
  const pm = [$("project-modal"), $("book")].find((d) => d.open);
  if (pm) {
    pm.addEventListener("close", () => GAME_INFO[id].open(), { once: true });
    pm.close();
  } else GAME_INFO[id].open();
}

// Copy a link straight to this building's window (the address bar is hidden on most phones).
const copyBtn = $("pm-copy");
copyBtn.addEventListener("click", async () => {
  const label = $("pm-copy-lbl");
  try {
    await navigator.clipboard.writeText(location.href);
    label.textContent = "Link copied";
  } catch {
    label.textContent = location.href; // no clipboard here: show it to copy by hand
  }
  clearTimeout(copyBtn.timer);
  copyBtn.timer = setTimeout(() => (label.textContent = "Copy link to this page"), 2500);
});

// The publications library opens a book rather than the project window.
// The owner's name is filled in once projects.json has loaded.
const site = { owner: "" };
const openBook = setupBook({
  onGame: (id) => playGame(id),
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
  else if ((e.key === "g" || e.key === "G") && !ui.modal && !ui.intro && !e.repeat && !e.ctrlKey && !e.metaKey) openGoto();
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
  buildGoto();
  drawVisited();
}

function drawVisited() {
  for (const dot of minimap.querySelectorAll(".mm-building")) {
    dot.classList.toggle("visited", visited.has(dot.dataset.id));
  }
  const ready = projects.filter(isProject);
  const seen = ready.filter((p) => visited.has(p.id)).length;
  mmCount.textContent = ready.length ? `${seen}/${ready.length} visited` : "";
}

// --- the all-visited banner -----------------------------------------------------
// icon: a picture from the interface art shown before the text
function showBanner(text, ms = 5500, icon = null) {
  const banner = $("banner");
  banner.textContent = text;
  if (icon) {
    const img = new Image();
    img.src = UI_ART + icon;
    img.alt = "";
    banner.prepend(img);
  }
  // replay the drop-in for a new message
  banner.hidden = true;
  void banner.offsetWidth;
  banner.hidden = false;
  clearTimeout(showBanner.timer);
  showBanner.timer = setTimeout(() => (banner.hidden = true), ms);
}

// --- intro -------------------------------------------------------------------
function startGame({ fresh = store.get(STORAGE.position, null) === null } = {}) {
  // a first visit: the scientist steps out of the welcome hall's door
  game?.events.emit("start", { fresh });
  ui.intro = false;
  intro.hidden = true;
  pauseBtn.disabled = false;
  focusGame();
}
startBtn.addEventListener("click", () => startGame());

// --- links to one building: #kao-harlow, #about ------------------------------------
// Opening a window puts its building in the address, so the link can be shared;
// a visitor arriving by such a link skips the intro and lands in that window.
const linkId = (entry) => (entry.kind === "about" ? "about" : entry.id);
function linkedPlace() {
  const id = decodeURIComponent(location.hash.slice(1));
  if (!id) return null;
  if (id === "about") return about ? id : null;
  return projects.some((p) => p.id === id && !p.draft) ? id : null;
}
const setAddress = (hash) => history.replaceState(history.state, "", location.pathname + location.search + hash);
addEventListener("hashchange", () => {
  const id = linkedPlace();
  const wanted = decodeURIComponent(location.hash.slice(1));
  if (!game || ui.intro || ui.modal) return;
  if (id) game.events.emit("go-to", id);
  else if (GAMES.includes(wanted)) playGame(wanted);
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
    window.__loadFailed?.(); // one more try with a fresh page, then the "didn't finish loading" screen
    return;
  }

  game = createGame("game");
  if (import.meta.env.DEV) window.__game = game; // handy in the browser console while developing
  game.canvas.tabIndex = 0;
  game.canvas.setAttribute(
    "aria-label",
    "Game: a night-time street with one building for each project. The same content is on the View as list page."
  );
  // On a portrait touch screen the phone card and the buttons sit below the
  // picture: keep that space free (a fixed amount, so the picture doesn't jump
  // as the card comes and goes). Elsewhere the picture fills the stage and the
  // buttons sit over its bottom corners.
  const CARD_SLOT = 136;
  const portrait = window.matchMedia("(orientation: portrait)");
  const reserve = () =>
    document.body.classList.contains("touch") && portrait.matches ? $("touch").offsetHeight + CARD_SLOT : 0;
  const refit = fitGame(game, stage, viewport, reserve);
  portrait.addEventListener?.("change", refit);

  game.events.on("load-progress", (p) => ($("load-bar").value = p));
  game.events.on("load-failed", (keys) => {
    showLoadError(`Could not load: ${keys.join(", ")}. The project list still works.`);
    window.__loadFailed?.();
  });

  game.events.on("world-ready", (data) => {
    // loaded: a later failure gets its own retry, and the address loses the retry mark
    try {
      sessionStorage.removeItem("kr-load-retry");
    } catch {}
    const url = new URL(location.href);
    if (url.searchParams.has("retry")) {
      url.searchParams.delete("retry");
      history.replaceState(history.state, "", url.href);
    }
    projects = data.projects;
    site.owner = data.site?.owner ?? "";
    about = data.about ? { ...data.about, kind: "about" } : null;
    aboutBtn.disabled = !about;
    buildMinimap();
    $("loading").hidden = true;
    startBtn.disabled = false;
    startBtn.textContent = store.get(STORAGE.position, null) === null ? "Start" : "Continue";
    startBtn.focus({ preventScroll: true });
    // arrived by a link to one building: straight there; to a minigame: by its building, playing
    const linked = linkedPlace();
    const wanted = decodeURIComponent(location.hash.slice(1));
    if (linked) {
      startGame({ fresh: false });
      game.events.emit("go-to", linked);
    } else if (GAMES.includes(wanted)) {
      startGame({ fresh: false });
      game.events.emit("go-to", GAME_INFO[wanted].building, { open: false });
      playGame(wanted);
    }
  });

  game.events.on("open-project", openEntry);
  game.events.on("celebrate", () => {
    const count = projects.filter(isProject).length;
    showBanner(`All ${count} projects visited. Thanks for walking the street!`, 5500, "trophy.png");
  });
  game.events.on("banner", showBanner);
  game.events.on("kit-state", ({ found, total, complete }) => {
    $("time-btn").hidden = !complete;
    $("help-time").hidden = !complete;
    $("help-kit").hidden = complete;
    // the count in words, and a cell for each piece: teal once found
    const kit = $("kit-count");
    kit.textContent = found ? `Lab kit: ${found}/${total} found` : "";
    if (found) {
      const cells = document.createElement("span");
      cells.className = "kit-cells";
      cells.setAttribute("aria-hidden", "true");
      for (let i = 0; i < total; i++) {
        const c = new Image();
        c.src = UI_ART + (i < found ? "cell_teal.png" : "cell_orange.png");
        c.alt = "";
        cells.append(c);
      }
      kit.append(cells);
    }
  });
  game.events.on("kit", (got) =>
    showBanner(
      got.complete
        ? document.body.classList.contains("touch")
          ? "Lab kit complete! Change the time of day from the pause menu."
          : "Lab kit complete! Press T to change the time of day."
        : `Found ${got.name} from the lab kit (${got.found}/${got.total})`,
      got.complete ? 6000 : 2600,
      "check.png"
    )
  );

  // prompt, speech, hint, minimap marker and the phone card
  setupHud(game, { onOpen: () => game.events.emit("action") });
}

boot();
