# Portfolio

A side-scrolling pixel-art portfolio: the visitor walks along a night-time street and each building opens one project. Built with Vite and Phaser 3, deployed to GitHub Pages.

## Commands

- `npm run dev`: dev server at http://localhost:5173/Portfolio/
- `npm run build`: production build into `dist/`
- `npm run preview`: serve the production build
- `npm run assets`: rebuild `public/assets/*.png` from `art-src/` (needs Python with Pillow, NumPy and SciPy)

## Where things live

- `public/projects.json`: all project content and building positions. The game, the project window and the list page all read this one file. A project's `sprite` is a building name from `public/assets/buildings.json`. Entries with `"draft": true` are buildings still waiting for a project: shown as "Coming soon", left off the list page. The `about` entry is the welcome hall's "About me"; links whose `url` starts with `TODO` are hidden until filled in, and other `TODO` text (a summary, highlight or skill) shows on the dev server as a reminder but is left out of the built site. The entry with `"kind": "publications"` (the library) holds `papers` and opens as a book (`src/ui/book.js`) instead of the project window, drawn from the art in `public/assets/book/` at a whole-number scale (`--px`), with the text placed on the drawn pages in art pixels and set in Monocraft (`public/fonts/`, Latin subset, SIL Open Font License); any paper field starting with `TODO` is left out, and the list page shows the papers in their own section.
- `src/config.js`: movement tuning, world size, parallax speeds, the day/night timetable, street scenery and NPCs. `NPCS` lists the street people: who stands where, their frame loop, who paces (`walk`), the cyclist (`ride`) and who speaks (`say`: one line, or `{ keys, touch }` when it differs by device; lines about projects must stay true to `projects.json`); `src/scenes/people.js` runs them.
- `src/scenes/`: Phaser scenes. `Boot` → `Preload` (loads assets, reports progress) → `World` (the street). `ambient.js` holds everything that moves on its own (turning turbines, clouds, birds, shooting stars, plane, city windows, turbine lights, lamps, the hydrogen flare); its settings are `AMBIENT`, `WINDOW_LIGHTS`, `FIXTURES` and `DOORS` in `src/config.js`. Turbine positions come from `public/assets/turbine_rig.json`, written by the asset script. `street.js` holds the small life on the street (`STREET` in `src/config.js`): manhole covers, drain grates and weeds drawn in the paving's own colours, puddles by lamps that catch their light at night, moths round the lamps, blowing leaves and a steaming drain. The grass verge along the back of the walkway is set by `VERGE`. `fireworks.js` is the one-off celebration when every project has been visited (`STORAGE.celebrated` keeps it to once); `World` also answers the player: footsteps on the walk's stride frames, a landing thump, a blip and flash when a door comes within reach, and a bulb turning to a star with sparks after a first visit. `src/audio.js` synthesises every sound and the ambience (wind, crickets at night); sound stays off until the visitor turns it on. No squash or lean on the player: that would scale the art by non-whole amounts. `weather.js` brings the odd spell of drizzle (puddle rings, rain hiss), or snow in the winter months with frost on the verge (`WEATHER`; `?weather=rain|snow|clear` fixes it). `kit.js` is the lost lab kit (`KIT`): five props to find on crates, roofs and out of the way, saved in `STORAGE.kit`; finding them all lets T (or the pause menu) step through the times of day (`setChosenHour` in `daynight.js`). A first-time visitor steps out of the welcome hall's door (`World.walkOutOfHall`).
- `src/daynight.js`: works out the light for the visitor's local time. `?time=day|dusk|night|dawn|cycle|<hour>` overrides it.
- `src/main.js`, `src/ui/`: the HTML interface around the canvas (intro, project window, touch buttons, minimap, pause, the controls help on `?`, the banner). `src/ui/hud.js` draws what follows the game each frame: the prompt, NPC speech, the walk hint and the phone card.
- `src/scale.js`: whole-number pixel scaling.
- `vite.config.js`: base path, and the plugin that fills the pages from `projects.json` (list page, About, link-preview tags, 404 page).
- `public/og.png`: the link-preview picture, made by `tools/make_preview_image.py` from a 960x540 game screenshot.
- `public/assets/assets.md`: the art brief for each asset. `art-src/` holds the original renders, and `tools/process_assets.py` cuts them into `buildings`, `props` and `character` sprites. New sheets need their sprite boxes added to that script. `art-src/books.png` (the publications book, on the 240 grid) is cut by its `books` step: `python3 tools/process_assets.py books` runs just that step. `art-src/npcs_a.png`, `npcs_b.png` (the street people, on a 200 grid, one animation per row) and `ladder.jpg` (the ladder worker, 10 frames; its pixels are unevenly spaced, so it is read on a grid snapped to the art's own pixel edges, `SNAPPED`) are cut by the `npcs` step into `npcs.png`/`npcs.json` and `npcs_meta.json`, exactly as drawn and at 1x: frames are only positioned (lined up on their `NPC_ROWS` anchor, then nudged by whole pixels so what should hold still lands on the same pixels). The ladder worker is the one exception to whole frames: his ladder, conduit and box are drawn once (the ladder repeated from one of its own rung sections) and each frame's worker is laid over them, so the scenery holds still (`layer_climber`). Never recolour, resize or patch frames together to make an animation work; if the art can't support a motion, ask for art.

## Branches

- `main` deploys to GitHub Pages on every push. Work happens on `dev`; merge to `main` only when the site is ready to publish.

## Rules

- Never invent results or figures. Unknown results are written as `TODO: add result`.
- The project window and the list page are plain HTML, not Phaser objects, and must stay keyboard-accessible.
- Art is drawn on a 480x270 grid. Keep `pixelArt` rendering and whole-number scaling.
- Sprites are read from the source art at one pixel per art pixel (`tools/process_assets.py`, `GRIDS`). Never resize them to a chosen size: that is what makes pixel art look jagged. On screen, only whole-number scales (`scale: 2`).
- One street scale, set by the 38-pixel character (about 22 pixels to the metre). The character sheet's art pixels are twice the size of the other sheets', so buildings and the paving draw at 2x (`BUILDING_SCALE`, `GROUND_SCALE`) and each prop at 1x or 2x, whichever is closer to its real size. Leave out props that fit neither.
- Ambient motion must hold still with "reduce motion" on, and stop while paused.
- Physics steps by each frame's real time (`fixedStep: false`, frames over 1/20 s capped by `fps.min`). Keep the jump's take-off correction in `World.movePlayer`, keep platform surfaces deep enough not to be skipped in one step, and keep the camera following the player's rounded position, placed after physics (`World.followPlayer`), or the player wobbles a pixel while walking.
- Test in a browser before committing: desktop, 360px and 768px wide, by day and by night (`?time=day`, `?time=night`).
