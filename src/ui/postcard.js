// Postcard mode: C (or "Save a postcard" in the pause menu) saves the street
// as it is on screen now, enlarged by whole pixels and framed like a postcard,
// with the date and the site's address along the bottom.

const SCALE = 3; // whole-pixel enlargement, so the pixel art stays crisp
const BORDER = 18 * SCALE;
const CAPTION = 30 * SCALE;
const PAPER = "#f3ecd9";
const INK = "#1b2742";

export function savePostcard(game, { onShot, onSaved } = {}) {
  // the street's picture only: the bottom 270 rows (above them is open sky)
  const top = game.registry.get("skyTop") || 0;
  game.renderer.snapshotArea(0, top, game.scale.width, game.scale.height - top, (shot) => {
    onShot?.(); // the shutter and flash come after the picture is taken
    const w = shot.width * SCALE;
    const h = shot.height * SCALE;
    const canvas = document.createElement("canvas");
    canvas.width = w + BORDER * 2;
    canvas.height = h + BORDER + CAPTION;
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = PAPER;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = INK;
    ctx.fillRect(BORDER - SCALE, BORDER - SCALE, w + SCALE * 2, h + SCALE * 2); // a thin dark edge round the picture
    ctx.drawImage(shot, BORDER, BORDER, w, h);

    const date = new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" });
    const where = window.location.host + window.location.pathname.replace(/index\.html$/, "");
    ctx.fillStyle = INK;
    ctx.textBaseline = "middle";
    const y = h + BORDER + CAPTION / 2;
    ctx.font = `bold ${8 * SCALE}px Monocraft, monospace`;
    ctx.textAlign = "left";
    ctx.fillText("Greetings from the street", BORDER, y);
    ctx.font = `${6 * SCALE}px Monocraft, monospace`;
    ctx.textAlign = "right";
    ctx.fillText(`${date}  ·  ${where}`, canvas.width - BORDER, y);

    canvas.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `street-postcard-${new Date().toISOString().slice(0, 10)}.png`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      onSaved?.();
    }, "image/png");
  });
}
