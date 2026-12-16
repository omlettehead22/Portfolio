// Shared by the minigames' windows (src/ui/agilegame.js, src/ui/packgame.js).

// h("p", { class: "x", onclick }, "text", child…): a small element builder
export function h(tag, attrs = {}, ...kids) {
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

export const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
