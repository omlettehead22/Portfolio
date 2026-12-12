import { isFrozen } from "../state.js";
import { START_HINT } from "../config.js";

// Everything drawn over or under the game that follows it frame by frame: the
// "Press E" prompt, an NPC's speech bubble, the how-to-walk hint, the minimap
// marker, and on phones the card for the building you are at.
//
// The game reports positions every frame. Only touch the page when something
// has actually changed: writing styles every frame makes the browser redo its
// layout work each time.

const $ = (id) => document.getElementById(id);
const isTouch = () => document.body.classList.contains("touch");

// Show an element over the game at (x, y) in game pixels, centred above the
// point. Given tail (pixels from the element's left edge to the tip of its drawn
// tail), the tail's tip goes on the point instead; with flips, the element may
// turn round (class "flip": the art is mirrored, tail on the right) when there
// is more room that way, and is narrowed if it would fit neither way, so the
// tail always points at the speaker.
function placer(el, { tail = null, flips = false } = {}) {
  let shown = false;
  let transform = "";
  let half = 0;
  let w = 0;
  let h = 0;
  let flipped = false;
  let cap = ""; // a max-width set to make it fit, in steps of 16 px
  const set = (f, c) => {
    if (f !== flipped) el.classList.toggle("flip", (flipped = f));
    if (c !== cap) el.style.maxWidth = cap = c;
    w = el.offsetWidth;
    h = el.offsetHeight;
  };
  return {
    show(on) {
      if (on !== shown) el.hidden = !(shown = on);
    },
    text(t) {
      if (el.textContent !== t) {
        el.textContent = t;
        if (cap) el.style.maxWidth = cap = ""; // new words: back to its natural width
        this.measure(); // when the text changes, not every frame
      }
    },
    measure() {
      w = el.offsetWidth;
      h = el.offsetHeight;
      half = w / 2 + 4;
    },
    move(x, y, zoom, width) {
      const sx = x * zoom;
      const W = width * zoom;
      let left;
      if (tail === null) {
        left = Math.min(Math.max(sx, half), W - half) - w / 2;
      } else {
        if (flips) {
          // room for the bubble beside the tail's tip, each way
          const right = W - 4 - sx + tail;
          const leftRoom = sx - 4 + tail;
          const fits = (f) => w <= (f ? leftRoom : right);
          // keep the way it faces while it fits; else turn; else narrow it on the roomier side
          if (!fits(flipped)) {
            if (fits(!flipped)) set(!flipped, cap);
            else {
              const f = leftRoom > right;
              set(f, `${Math.max(96, Math.floor((f ? leftRoom : right) / 16) * 16)}px`);
            }
          }
        }
        left = flipped ? sx + tail - w : sx - tail;
        left = Math.min(Math.max(left, 4), W - w - 4);
      }
      // whole pixels only (a half-pixel offset would resample the drawn frames)
      const t = `translate(${Math.round(left)}px, ${Math.round(y * zoom - h)}px)`;
      if (t !== transform) el.style.transform = transform = t;
    },
  };
}

export function setupHud(game, { onOpen }) {
  const prompt = placer($("prompt"));
  // the speech bubble's tail tip is 7 art pixels in from its left, drawn at 2x;
  // the small "!" and "…" bubbles' tips are 16 pixels in, at 1x
  const speech = placer($("speech"), { tail: 14, flips: true });
  const beckonEl = $("beckon");
  const beckon = placer(beckonEl, { tail: 16 });
  let beckonArt = "";
  const hint = placer($("hint"));
  const promptTitle = $("prompt-title");
  const mmPlayer = $("mm-player");
  const nearby = $("nearby");
  const nb = { kicker: $("nb-kicker"), title: $("nb-title"), summary: $("nb-summary"), open: $("nb-open") };

  let lastNear;
  let lastLeft = "";
  let lastCard = "";
  let cardTarget = null;
  nb.open.addEventListener("click", () => cardTarget && onOpen());

  game.events.on("hud", (hud) => {
    const zoom = game.registry.get("zoom") || 1;
    const width = game.scale.width;
    const frozen = isFrozen();
    const touch = isTouch();

    // "Press E" at a door
    const showPrompt = Boolean(hud.near) && !frozen;
    prompt.show(showPrompt);
    if (showPrompt) {
      if (hud.near !== lastNear) {
        promptTitle.textContent = `· ${hud.near.draft ? "Coming soon" : hud.near.title}`;
        prompt.measure();
      }
      prompt.move(hud.x, hud.y, zoom, width);
    }
    lastNear = showPrompt ? hud.near : null;

    // an NPC's line
    const talk = !frozen && hud.talk;
    speech.show(Boolean(talk));
    if (talk) {
      speech.text(typeof talk.say === "string" ? talk.say : touch ? talk.say.touch : talk.say.keys);
      speech.move(talk.x, talk.y, zoom, width);
    }

    // someone further along with something to say: "!" until heard, then "…"
    const call = !frozen && !talk && hud.beckon;
    beckon.show(Boolean(call));
    if (call) {
      const art = call.alert ? "bubble_alert.png" : "bubble_dots.png";
      if (art !== beckonArt) {
        beckonEl.src = `${import.meta.env.BASE_URL}assets/ui/${art}`;
        beckonArt = art;
        beckon.measure();
      }
      beckon.move(call.x, call.y, zoom, width);
    }

    // how to walk
    const showHint = !frozen && hud.hint && !talk;
    hint.show(Boolean(showHint));
    if (showHint) {
      hint.text(touch ? START_HINT.touch : START_HINT.keys);
      hint.move(hud.hint.x, hud.hint.y, zoom, width);
    }

    // minimap marker
    const left = `${(hud.progress * 100).toFixed(1)}%`;
    if (left !== lastLeft) mmPlayer.style.left = lastLeft = left;

    // phone card: the building you are at, or which way the nearest project is
    if (!touch) return;
    const at = hud.near;
    let card;
    if (at) {
      card = at.draft
        ? ["You are at", "Coming soon", "This building is waiting for its project.", true]
        : [at.kind === "about" ? "Welcome" : "You are at", at.title, at.summary, true];
    } else if (hud.next) {
      const arrow = hud.next.dir < 0 ? "←" : "→";
      card = [`Next project ${arrow}`, hud.next.project.title, hud.next.project.summary, false];
    } else card = ["", "", "", false];
    const key = card.join("|");
    if (key !== lastCard) {
      lastCard = key;
      // a TODO summary shows on the dev server only, as in the project window
      if (!import.meta.env.DEV && /^\s*TODO/i.test(card[2] ?? "")) card[2] = "";
      [nb.kicker.textContent, nb.title.textContent, nb.summary.textContent] = card;
      nb.open.hidden = !card[3];
      cardTarget = card[3] ? at : null;
      nearby.hidden = !card[1];
    }
  });
}
