// Everything you are likely to want to tweak lives in this file.

// --- Player feel -------------------------------------------------------------
// Speeds are pixels per second, accelerations pixels per second squared.
export const TUNING = {
  speed: 105,          // top walking speed (about a brisk stride for a 38-pixel person)
  stride: 32,          // how far one walk cycle (two steps) carries you: sets the walk animation's pace
                       // so the feet stay planted instead of skating
  runSpeed: 175,       // top speed while running (hold Shift; on touch, keep holding a direction)
  runAfterMs: 650,     // on touch, how long a direction is held before breaking into a run
  acceleration: 800,   // how quickly the player gets up to speed (higher = snappier)
  friction: 850,      // how quickly the player stops after letting go (lower = more slide)
  turnBoost: 1.8,      // extra push when reversing direction, so turning does not feel sluggish
  airControl: 0.55,    // share of acceleration and friction available in mid-air (0 = none, 1 = same as ground)

  gravity: 900,        // downward pull while rising
  fallGravity: 1.35,   // gravity multiplier while falling: above 1 makes the jump arc less floaty
  maxFall: 420,        // fastest falling speed
  jump: 320,           // take-off speed. Full jump height ≈ jump² / (2 × gravity) = 57 pixels
  jumpCut: 0.45,       // share of upward speed kept when the jump key is released early (tap = short hop)
  coyoteMs: 90,        // you can still jump this long after walking off an edge
  jumpBufferMs: 110,   // a jump pressed this long before landing still counts
  dropMs: 250,         // after pressing down on a platform, it lets you through for this long

  interactRange: 70,   // how close (in pixels) to a building's middle you must be for "Press E"
};

// --- Screen and world --------------------------------------------------------
export const VIEW = {
  height: 270,    // the street's picture: the background art is drawn on a 480x270 grid
  maxWidth: 1280, // widest the logical screen gets: wider windows show more street
  maxHeight: 640, // tallest: rows above the 270 are open sky (World.addSky, skyTop)
  minWidth: 270,  // narrowest it gets before the pixels scale down a step instead
};

export const WORLD = {
  width: 6120,  // the finished buildings first (to x = 2600), then those still being fitted out: about thirteen screens
  groundY: 238, // y of the surface the player walks on
  startX: 170,  // where a first-time visitor appears (outside the welcome hall, by its door)
  skyRows: 66,  // height of the sky above the horizon line in the background art
};

// How fast each background layer moves relative to the camera (0 = fixed, 1 = with the ground).
export const PARALLAX = { hills: 0.2, city: 0.5 };

// --- Day and night -----------------------------------------------------------
// The scene follows the visitor's own clock. Each entry is a time of day (0-24);
// the game blends smoothly between neighbouring entries.
//   sky    colour at the top of the sky
//   light  tint multiplied over buildings, props and the player (white = full daylight)
//   night  how much of the night-time background shows (0 = day art, 1 = night art)
//   stars  star brightness, glow = lamp-post glow
// To preview a time, add ?time=21.5 (or dawn, day, dusk, night, cycle) to the address.
export const DAY = [
  { hour: 0,    sky: 0x16223f, light: 0x6f82b8, night: 1,   stars: 1,   glow: 1 },
  { hour: 5,    sky: 0x16223f, light: 0x6f82b8, night: 1,   stars: 1,   glow: 1 },
  { hour: 6.5,  sky: 0x6f7fb8, light: 0xffd9c4, night: 0.3, stars: 0.1, glow: 0.4 },
  { hour: 8,    sky: 0x4f93d6, light: 0xffffff, night: 0,   stars: 0,   glow: 0 },
  { hour: 16.5, sky: 0x4f93d6, light: 0xffffff, night: 0,   stars: 0,   glow: 0 },
  { hour: 18.5, sky: 0x5a5a9c, light: 0xffc9a4, night: 0.3, stars: 0.1, glow: 0.6 },
  { hour: 20,   sky: 0x16223f, light: 0x6f82b8, night: 1,   stars: 1,   glow: 1 },
  { hour: 24,   sky: 0x16223f, light: 0x6f82b8, night: 1,   stars: 1,   glow: 1 },
];
export const SUN = { rise: 6, set: 19 }; // the moon is up for the rest of the day
// Colour of the horizon band at the top of the hills layer, by night and by day
// (printed by tools/process_assets.py). The sky fades down to meet it.
export const HORIZON = { night: 0x2a4e61, day: 0x7bacd3 };
export const CYCLE_SECONDS = 60; // length of a whole day with ?time=cycle

