import { isFrozen } from "../state.js";
import { START_HINT } from "../config.js";
import { BASE } from "../base.js";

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
// point and kept on screen. Given tail (pixels from the element's left edge to
// the tip of its drawn tail), the tail's tip goes on the point instead. Given
// slide, the element has a separate tail drawn along its bottom edge (the
// speech bubble): the element is centred over the point, and the tail slides
// along the edge (CSS --tail) to sit right over it; slide gives how far the tail
// may go ({ min, max } from the left and right ends, its tip offset and how far
// it hangs below).
function placer(el, { tail = null, slide = null } = {}) {
  let shown = false;
  let transform = "";
  let tailAt = "";
  let half = 0;
  let w = 0;
  let h = 0;
  return {
    show(on) {
      if (on !== shown) el.hidden = !(shown = on);
    },
    text(t) {
      if (el.textContent !== t) {
        el.textContent = t;
        if (slide) {
          // a whole number of pixels wide, or its drawn frame lands between pixels
          el.style.width = "";
          el.style.width = `${Math.ceil(el.getBoundingClientRect().width)}px`;
        }
        this.measure(); // when the text changes, not every frame
      }
    },
    measure() {
      w = el.offsetWidth;
      h = el.offsetHeight;
      half = w / 2 + 4;
    },
    move(x, y, zoom, width) {
      const sx = Math.round(x * zoom);
      const W = width * zoom;
      let left;
      let top = Math.round(y * zoom - h);
      if (tail !== null) left = Math.min(Math.max(sx - tail, 4), W - w - 4);
      else left = Math.min(Math.max(sx, half), W - half) - w / 2;
      left = Math.round(left);
      if (slide) {
        const at = Math.min(Math.max(sx - left - slide.tip, slide.min), w - slide.max);
        const t = `${at}px`;
        if (t !== tailAt) el.style.setProperty("--tail", (tailAt = t));
        top -= slide.below;
      }
      const t = `translate(${left}px, ${top}px)`;
      if (t !== transform) el.style.transform = transform = t;
    },
  };
}

export function setupHud(game, { onOpen }) {
  const prompt = placer($("prompt"));
  // the speech bubble is drawn at 2x: its tail (bubble_tail, 8 art pixels
  // square, tip at its left end) stays between the frame's corners, 17 art
  // pixels from the left and 12 from the right, and hangs 6 pixels below.
  // The small "!" and "…" bubbles' tips are 16 pixels in from their left, at 1x.
  const speech = placer($("speech"), { slide: { min: 34, max: 24 + 16, tip: 2, below: 12 } });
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
    // the street's 270 rows sit below this many rows of open sky (scale.js)
    const top = game.registry.get("skyTop") || 0;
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
      prompt.move(hud.x, hud.y + top, zoom, width);
    }
    lastNear = showPrompt ? hud.near : null;

    // an NPC's line
    const talk = !frozen && hud.talk;
    speech.show(Boolean(talk));
    if (talk) {
      speech.text(typeof talk.say === "string" ? talk.say : touch ? talk.say.touch : talk.say.keys);
      speech.move(talk.x, talk.y + top, zoom, width);
    }

    // someone further along with something to say: "!" until heard, then "…"
    const call = !frozen && !talk && hud.beckon;
    beckon.show(Boolean(call));
    if (call) {
      const art = call.alert ? "bubble_alert.png" : "bubble_dots.png";
      if (art !== beckonArt) {
        beckonEl.src = `${BASE}assets/ui/${art}`;
        beckonArt = art;
        beckon.measure();
      }
      beckon.move(call.x, call.y + top, zoom, width);
    }

    // how to walk
    const showHint = !frozen && hud.hint && !talk;
    hint.show(Boolean(showHint));
    if (showHint) {
      hint.text(touch ? START_HINT.touch : START_HINT.keys);
      hint.move(hud.hint.x, hud.hint.y + top, zoom, width);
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
