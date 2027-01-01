// A number keeps its unit on the same line: a no-break space between them.
// Used for the text of public/projects.json, in the game's windows and on the landing page.
const UNITS = "°C|K|kWh|MWh|MW|MVA|kW|W|mV|g/s|J/g|ppm|μm|mph|miles";
const pattern = new RegExp(`(\\d) (?=(?:${UNITS})(?![\\w/]))`, "g");
export const keepUnits = (text) => text.replace(pattern, "$1\u00a0");