// --- Ambient life ------------------------------------------------------------
// Share of city windows lit at each hour of the night (0-1), blended between
// entries. Windows switch on and off one at a time, so the skyline is never still.
export const WINDOW_LIGHTS = [
  [0, 0.45], [3, 0.25], [6, 0.45], [8, 0.6], [17, 0.75], [20, 0.9], [23, 0.7], [24, 0.45],
];

export const AMBIENT = {
  clouds: 5,              // clouds in the sky at once
  wind: 4,                // cloud and smoke drift, pixels per second
  windowFlickerMs: 350,   // how often one window changes
  beaconPeriodMs: 2000,   // turbine aviation lights: one blink per period
  windPace: [0.35, 1.8],   // rotor speed (x the usual) from no wind to half of Britain's power from wind
  birdsEverySec: [18, 40],         // a flock crosses the daytime sky this often (random in range)
  shootingStarEverySec: [7, 20],   // at night
  planeEverySec: [35, 70],         // a blinking plane light at night
  lampFlickerEverySec: [6, 15],    // one street lamp stutters now and then
  breathMs: 4200,                  // at night lamps and building lights swell and fade over this long
  breathDepth: 0.3,                // how far they fade at the bottom of a breath, at full night
  rotorFps: { large: 7, medium: 9, small: 11 }, // rotor frames per second: big rotors turn slower
  flameFps: 18,           // how often the gas flame's fire moves on
};

// Where each building's door is, in building pixels from its centre (before
// scaling, see buildingScale). The project marker floats over it and "Press E" is measured from it.
export const DOORS = {
  battery_lab: 9,
  wind_solar_hub: -26,
  pcm_lab: 18,
  cold_station: -31,
  hydrogen_plant: 16,
  control_room: 14,
  sim_centre: 8,
  workshop: 2,
  library: 0,
  home_base: 1,
  // the eastern stretch
  energy_plant: 22,
  electrical_lab: -23,
  data_centre: 19,
  analytics_hub: 21,
  warehouse: -24,
  ev_hub: 0,
  cafe: 12,
  post_office: 2,
};

// Lights drawn into the building art that glow at night, in building pixels
// from the bottom centre of the sprite (before scaling, see buildingScale).
// `flare` is where a burning gas flame sits (the middle of its base) and gives off smoke.
export const FIXTURES = {
  battery_lab: { lights: [[10, -32]] },
  hydrogen_plant: { flare: [23, -90] },
  workshop: { lights: [[3, -52], [19, -8]] },
  control_room: { lights: [[-33, -48], [0, -48]] },
  home_base: { lights: [[-14, -23], [19, -23]] },
  electrical_lab: { lights: [[-23, -52]] }, // the lab's warm window
  cafe: { lights: [[-47, -34], [-14, -34], [12, -37], [40, -34]] }, // the café windows and door, warm at night
  ev_hub: { lights: [[-42, -61], [-12, -61]] }, // lamps under the canopy
};

// --- Scenery -----------------------------------------------------------------
// One scale for the whole street, set by the people: the character is 38 pixels
// tall (about 1.75 m, so roughly 22 pixels to the metre).
//
// The character sheet is drawn with art pixels twice the size of the building
// and prop sheets. Buildings are therefore drawn at twice their size: their
// doors then come out a little taller than a person, and their pixels match the
// characters'. Props are drawn at 1x or 2x, whichever is closer to real life.
// Only whole-number scales are used, so every art pixel stays square and sharp.
export const BUILDING_SCALE = 2;
// The eastern stretch's buildings (art-src/buildings2.jpg) were drawn with art
// pixels the size of the characters', so they are read at that size and drawn
// at 1x. Doubling them would make them twice too big; halving the reading made
// them blurry.
export const FINE_BUILDINGS = new Set([
  "energy_plant", "electrical_lab", "data_centre", "analytics_hub", "warehouse", "ev_hub", "cafe", "post_office",
]);
export const buildingScale = (name) => (FINE_BUILDINGS.has(name) ? 1 : BUILDING_SCALE);
export const GROUND_SCALE = 2; // the paving, drawn at the same pixel size as the buildings

