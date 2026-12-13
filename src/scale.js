import { VIEW } from "./config.js";

// Pixel art only stays sharp when every game pixel covers a whole number of
// screen pixels. So instead of stretching to fit, pick the largest whole-number
// zoom that fits the 270-row picture, then grow the view to use all the space
// that is left: wider shows more street, taller shows more sky above it (the
// street keeps its 270 rows at the bottom; World draws the sky above, `skyTop`).
// reserve() gives the height to keep free below the picture (the phone card and
// touch buttons on a portrait screen).
export function fitGame(game, stage, viewport, reserve = () => 0) {
  const apply = () => {
    const dpr = window.devicePixelRatio || 1;
    const availW = stage.clientWidth;
    const availH = stage.clientHeight - reserve();
    if (!availW || availH <= 0) return;

    // zoom counted in physical screen pixels, so it is exact on high-density screens too
    const zoomDevice = Math.max(
      1,
      Math.floor(Math.min((availW * dpr) / VIEW.minWidth, (availH * dpr) / VIEW.height))
    );
    const zoom = zoomDevice / dpr; // the same zoom in CSS pixels
    const width = Math.max(160, Math.min(VIEW.maxWidth, Math.floor(availW / zoom)));
    const height = Math.max(VIEW.height, Math.min(VIEW.maxHeight, Math.floor(availH / zoom)));

    if (game.scale.width !== width || game.scale.height !== height || game.scale.zoom !== zoom) {
      game.registry.set("skyTop", height - VIEW.height); // before the resize event, which reads it
      game.scale.setZoom(zoom);
      game.scale.resize(width, height);
    }
    // Phaser leaves the canvas's CSS size alone at zoom 1, so always set it here.
    const cssW = `${width * zoom}px`;
    const cssH = `${height * zoom}px`;
    Object.assign(game.canvas.style, { width: cssW, height: cssH });
    Object.assign(viewport.style, { width: cssW, height: cssH });
    viewport.style.setProperty("--zoom", zoom);
    viewport.style.setProperty("--sky-top", `${(height - VIEW.height) * zoom}px`);
    game.registry.set("zoom", zoom);
    game.registry.set("skyTop", height - VIEW.height);
  };

  apply();
  new ResizeObserver(apply).observe(stage);
  window.addEventListener("orientationchange", apply);
  // the touch buttons appear (and the space kept for them) once a touch is seen
  new MutationObserver(apply).observe(document.body, { attributes: true, attributeFilter: ["class"] });
  return apply;
}
