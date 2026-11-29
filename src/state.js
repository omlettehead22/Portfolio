// Shared between the Phaser scenes and the HTML interface around them.

// Held state of the on-screen touch buttons. Keyboard input is read inside the scene.
export const controls = { left: false, right: false, jump: false, down: false };

// The world stands still while any of these is true.
export const ui = { intro: true, paused: false, modal: false };

export const isFrozen = () => ui.intro || ui.paused || ui.modal;

import { STORAGE, SAVE_VERSION } from "./config.js";

// localStorage can be unavailable (private mode, blocked cookies), so never let it throw.
export const store = {
  held: false, // set while starting over: nothing more is saved before the reload
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    if (store.held) return;
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* nothing to do: the game works without saving */
    }
  },
};

// Forget all saved progress: position, visited projects, the celebration, the lab kit.
export function clearProgress() {
  for (const key of Object.values(STORAGE)) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* nothing saved, nothing to clear */
    }
  }
  store.set(STORAGE.save, SAVE_VERSION);
}

// Start over: clear progress and reload, saving nothing on the way out.
export function startOver() {
  clearProgress();
  store.held = true;
  window.location.reload();
}

// Progress saved by another version, or ?reset in the address, starts afresh.
{
  const params = new URLSearchParams(window.location.search);
  if (params.has("reset") || store.get(STORAGE.save, null) !== SAVE_VERSION) clearProgress();
  if (params.has("reset")) {
    params.delete("reset");
    const query = params.toString();
    history.replaceState(null, "", window.location.pathname + (query ? `?${query}` : "") + window.location.hash);
  }
}