// Things standing on the street. `sprite` is a name from the props atlas
// (public/assets/props.json) or, with atlas: "buildings", from the buildings atlas.
//   scale: 2       drawn at twice its size (whole numbers only)
//   back: true     drawn behind the buildings
//   platform: true the player can jump up and stand on it (but walks past it freely);
//                  or a list of [left, top, width] surfaces in sprite pixels, for shapes like a stack
//   turbine: size  a wind turbine from turbines.png ("small", "medium", "large") with a turning rotor
//   slab: width    a low concrete plinth that other things can stand on
//   lift: pixels   stand this high off the ground (on a plinth, say)
//   front: true    drawn in front of the props around it (a fence before tanks)
//   glow: true     lights up at night
// Each building has a small scene in the gaps either side of it.
// The green verge along the back of the walkway: rows of the grass tile shown
// (its lawn's lower edge and fringe of blades), and how far its blades hang
// over the walkway's back edge.
export const VERGE = { fromRow: 10, rows: 14, overlap: 2 };

// Small life on the street (src/scenes/street.js): details in the paving,
// puddles by lamps, moths, blowing leaves and a steaming drain. Positions are x
// in world pixels, picked to fall between doors and props.
export const STREET = {
  manholes: [455, 3003, 4078],
  drains: [318, 1570, 2718, 3310],
  steamDrain: 3310, // the drain by the pipework breathes steam
  weeds: [276, 522, 868, 1502, 1802, 2790, 3070, 3454, 3706, 3942, 4226],
  puddles: [205, 1405, 2898], // under these lamps
  mothsPerLamp: 2,
  leafEveryMs: [6000, 14000],
  leafSpeed: [28, 46],
};

// Weather (src/scenes/weather.js): now and then a spell of drizzle, or of
// snow in the winter months (when the verge also has frost). Times in ms.
export const WEATHER = {
  chance: 0.4,            // how likely the first spell comes soon after arriving
  waitMs: [60000, 150000], // clear spell between showers
  spellMs: [40000, 90000], // how long a shower lasts
  fadeMs: 6000,           // how long it takes to set in or clear
  veil: 0.16,             // how much the sky greys over
  rainPerSecond: 70,
  snowPerSecond: 14,
  splashesPerSecond: 10,
  ripplesPerSecond: 2.5,  // per puddle
  winterMonths: [12, 1, 2],
};

// The live energy board (src/scenes/board.js, data from src/grid.js), by the
// solar hut that holds the Agile Flex Optimiser.
export const ENERGY_BOARD = { x: 862 };

// Buildings that aren't projects: the welcome hall, the workshop (what I can
// offer), the café (my story and CV) and the post office (contact). No star,
// not counted as projects visited.
export const NOT_PROJECTS = ["about", "story", "contact", "skills"];
export const isProject = (p) => !p.draft && !NOT_PROJECTS.includes(p.kind);

// Flat roofs you can stand on (src/scenes/World.js, addRooftops): a building
// from projects.json, and the stretch of its roofline in the building art's own
// pixels (from, width). The control room's roof is reached from the top of the
// scaffolding in front of it; the telescope will stand up there.
export const ROOFTOPS = [{ project: "control-room", from: 38, width: 54 }];

// The street cat (src/scenes/cat.js): sits by the bench at home, notices the
// scientist within notice px, follows keep px behind, never strays more than
// roam px from home. Speeds in px per second.
export const CAT = { home: 448, facesLeft: true, notice: 70, keep: 24, roam: 90, speed: 34, fps: 7 };

// The telescope on the control room roof (talk to it for tonight's moon).
export const TELESCOPE = { x: 3748, roof: "control-room" };

