// The site's base address. Normally Vite's absolute base ("/Portfolio/"). A build
// with a relative base (the preview, BASE_PATH=./) would read files relative to the
// page, which for the game at play/ is the wrong folder; then it is worked out from
// this module's own address instead (src/ on the dev server, assets/ once built,
// both one level below the base).
export const BASE = import.meta.env.BASE_URL.startsWith(".") ? new URL("../", import.meta.url).href : import.meta.env.BASE_URL;