export const SCENERY = [
  // the welcome hall where you start is the About building: see "about" in public/projects.json
  { x: 205, sprite: "lamp", scale: 2, glow: true },
  { x: 168, atlas: "equipment", sprite: "fountain_s" }, // a drinking fountain outside the welcome hall
  { x: 318, atlas: "equipment", sprite: "bin_s" },
  // (between the lamp and the bush: the coder at his desk, in NPCS)
  { x: 285, sprite: "bush" },
  { x: 345, sprite: "pine", scale: 2, back: true },
  // a signpost pointing down the street, and a bench to sit on
  { x: 44, sprite: "signpost" }, // the welcome hall's own sign (taken out of its 2x art)
  { x: 362, sprite: "signpost" },
  { x: 408, sprite: "bench", platform: true },
  // The finished buildings come first, the ones still being fitted out after them.
  // PackTherm to Agile Flex: crates waiting outside the lab
  { x: 557, sprite: "flowers" },
  { x: 610, sprite: "crates", platform: [[0, 28, 43], [10, 0, 23]] }, // two crates, one on top
  { x: 695, sprite: "lamp", scale: 2, glow: true },
  // Agile Flex: a van on charge
  { x: 906, sprite: "charger", platform: true, id: "charger" }, // a step up onto the van; glows green when Agile power is cheap
  { x: 980, sprite: "van", scale: 2, platform: true },
  // the data centre (the Kao Harlow study)
  { x: 1040, sprite: "pine", scale: 2, back: true },
  { x: 1072, atlas: "equipment", sprite: "generator" }, // the data centre's backup generator
  { x: 1355, sprite: "lamp", scale: 2, glow: true },
  { x: 1405, sprite: "lamp", scale: 2, glow: true },
  // the workshop: what I can offer (the ladder worker is wiring it)
  { x: 1575, atlas: "equipment", sprite: "tool_chest_s" }, // the workshop's tool chest
  // parked outside the workshop (the reader's bench by the library is in NPCS)
  { x: 1650, sprite: "cart", platform: true },
  // the library, then the café (story and CV)
  { x: 1950, sprite: "lamp", scale: 2, glow: true },
  { x: 2000, turbine: "small", scale: 2, back: true },
  { x: 2086, atlas: "items", sprite: "plant" }, // potted plants either side of the café door
  { x: 2124, atlas: "items", sprite: "plant" },
  { x: 2228, atlas: "equipment", sprite: "bike_rack_s" },
  { x: 2262, sprite: "lamp", scale: 2, glow: true },
  { x: 2303, sprite: "bush" },
  { x: 2328, atlas: "equipment", sprite: "bin_s" },
  // the post office (contact); the guide stands just past it, in NPCS
  { x: 2513, atlas: "equipment", sprite: "picnic_table_s" },
  { x: 2553, sprite: "pine", scale: 2, back: true },
  { x: 2593, sprite: "lamp", scale: 2, glow: true },
  // --- still being fitted out --------------------------------------------------
  // the PCM lab: a sign and a cone
  { x: 2658, atlas: "equipment", sprite: "gravel_s" }, // the PCM lab's building site
  { x: 2694, atlas: "hoardings", sprite: "sign" },
  { x: 2800, atlas: "hoardings", sprite: "cone" },
  // a small turbine on the lawn
  { x: 2824, sprite: "flowers" },
  { x: 2848, turbine: "small", scale: 2, back: true },
  { x: 2898, sprite: "lamp", scale: 2, glow: true },
  { x: 2933, sprite: "bush" },
  // the cold store, and a substation by the hydrogen plant
  { x: 3012, atlas: "hoardings", sprite: "cone" },
  { x: 3098, atlas: "equipment", sprite: "heat_pump_s" }, // the cold store's heat pump
  { x: 3175, sprite: "forklift", platform: [[7, 1, 15], [29, 0, 5]] }, // parked outside the cold store: a step up to the transformer
  { x: 3238, sprite: "transformer", scale: 2, platform: true },
  // a pipeline along the front of the hydrogen plant, turning up into its wall
  { x: 3330, sprite: "pipe_straight", platform: [[1, 3, 46]] },
  { x: 3370, sprite: "pipe_corner", platform: [[11, 2, 15], [26, 0, 6]] },
  { x: 3448, atlas: "hoardings", sprite: "cone" },
  // the hydrogen plant's storage bank, three tanks on a plinth behind a fence
  { x: 3506, slab: 118 },
  { x: 3470, sprite: "h2_cylinder", scale: 2, lift: 5 },
  { x: 3506, sprite: "h2_cylinder", scale: 2, lift: 5 },
  { x: 3482, sprite: "fence", front: true },
  { x: 3542, sprite: "h2_cylinder", scale: 2, lift: 5 },
  { x: 3530, sprite: "fence", front: true },
  { x: 3583, sprite: "lamp", scale: 2, glow: true },
  // the control room is being fitted out: scaffolding up its front
  // (ledgers 12, 57 and 109 pixels up: a climb), and a sign by the door
  { x: 3642, atlas: "hoardings", sprite: "scaffold", platform: [[3, 114, 89], [3, 69, 89], [13, 17, 78]], inside: true },
  { x: 3758, atlas: "hoardings", sprite: "sign" },
  // a quiet corner, a pine with a rock at its foot
  { x: 3823, sprite: "pine", scale: 2, back: true },
  { x: 3848, sprite: "rock", platform: [[9, 2, 22]] },
  { x: 3893, sprite: "fence" },
  // the simulation centre, being fitted out: a barrier and a cone
  { x: 3968, atlas: "hoardings", sprite: "barrier", platform: true },
  { x: 4058, atlas: "hoardings", sprite: "cone" },
  // solar array outside the simulation centre
  { x: 4148, sprite: "solar_panel", scale: 2 },
  // the eight finer-drawn buildings (FINE_BUILDINGS) still being fitted out
  { x: 4294, atlas: "equipment", sprite: "cable_drum_s" },
  { x: 4434, atlas: "hoardings", sprite: "cone" }, // the energy plant, being fitted out
  { x: 4519, sprite: "lamp", scale: 2, glow: true },
  { x: 4562, atlas: "equipment", sprite: "transformer" }, // feeding the electrical lab
  { x: 4764, atlas: "equipment", sprite: "switchgear_s" },
  { x: 4850, atlas: "hoardings", sprite: "sign" }, // the electrical lab
  { x: 4930, sprite: "bench", platform: true },
  { x: 5140, atlas: "hoardings", sprite: "cone" }, // the analytics hub
  { x: 5200, atlas: "equipment", sprite: "wheelbarrow_s" }, // the analytics hub's building site
  { x: 5240, sprite: "flowers" },
  { x: 5280, atlas: "equipment", sprite: "floodlight" },
  { x: 5340, atlas: "hoardings", sprite: "barrier", platform: true }, // the warehouse
  { x: 5485, atlas: "equipment", sprite: "pallet_jack_s" }, // the warehouse's loading bay
  { x: 5525, atlas: "equipment", sprite: "pallets_s", platform: true },
  { x: 5570, atlas: "equipment", sprite: "roll_cage_s" },
  { x: 5602, atlas: "equipment", sprite: "barrels_s" },
  { x: 5631, sprite: "lamp", scale: 2, glow: true },
  { x: 5670, sprite: "crates", platform: [[0, 28, 43], [10, 0, 23]] },
  { x: 5710, atlas: "equipment", sprite: "wrapped_pallet_s" },
  { x: 5930, atlas: "hoardings", sprite: "cone" }, // the EV hub
  { x: 5960, atlas: "equipment", sprite: "inverter_s" },
  { x: 6040, atlas: "equipment", sprite: "bess" }, // a battery container beside the chargers
  { x: 6001, sprite: "flowers" },
];

// People standing around. `frame` is a name from CHARACTER_FRAMES. Walk up to
// one and they say their line: `keys` with a keyboard, `touch` on a touch screen.
// The people on the street, from public/assets/npcs.png (tools/process_assets.py,
// "npcs"). Each is drawn at 1x, standing on the pavement at x.
//   sheet:    which animation in npcs.png (see npcs_meta.json); or frame: a still
//             pose from character.png (the older sheet)
//   play:     frame order of the loop, at fps (an entry [frame, ms] holds that
//             frame for its own time); rest: a pause in ms between loops
//   talkFrame: the frame shown while they speak to you (looking up from work),
//             or, with wave, while you pass close by
//   turns:    turns to face you as you pass (only people without a desk, bench...)
//   walk:     paces between from and to at speed (px/s); stops while you are near
//             (still: standing frame, near: frame shown then, such as a wave)
//   ride:     crosses the whole street at speed, and comes round again
//   say:      what they tell you when you stand by them
export const NPCS = [
  {
    x: 655,
    sheet: "elder",
    play: [1, 2, 3, 2],
    fps: 2,
    rest: 1800,
    talkFrame: 0,
    faceLeft: true,
    turns: true,
    say: {
      keys: "Every building is a project. Stand at a door and press E.",
      touch: "Every building is a project. Tap one, or stand at its door and press E.",
    },
  },
  {
    // two steps per six frames, about 20 pixels of ground: speed = 20 * fps / 6,
    // so his feet stay planted instead of sliding
    sheet: "trolley",
    walk: { from: 2658, to: 2808, speed: 15 },
    play: [0, 1, 2, 3, 4, 5],
    fps: 4.5,
    say: "Back down the street, at the solar hut: the Agile Flex Optimiser. It plans EV and home-battery charging around real Octopus Agile prices.",
  },
  {
    // his sheet has no real walk (the feet hardly move between frames), so he
    // stands, glances at his phone now and then, and waves as you pass
    x: 3048,
    sheet: "vest",
    play: [5, 5, 7, 7, 5],
    fps: 1,
    rest: 3000,
    talkFrame: 6,
    wave: true,
    turns: true,
    say: "This one's still being fitted out. Its project is coming soon.",
  },
  {
    x: 3113,
    frame: "npc_delivery",
    turns: true,
    say: {
      keys: "Long street! Hold Shift to run.",
      touch: "Long street! Keep holding ▶ and you'll break into a run.",
    },
  },
  {
    x: 3416,
    sheet: "valve",
    play: [0, 1, 2, 3, 4, 3, 2, 1],
    fps: 4,
    rest: 1400,
    talkFrame: 5,
    say: {
      keys: "Most things out here take your weight: crates, benches, pipes, even the scaffolding. ↓ drops you back down.",
      touch: "Most things out here take your weight: crates, benches, pipes, even the scaffolding. ▼ drops you back down.",
    },
  },
  {
    x: 245,
    sheet: "laptop",
    play: [0, 2, 0, 2, 1, 0, 2, 3],
    fps: 2.5,
    say: "Next door is PackTherm. It helps pick how to cool a battery pack: air, a cold plate, a side ribbon or phase-change material.",
  },
  // The ladder leans on the workshop's left wall (x is the ladder's middle),
  // the junction box at its top on the wall. He climbs (quick steps), settles,
  // works on the box (sparks), takes hold of the ladder and climbs back down.
  // Entries are [frame, ms].
  {
    x: 1451,
    sheet: "ladder",
    play: [
      [0, 700], [1, 220], [2, 220], [3, 260], [4, 400],
      [5, 600], [6, 160], [7, 160], [5, 300], [6, 160], [7, 160], [8, 700],
      [9, 400], [2, 220], [1, 220], [0, 220],
    ],
    rest: 2500,
  },
  // reading on a bench outside the library
  {
    x: 1720,
    sheet: "bench",
    play: [0, 1, 2, 3],
    fps: 4,
    rest: 3500,
    say: "The library holds the published papers. Stand at its door and open the book.",
  },
  // the eastern stretch. Their sheets have one walking frame each, too few for
  // a walk, so they stay at their posts: mostly still, now and then their own
  // gesture (pointing the way, holding out a cup, typing), and that gesture
  // while they talk to you
  {
    x: 2628,
    sheet: "guide",
    play: [[0, 2600], [2, 1500]],
    talkFrame: 2,
    turns: true,
    say: "From here on the buildings are still being fitted out. The projects, the papers, the CV and the post office are all back the way you came.",
  },
  {
    x: 1306,
    sheet: "dev",
    play: [[2, 3400], [0, 1300]],
    talkFrame: 0,
    faceLeft: true,
    turns: true,
    say: "Next door: a grid study of the Kao Data campus in Harlow, built from public data with PyPSA and Pyomo.",
  },
  {
    x: 2191,
    sheet: "barista",
    play: [[0, 3000], [2, 1400]],
    talkFrame: 2,
    faceLeft: true,
    turns: true,
    say: "The café is where the story so far and the CV live.",
  },
  { sheet: "bike", ride: { speed: 45, x: 600 }, play: [0, 1, 2, 3], fps: 5 },
];
// Someone speaks once you have reached them: your body within this many pixels
// of their drawn outline (a desk, a bench or a flag counts as part of them).
export const TALK_REACH = 4;
// inside this, someone with a line shows a small bubble over their head: "!"
// until you have heard them, "…" after
export const BECKON_RANGE = 180;

// Shown over the player until they first walk a little way.
export const START_HINT = { keys: "← → to walk", touch: "Hold ▶ to walk" };

// Order of the 48x48 frames in public/assets/character.png (written by tools/process_assets.py).
export const CHARACTER_FRAMES = {
  idle0: 0, idle1: 1,
  walk0: 2, walk1: 3, walk2: 4, walk3: 5,
  jump_up: 6, jump_down: 7,
  vest: 8, hoodie: 9, // the same engineer in other outfits (standing pose only)
  npc_scientist: 10, npc_technician: 11, npc_delivery: 12, // still poses (npc_delivery is on the street)
  // each NPC's breathing frame
  npc_scientist_b: 13, npc_technician_b: 14, npc_delivery_b: 15,
  walk_pass: 16, // walk1 with the body lifted a pixel: the passing pose of the walk cycle
};

// --- Assets ------------------------------------------------------------------
// See public/assets/assets.md for the art briefs.
export const ASSETS = {
  images: {
    bg_hills: "bg_hills.png",
    bg_city: "bg_city.png",
    bg_hills_day: "bg_hills_day.png",
    bg_city_day: "bg_city_day.png",
    moon: "moon.png",
    bg_city_lights: "bg_city_lights.png",
    bg_hills_lights: "bg_hills_lights.png",
    bg_beacons: "bg_beacons.png",
    // the library's door marker: a closed book
    book_closed: "book/closed.png",
  },
  json: {
    npcs_meta: "npcs_meta.json",
    turbine_rig: "turbine_rig.json", // rotor and light positions, written by tools/process_assets.py
  },
  sheets: {
    character: { file: "character.png", frameWidth: 48, frameHeight: 48 },
  },
  atlases: {
    npcs: { image: "npcs.png", data: "npcs.json" }, // the street people (NPCS)
    buildings: { image: "buildings.png", data: "buildings.json" },
    props: { image: "props.png", data: "props.json" },
    turbines: { image: "turbines.png", data: "turbines.json" },
    hoardings: { image: "hoardings.png", data: "hoardings.json" }, // coming-soon sign, barrier, cone, scaffold
    critters: { image: "critters.png", data: "critters.json" }, // the street cat and the telescope
    items: { image: "items.png", data: "items.json" }, // the equipment sheet (art-src/items.jpg)
    equipment: { image: "equipment.png", data: "equipment.json" }, // street equipment (art-src/eq_*.jpg); "_s" = half size
  },
};

export const STORAGE = {
  position: "portfolio.playerX.2", // renamed when the street was reordered: an old spot means another place now
  visited: "portfolio.visited",
  celebrated: "portfolio.celebrated", // the all-visited moment has played
  kit: "portfolio.kit", // pieces of the lab kit found
  agile: "portfolio.agile", // Beat the optimiser: tutorials seen, level 2 unlocked, best level 2 score
  pack: "portfolio.pack", // Keep the pack cool: tutorial seen, prizes won
  melt: "portfolio.melt", // Melt timing: tutorial seen, best stars per gadget
  save: "portfolio.save", // which SAVE_VERSION the saved progress belongs to
};

// Saved progress from another version is cleared once on load, so every
// visitor starts afresh (from the welcome hall, nothing visited or found).
// Raise this when a change should restart everyone.
export const SAVE_VERSION = 2;

// The lost lab kit (src/scenes/kit.js): five small pieces, tucked into the
// scenery. icon: its picture in kit.js; on: lies on whatever platform stands
// at x (else the ground); lift: pixels above that surface; behind: drawn
// behind the props there, so only part of it shows.
export const KIT = [
  { id: "key", name: "a key", icon: "key", x: 576, behind: true }, // in the flower bed
  { id: "battery", name: "a battery", icon: "battery", x: 414, behind: true }, // under the bench
  { id: "gauge", name: "a pressure gauge", icon: "gauge", x: 2957, behind: true }, // behind the bush
  { id: "coil", name: "a cooling coil", icon: "coil", x: 3254, on: true }, // on top of the transformer
  { id: "beaker", name: "a beaker", icon: "beaker", x: 3674, on: true }, // up on the scaffolding, by the hard hat
];
