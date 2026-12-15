"""Turn the source art in art-src/ into game-ready pixel sprites in public/assets/.

Run from the repo root:  python3 tools/process_assets.py

The source images are pixel art rendered large on a magenta background, each on
a regular grid: buildings, props and the background use 480 art pixels across
the 2576-pixel picture (the game's own grid), the characters 240. This script
finds where that grid falls, reads one colour from the middle of every art
pixel, and so gets each sprite back pixel for pixel, with no resizing. It then
merges the near-identical shades left by JPEG compression into one palette per
sheet and cleans up single stray pixels.

Outputs:
  bg_hills.png, bg_city.png               night parallax layers cut from the background
  bg_hills_day.png, bg_city_day.png       the same layers recoloured for daylight
  bg_city_lights.png, bg_hills_lights.png the lit windows, lifted out so the game can switch them
                                          on and off (the layers above have them unlit)
  turbines.png + turbines.json            towers and rotor frames for the wind turbines in the
                                          hills, each with a daylight version
  turbine_rig.json                        where each rotor and red light sits on its tower,
                                          and where the painted rotors were in the hills
  bg_beacons.png                          the red aviation lights on the painted turbines
  moon.png                                the crescent moon lifted out of the sky
  buildings.png + buildings.json          atlas of the ten themed buildings
  props.png + props.json                  atlas of every prop, tile, collectible and vehicle
  character.png                           48x48 frames, see CHARACTER_FRAMES
  ../favicon.png                          the battery prop, doubled
  npcs.png + npcs.json                    the animated street people (art-src/npcs_a.png, npcs_b.png)
  book/*.png + book/book.json             the publications book: cover, open spread, the
                                          page-turn frames, parchment, and the small closed
                                          and open books that float over the library door

props.png also gets two things built from the art: "crates", a stack rebuilt from
one crate so all three rest flat, and "tile_street", the paving, drawn in the
stone tile's colours as a regular running bond so it repeats without a seam.

The atlases are in Phaser's JSON format: each sprite is looked up by name.
art-src/building.jpg (the first concept building) is no longer used.
"""
import json
from functools import lru_cache
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "art-src"
OUT = ROOT / "public" / "assets"

OUTLINE = (11, 22, 51)  # the dark navy used for outlines throughout the art

# Art pixels across each source picture, and how many colours to keep for it.
GRIDS = {
    "buildings.jpg": (480, 64),
    "buildings2.jpg": (960, 48),  # a soft render, read at its own finer pixels (SOFT)
    "props.jpg": (480, 64),
    "background.jpg": (480, 40),
    "characters.jpg": (240, 40),
    "turbines.png": (256, 24),
    "books.png": (240, 40),
    "npcs_a.png": (200, 48),
    "npcs_b.png": (200, 48),
    "ladder.jpg": (351, 48),
    "hoardings.png": (250, 32),
    "critters.png": (250, 32),
    # the interface and equipment sheets: art pixels across (source width / pixel
    # size). Each was checked by reading it at two candidate sizes and keeping
    # the one where small details (sparkles, steam, rivets) come out whole;
    # thick outlines alone mislead, as some are drawn two pixels wide.
    "ui_bars.jpg": (2576 / 10.05, 40),
    "ui_title.jpg": (2576 / 5.0, 64),
    "ui_tiles.jpg": (2576 / 8.0, 48),
    "ui_touch.jpg": (2576 / 13.4, 24),
    "ui_keys.jpg": (2576 / 10.05, 40),
    "ui_icons.jpg": (2576 / 13.42, 40),
    "ui_panels.jpg": (2048 / 17.6, 32),
    "ui_buttons.jpg": (2576 / 13.4, 40),
    "items.jpg": (2576 / 13.42, 48),
    "npc_guide.jpg": (2576 / 14.9, 32),
    "npc_barista.jpg": (2576 / 14.9, 32),
    "npc_dev.jpg": (2576 / 14.9, 32),
    # the equipment sheets (EQUIPMENT): soft renders, read like buildings2 at
    # their art-pixel size, measured as the commonest width of the one-pixel
    # outlines (that measure checked against sheets of known size, then
    # corrected for the ~5% it reads under)
    "eq_ground.jpg": (2576 / 6.4, 48),
    "eq_furniture.jpg": (2576 / 5.3, 48),
    "eq_safety.jpg": (2496 / 12.8, 48),
    "eq_thermal.jpg": (2576 / 5.3, 48),
    "eq_logistics.jpg": (2576 / 6.8, 48),
    "eq_workshop.jpg": (2576 / 7.4, 48),
    "eq_hydrogen.jpg": (2496 / 6.3, 48),
    "eq_power.jpg": (2576 / 5.2, 48),
}


def magenta_mask(rgb):
    """True where a pixel is background magenta (either of the two shades used)."""
    r, g, b = (rgb[..., i].astype(int) for i in range(3))
    return (r > 150) & (b > 150) & (g < 110) & (abs(r - b) < 90)


def load(name):
    return np.array(Image.open(SRC / name).convert("RGB"))


def save(arr, name):
    Image.fromarray(arr).save(OUT / name, optimize=True)
    print(f"{name:16s} {arr.shape[1]}x{arr.shape[0]}  {(OUT / name).stat().st_size} bytes")


def grid_phase(edges, pitch):
    """Offset of the grid lines: where the colour changes line up best."""
    best, phase = -1, 0.0
    for ph in np.arange(0, pitch, 0.05):
        idx = np.round(np.arange(ph, len(edges) - 1, pitch)).astype(int)
        score = edges[idx[idx < len(edges)]].mean()
        if score > best:
            best, phase = score, ph
    return phase


# Sheets whose art pixels are not evenly spaced (drawn, then scaled by an
# uneven amount): a fixed grid lands some samples on the boundary between two
# drawn pixels, doubling outlines and thickening rungs. These are read on a grid
# snapped to the art's own pixel edges instead (still one sample per pixel).
SNAPPED = {"ladder.jpg"}

# Soft renders: drawn at a finer pixel than their grid suggests, unevenly
# spaced and blurred by JPEG. Reading them on a coarse fixed grid averaged
# neighbouring pixels into a muddy, noisy picture. They are read on edges
# snapped to the art's own pixels at their real size (GRIDS gives roughly how
# many across), sampling only each pixel's centre, then their colours are
# grouped by how they look rather than by RGB distance (soft_palette) and
# compression specks are painted over (despeckle).
SOFT = {"buildings2.jpg", "eq_ground.jpg", "eq_furniture.jpg", "eq_safety.jpg", "eq_thermal.jpg",
        "eq_logistics.jpg", "eq_workshop.jpg", "eq_hydrogen.jpg", "eq_power.jpg"}


def to_lab(rgb):
    """sRGB (0-255, any shape ...x3) to CIE Lab, for comparing colours as they look."""
    c = rgb.astype(float) / 255
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    xyz = c @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]])
    xyz /= np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1)


def soft_palette(rgb, solid, colours, merge=7.0):
    """Group the solid pixels' colours into at most `colours` by how alike they
    look (k-means in Lab, best of four tries), give each group the median of its
    real pixels, and fold together groups closer than `merge` (about one
    just-noticeable step)."""
    import cv2

    px = rgb[solid]
    lab = to_lab(px).astype(np.float32)
    k = min(colours, len(px))
    cv2.setRNGSeed(1)  # the same result every run
    crit = (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 0.5)
    _, label, _ = cv2.kmeans(lab, k, None, crit, 4, cv2.KMEANS_PP_CENTERS)
    label = label.ravel()
    groups = [i for i in range(k) if (label == i).any()]
    col = {i: np.median(px[label == i], axis=0).astype(np.uint8) for i in groups}
    groups.sort(key=lambda i: -(label == i).sum())
    into = {}
    for i in groups:  # biggest first; a smaller look-alike joins it
        li = to_lab(col[i])
        into[i] = next((j for j in groups if j in into and into[j] == j
                        and np.linalg.norm(li - to_lab(col[j])) < merge), i)
    lut = np.zeros((k, 3), np.uint8)
    for i in groups:
        lut[i] = col[into[i]]
    out = rgb.copy()
    out[solid] = lut[label]
    return out


def despeckle(img, close=16.0):
    """A pixel sharing its colour with at most one of its eight neighbours, while
    four or more of them share another colour that looks nearly the same, is a
    compression speck: paint it that colour. In place."""
    alpha = img[..., 3] > 0
    h, w = alpha.shape
    for _ in range(2):
        rgb = img[..., :3].copy()
        lab = to_lab(rgb)
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                if not alpha[y, x]:
                    continue
                c = rgb[y, x]
                count = {}
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        if (dy or dx) and alpha[y + dy, x + dx]:
                            t = tuple(rgb[y + dy, x + dx])
                            count[t] = count.get(t, 0) + 1
                if count.get(tuple(c), 0) >= 2 or not count:
                    continue
                best, n = max(count.items(), key=lambda kv: kv[1])
                if n >= 4 and np.linalg.norm(lab[y, x] - to_lab(np.array(best))) < close:
                    img[y, x, :3] = best


def native_soft(name):
    cells, colours = GRIDS[name]
    import cv2  # only these sheets need OpenCV

    # an edge-keeping (bilateral) blur first: it calms the JPEG ringing inside
    # flat areas but keeps the steps between drawn pixels, even one-pixel lines,
    # so edges snap cleanly and centres read true
    src = cv2.bilateralFilter(load(name), 5, 25, 3)
    h, w = src.shape[:2]
    pitch = w / cells
    lum = src.astype(float).sum(axis=2)
    bx = snapped_edges(np.abs(np.diff(lum, axis=1)).sum(axis=0), pitch)
    by = snapped_edges(np.abs(np.diff(lum, axis=0)).sum(axis=1), pitch)
    # each drawn pixel's colour: the median of the 2x2 source pixels at its centre
    cx = np.clip(np.round((bx[:-1] + bx[1:]) / 2 - 0.5).astype(int), 0, w - 2)
    cy = np.clip(np.round((by[:-1] + by[1:]) / 2 - 0.5).astype(int), 0, h - 2)
    patch = np.stack([src[cy][:, cx], src[cy + 1][:, cx], src[cy][:, cx + 1], src[cy + 1][:, cx + 1]], axis=2)
    rgb = np.median(patch, axis=2).astype(np.uint8)
    keyed = magenta_mask(patch).mean(axis=2) > 0.5
    rgb = soft_palette(rgb, ~keyed, colours)
    out = np.dstack([rgb, np.where(keyed, 0, 255).astype(np.uint8)])
    out[keyed, :3] = 0
    clean(out)
    despeckle(out)
    return out, ("snapped", bx, by)


def snapped_edges(profile, pitch):
    """Pixel boundaries along one axis: from each boundary, the next is the
    strongest colour change near one pitch further on (or exactly one pitch on,
    if there is none)."""
    n = len(profile)
    floor = np.percentile(profile, 40)
    peak = np.zeros(n, dtype=bool)
    peak[1:-1] = (profile[1:-1] >= profile[:-2]) & (profile[1:-1] >= profile[2:]) & (profile[1:-1] > floor)
    edges, pos = [0.0], 0.0
    while pos + pitch * 0.5 < n:
        lo, hi = int(np.ceil(pos + pitch * 0.6)), int(np.floor(pos + pitch * 1.45))
        cands = [p for p in range(lo, min(hi, n - 1) + 1) if peak[p]]
        if cands:
            best = max(cands, key=lambda p: profile[p] - 0.15 * profile.max() * abs(p - (pos + pitch)) / pitch)
            nxt = best + 0.5  # the change at p lies between source pixels p and p+1
        else:
            nxt = pos + pitch
        edges.append(min(nxt, float(n)))
        pos = nxt
    return np.array(edges)


def native_snapped(name):
    cells, colours = GRIDS[name]
    src = load(name)
    h, w = src.shape[:2]
    pitch = w / cells
    lum = src.astype(float).sum(axis=2)
    bx = snapped_edges(np.abs(np.diff(lum, axis=1)).sum(axis=0), pitch)
    by = snapped_edges(np.abs(np.diff(lum, axis=0)).sum(axis=1), pitch)
    nx, ny = len(bx) - 1, len(by) - 1
    rgb = np.zeros((ny, nx, 3), dtype=np.uint8)
    keyed = np.zeros((ny, nx), dtype=bool)
    # each drawn pixel's colour: the median of its middle, away from the edges
    for j in range(ny):
        y0, y1 = by[j], by[j + 1]
        ya, yb = int(np.floor(y0 + (y1 - y0) * 0.3)), int(np.ceil(y1 - (y1 - y0) * 0.3))
        for i in range(nx):
            x0, x1 = bx[i], bx[i + 1]
            xa, xb = int(np.floor(x0 + (x1 - x0) * 0.3)), int(np.ceil(x1 - (x1 - x0) * 0.3))
            patch = src[ya : max(yb, ya + 1), xa : max(xb, xa + 1)].reshape(-1, 3)
            rgb[j, i] = np.median(patch, axis=0)
            keyed[j, i] = magenta_mask(patch).mean() > 0.5
    rgb = reduce_palette(rgb, ~keyed, colours)
    out = np.dstack([rgb, np.where(keyed, 0, 255).astype(np.uint8)])
    out[keyed, :3] = 0
    clean(out)
    return out, ("snapped", bx, by)


@lru_cache(maxsize=None)
def native(name):
    """The whole sheet at one pixel per art pixel, as RGBA (magenta made transparent).

    Also returns the grid (pitch, x offset, y offset) so source boxes can be mapped."""
    if name in SNAPPED:
        return native_snapped(name)
    if name in SOFT:
        return native_soft(name)
    cells, colours = GRIDS[name]
    src = load(name)
    h, w = src.shape[:2]
    pitch = w / cells
    lum = src.astype(float).sum(axis=2)
    ox = grid_phase(np.abs(np.diff(lum, axis=1)).sum(axis=0), pitch) - pitch
    oy = grid_phase(np.abs(np.diff(lum, axis=0)).sum(axis=1), pitch) - pitch
    nx, ny = int((w - ox) // pitch), int((h - oy) // pitch)

    # sample a small square from the centre of each art pixel, away from the
    # blurred edges where neighbouring colours bleed into each other
    r = max(1, int(pitch * 0.3))
    cx = np.clip(np.round(ox + (np.arange(nx) + 0.5) * pitch).astype(int), r, w - r - 1)
    cy = np.clip(np.round(oy + (np.arange(ny) + 0.5) * pitch).astype(int), r, h - r - 1)
    offs = np.arange(-r, r + 1)
    ys = (cy[:, None] + offs[None, :])[:, None, :, None]
    xs = (cx[:, None] + offs[None, :])[None, :, None, :]
    patch = src[ys, xs]  # ny, nx, k, k, 3
    rgb = np.median(patch.reshape(ny, nx, -1, 3), axis=2).astype(np.uint8)
    keyed = magenta_mask(patch.reshape(ny, nx, -1, 3)).mean(axis=2) > 0.5

    rgb = reduce_palette(rgb, ~keyed, colours)
    out = np.dstack([rgb, np.where(keyed, 0, 255).astype(np.uint8)])
    out[keyed, :3] = 0
    clean(out)
    return out, (pitch, ox, oy)


def reduce_palette(rgb, solid, colours):
    """Merge the slightly different shades JPEG leaves behind into one palette.

    Warm lights (lit windows, flames, lamp glass) are few pixels but matter a
    lot, so they get a small palette of their own and are never merged into
    the cool colours around them."""
    r, g, b = (rgb[..., i].astype(int) for i in range(3))
    warm = solid & (r > b + 60) & (r > 120)
    out = rgb.copy()
    for part, n in ((solid & ~warm, colours), (warm, 8)):
        if part.sum() < 2:
            continue
        pixels = rgb[part].reshape(1, -1, 3)
        n = min(n, part.sum())
        q = Image.fromarray(pixels).quantize(n, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
        pal = np.array(q.getpalette()[: n * 3], dtype=np.uint8).reshape(-1, 3)
        out[part] = pal[np.array(q)[0]]
    return out


def clean(img):
    """Tidy edges and specks, in place."""
    alpha = img[..., 3] > 0
    # Edge pixels can come out as a purple blend of outline and magenta; nothing
    # in the art is purple, so repaint those as outline.
    r, g, b = (img[..., i].astype(int) for i in range(3))
    img[alpha & (r > g + 25) & (b > g + 25), :3] = OUTLINE

    # Lone opaque pixels with no opaque neighbour on any side are noise.
    n4 = ndimage.convolve(alpha.astype(int), np.array([[0, 1, 0], [1, 0, 1], [0, 1, 0]]), mode="constant")
    img[alpha & (n4 == 0)] = 0

    # A pixel that matches none of its eight neighbours but is very close to one
    # of them is a compression speck: give it that neighbour's colour.
    h, w = alpha.shape
    rgb = img[..., :3].astype(int)
    alpha = img[..., 3] > 0
    for y in range(1, h - 1):
        for x in range(1, w - 1):
            if not alpha[y, x]:
                continue
            c = rgb[y, x]
            nb = [rgb[y + dy, x + dx] for dy in (-1, 0, 1) for dx in (-1, 0, 1)
                  if (dy or dx) and alpha[y + dy, x + dx]]
            if not nb or any((n == c).all() for n in nb):
                continue
            d = [np.abs(n - c).sum() for n in nb]
            if min(d) < 40:
                img[y, x, :3] = nb[int(np.argmin(d))]


def sprite(name, box):
    """Cut a sprite from a sheet by its box in source-picture pixels, trimmed to its content."""
    img, grid = native(name)
    x0, y0, x1, y1 = box
    if grid[0] == "snapped":
        _, bx, by = grid
        i0, i1 = int(np.searchsorted(bx, x0, "right")) - 1, int(np.searchsorted(bx, x1, "left"))
        j0, j1 = int(np.searchsorted(by, y0, "right")) - 1, int(np.searchsorted(by, y1, "left"))
    else:
        pitch, ox, oy = grid
        i0, i1 = int(np.floor((x0 - ox) / pitch)), int(np.ceil((x1 - ox) / pitch))
        j0, j1 = int(np.floor((y0 - oy) / pitch)), int(np.ceil((y1 - oy) / pitch))
    part = img[max(j0, 0) : j1, max(i0, 0) : i1]
    ys, xs = np.where(part[..., 3] > 0)
    return part[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy()


def place(spr, frame_w, frame_h):
    """Centre horizontally, sit on the bottom edge of a frame."""
    frame = np.zeros((frame_h, frame_w, 4), dtype=np.uint8)
    h, w = spr.shape[:2]
    x = (frame_w - w) // 2
    frame[frame_h - h :, x : x + w] = spr
    return frame


def pack_atlas(sprites, name, width=512):
    """Lay named RGBA sprites out in rows and save name.png + name.json."""
    x = y = row_h = 0
    pos = {}
    for key, spr in sprites.items():
        h, w = spr.shape[:2]
        if x + w > width:
            x, y, row_h = 0, y + row_h + 1, 0
        pos[key] = (x, y)
        x += w + 1
        row_h = max(row_h, h)
    sheet = np.zeros((y + row_h, width, 4), dtype=np.uint8)
    frames = {}
    for key, spr in sprites.items():
        h, w = spr.shape[:2]
        px, py = pos[key]
        sheet[py : py + h, px : px + w] = spr
        frames[key] = {"frame": {"x": px, "y": py, "w": w, "h": h}}
    save(sheet, f"{name}.png")
    (OUT / f"{name}.json").write_text(json.dumps({"frames": frames}, separators=(",", ":")))


# --- the ten themed buildings -------------------------------------------------
# name: (x0, y0, x1, y1) in the source picture.
BUILDINGS = {
    "battery_lab": (40, 30, 555, 625),
    "pcm_lab": (582, 30, 1049, 625),
    "hydrogen_plant": (1082, 30, 1538, 625),
    "cold_station": (1569, 30, 2044, 625),
    "sim_centre": (2068, 30, 2536, 625),
    "control_room": (40, 825, 551, 1398),
    "wind_solar_hub": (582, 825, 1054, 1398),
    "workshop": (1065, 825, 1543, 1398),
    "library": (1580, 825, 2037, 1398),
    "home_base": (2068, 825, 2537, 1398),
}


# The second sheet of buildings, for the street's eastern stretch: found as
# shapes on the sheet (top row then bottom row, left to right), each standing
# on a one-pixel ground line wider than the building, which is dropped.
BUILDINGS2 = ["energy_plant", "electrical_lab", "data_centre", "analytics_hub", "warehouse", "ev_hub", "cafe", "post_office"]


def buildings2():
    img, _ = native("buildings2.jpg")
    labels, _ = ndimage.label(img[..., 3] > 0)
    shapes = [s for s in ndimage.find_objects(labels) if (labels[s] > 0).sum() > 300]
    shapes.sort(key=lambda s: (s[0].start > img.shape[0] // 2, s[1].start))
    assert len(shapes) == len(BUILDINGS2), f"expected {len(BUILDINGS2)} buildings, found {len(shapes)}"
    out = {}
    for name, s in zip(BUILDINGS2, shapes):
        part = img[s].copy()
        part[labels[s] == 0] = 0  # only this building
        part = part[:-1]  # the ground line under it
        ys, xs = np.where(part[..., 3] > 0)
        out[name] = part[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
    return out


# The gas flame on top of the hydrogen plant's flare stack: rows above this
# (in the sprite) are cleared, and the game draws a burning one instead.
FLARE_TOP_ROWS = 18


def buildings():
    sprites = {name: sprite("buildings.jpg", box) for name, box in BUILDINGS.items()}
    plant = sprites["hydrogen_plant"]
    stack = plant[:FLARE_TOP_ROWS, plant.shape[1] // 2 :]  # the stack is right of centre
    stack[...] = 0
    # The welcome hall's little wooden sign, painted at the buildings' 2x, looked
    # coarse beside the 1x props: it is taken out here and the props' signpost
    # stands in its place (SCENERY in src/config.js), as the artist asked.
    home = sprites["home_base"]
    home[59:75, :17] = 0
    home[75:, :14] = 0
    sprites.update(buildings2())
    pack_atlas(sprites, "buildings")


# --- props --------------------------------------------------------------------
# Rows of the source picture: (top, bottom, [(name, x0, x1)]).
PROP_ROWS = [
    (0, 258, [("turbine_small", 78, 241), ("turbine_large", 340, 545), ("solar_panel", 641, 886),
              ("solar_stand", 948, 1097), ("battery", 1167, 1382), ("pylon", 1479, 1635),
              ("charger", 1736, 1935), ("transformer", 2009, 2219)]),
    (261, 462, [("h2_cylinder", 100, 212), ("gauge", 370, 530), ("pipe_straight", 636, 910),
                ("pipe_corner", 1034, 1221), ("valve", 1334, 1570), ("fan", 1678, 1887),
                ("coil", 1988, 2242), ("barrel", 2330, 2480)]),
    (470, 656, [("thermometer", 110, 215), ("beaker", 375, 522), ("test_tubes", 647, 899),
                ("oscilloscope", 1012, 1232), ("laptop", 1344, 1564), ("whiteboard", 1677, 1890),
                ("microscope", 2026, 2166), ("toolbox", 2311, 2498)]),
    (657, 903, [("pine", 50, 260), ("bush", 319, 572), ("flowers", 605, 866), ("rock", 909, 1131),
                ("grass", 1188, 1424), ("fence", 1468, 1742), ("lamp", 1816, 1951),
                ("bench", 2020, 2283)]),
    (670, 897, [("signpost", 2325, 2519)]),
    (905, 1184, [("catwalk", 1140, 1436), ("platform_wood", 1516, 1800), ("ladder", 1924, 2087)]),
    (898, 1184, [("crates", 2230, 2508)]),
    (1210, 1420, [("bulb", 56, 204), ("orb", 250, 399), ("star", 457, 599), ("scroll", 662, 813),
                  ("key", 883, 1022), ("flag", 1097, 1264), ("van", 1361, 1666),
                  ("bicycle", 1677, 1939), ("forklift", 1949, 2230), ("cart", 2235, 2549)]),
]
# Ground tiles: (name, box). The outline is trimmed off and each is mirrored
# so it repeats without a visible seam.
TILES = {
    "tile_grass": (58, 917, 328, 1176),
    "tile_dirt": (429, 928, 688, 1176),
    "tile_stone": (794, 928, 1052, 1176),
}


def crate_stack(source):
    """The drawn stack has its right crate floating a few pixels up. Rebuild it
    from the top crate (the only one drawn whole): two on the ground, one on top."""
    crate = source[0:29, 13:35]  # the top crate, lid and outline included
    ch, cw = crate.shape[:2]
    h, w = ch * 2 - 1, cw * 2 - 1  # neighbours share their outline
    stack = np.zeros((h, w, 4), dtype=np.uint8)

    def put(x, y):
        solid = crate[..., 3] > 0
        stack[y : y + ch, x : x + cw][solid] = crate[solid]

    put(0, h - ch)
    put(cw - 1, h - ch)
    put((w - cw) // 2, 0)
    return stack


def paving(stone_tile):
    """A seamless street surface in the stone tile's own colours: a kerb on top,
    then rows of rectangular setts in a running bond, 64 art pixels wide."""
    def by_lum(cols):
        return sorted(cols, key=lambda c: int(c[0]) * 3 + int(c[1]) * 6 + int(c[2]))

    cols, counts = np.unique(stone_tile[..., :3].reshape(-1, 3), axis=0, return_counts=True)
    common = by_lum([c for c, n in zip(cols, counts) if n >= 100])
    deep = by_lum([c for c, n in zip(cols, counts) if n >= 10])[0]
    mortar, shadow, stone, light = common[0], common[1], common[-2], common[-1]
    stone_b = (stone.astype(int) * 0.92).astype(np.uint8)  # a second stone shade for variety

    # The walkway's top: a lit kerb edge and three rows of stone (8 pixels at
    # 2x), deep enough for feet, bases and their shadows to sit on, then the
    # kerb's shadowed lip and the setts of its face.
    width, height = 64, 20
    tile = np.zeros((height, width, 4), dtype=np.uint8)
    tile[..., 3] = 255
    tile[..., :3] = mortar
    tile[0, :, :3] = light  # kerb
    tile[1:4, :, :3] = stone
    tile[4, :, :3] = shadow
    tile[5, :, :3] = deep

    rnd = np.random.default_rng(7)
    row_top, row_h = 6, 5
    offset = 0
    while row_top < height:
        # stone widths 9-13 that add up to exactly the tile width
        widths = []
        while sum(widths) < width - 13:
            widths.append(int(rnd.integers(9, 14)))
        widths.append(width - sum(widths))
        x = offset
        for w in widths:
            shade = stone if rnd.random() < 0.7 else stone_b
            for dx in range(w - 1):  # the last column is the mortar joint
                cx = (x + dx) % width
                for dy in range(row_h):
                    y = row_top + dy
                    if y >= height:
                        continue
                    corner = dx in (0, w - 2) and dy in (0, row_h - 1)
                    if corner:
                        continue  # rounded corners
                    c = light if dy == 0 else shadow if dy == row_h - 1 else shade
                    tile[y, cx, :3] = c
            x += w
        row_top += row_h + 1
        offset += widths[0] // 2 + 3
    return tile


def props():
    sprites = {}
    for top, bottom, items in PROP_ROWS:
        for name, x0, x1 in items:
            sprites[name] = sprite("props.jpg", (x0, top, x1, bottom))
    # The lamp was drawn with a glow around it. The game adds its own glow at
    # night, so remove the drawn one: keep the post's own column, then eat away
    # any orange that is open to the outside (the lantern glass is enclosed).
    lamp = sprites["lamp"]
    mid = lamp.shape[1] // 2
    lamp = lamp[:, mid - 6 : mid + 6].copy()
    r, g, b = (lamp[..., i].astype(int) for i in range(3))
    orange = (r > 170) & (g < 150) & (b < 110)
    outside = np.pad(lamp[..., 3] == 0, 1, constant_values=True)
    reach = ndimage.binary_propagation(outside, mask=outside | np.pad(orange, 1))[1:-1, 1:-1]
    lamp[reach] = 0
    labels, n = ndimage.label(lamp[..., 3] > 0)
    post = 1 + np.argmax(ndimage.sum(lamp[..., 3] > 0, labels, range(1, n + 1)))
    lamp[labels != post] = 0
    ys, xs = np.where(lamp[..., 3] > 0)
    sprites["lamp"] = lamp[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]

    sprites["crates"] = crate_stack(sprites["crates"])

    for name, box in TILES.items():
        t = sprite("props.jpg", box)[3:-3, 3:-3]  # trim the outline
        # mirror sideways only: the ground strip is shorter than one tile, so it never repeats downwards
        sprites[name] = np.concatenate([t, t[:, ::-1]], axis=1)
    sprites["tile_street"] = paving(sprites["tile_stone"])
    pack_atlas(sprites, "props")
    bat = sprites["battery"]
    side = max(bat.shape[:2]) + 2
    icon = np.roll(place(bat, side, side), -((side - bat.shape[0]) // 2), axis=0)
    Image.fromarray(icon).resize((side * 2, side * 2), Image.NEAREST).save(ROOT / "public" / "favicon.png", optimize=True)


# --- coming-soon hoardings -----------------------------------------------------------
# For the buildings still waiting for a project: an A-frame sign, a barrier, a
# cone and a run of scaffolding. Boxes in source-picture pixels.
HOARDINGS = {
    "sign": (36, 510, 292, 742),
    "barrier": (316, 528, 640, 742),
    "cone": (662, 608, 792, 742),
    "scaffold": (800, 36, 1345, 742),
}


def hoardings():
    pack_atlas({name: sprite("hoardings.png", box) for name, box in HOARDINGS.items()}, "hoardings")


# --- the street cat and the rooftop telescope --------------------------------------
# critters.png is drawn larger than the street's scale (the cat as tall as the
# scientist), so after sampling at its own pixel size each sprite is reduced by
# a whole factor: every k x k block of art pixels becomes one pixel, opaque if
# most of the block is, in the block's commonest colour, except that a block
# with a good share of dark outline stays outline, so silhouettes hold. Blocks
# are counted from the bottom right (the cat faces right), so the walk frames
# share one grid and the cat's head and feet don't jitter. Agreed with the
# artist: still pixel-perfect, just coarser.
# (name, factor), in the order the shapes stand on the sheet, left to right, top row first.
CRITTERS = [("cat_sit", 2), ("cat_walk0", 2), ("cat_walk1", 2), ("cat_walk2", 2), ("cat_walk3", 2), ("telescope", 2)]


def reduce_blocks(a, k, dark=60):
    h, w = a.shape[:2]
    H, W = -(-h // k) * k, -(-w // k) * k
    pad = np.zeros((H, W, 4), np.uint8)
    pad[H - h :, W - w :] = a
    out = np.zeros((H // k, W // k, 4), np.uint8)
    for by in range(H // k):
        for bx in range(W // k):
            blk = pad[by * k : (by + 1) * k, bx * k : (bx + 1) * k].reshape(-1, 4)
            opaque = blk[blk[:, 3] > 0]
            if len(opaque) * 2 < k * k:
                continue
            lum = opaque[:, :3].astype(int).sum(1) / 3
            outline = opaque[lum < dark]
            pick = outline if len(outline) * 3 >= len(opaque) else opaque
            colours, counts = np.unique(pick[:, :3], axis=0, return_counts=True)
            out[by, bx, :3] = colours[counts.argmax()]
            out[by, bx, 3] = 255
    return out


def critters():
    img, _ = native("critters.png")
    labels, _ = ndimage.label(img[..., 3] > 0)
    shapes = [s for s in ndimage.find_objects(labels) if (s[0].stop - s[0].start) * (s[1].stop - s[1].start) > 60]
    # top row (the cats) left to right, then the telescope below
    shapes.sort(key=lambda s: (s[0].start > img.shape[0] // 3, s[1].start))
    assert len(shapes) == len(CRITTERS), f"expected {len(CRITTERS)} shapes, found {len(shapes)}"
    sprites = {}
    for (name, k), s in zip(CRITTERS, shapes):
        part = img[s].copy()
        part[labels[s] == 0] = 0  # only this shape
        sprites[name] = reduce_blocks(part, k)
    pack_atlas(sprites, "critters")


# --- wind turbines -----------------------------------------------------------------
# name: (box of the tower, box of the rotor) in the source picture.
TURBINE_PARTS = {
    "large": ((60, 100, 175, 500), (185, 140, 450, 372)),
    "medium": ((486, 180, 578, 468), (595, 212, 762, 364)),
    "small": ((806, 244, 874, 396), (886, 252, 986, 348)),
}
ROTOR_FRAMES = 12  # the rotor looks the same every 120 degrees, so 12 frames is 10 degrees each
DAY_TURBINE = [(0.0, (92, 108, 122)), (0.35, (168, 182, 192)), (0.7, (222, 230, 236)), (1.0, (250, 252, 252))]


def scale2x(img):
    """EPX/Scale2x: double a pixel-art image, keeping diagonal lines clean."""
    h, w = img.shape[:2]
    p = np.pad(img, ((1, 1), (1, 1), (0, 0)), mode="edge")
    c = p[1:-1, 1:-1]
    a, b, d, e = p[:-2, 1:-1], p[1:-1, 2:], p[1:-1, :-2], p[2:, 1:-1]  # up, right, left, down
    eq = lambda x, y: (x == y).all(axis=2)
    out = np.zeros((h * 2, w * 2, img.shape[2]), dtype=img.dtype)
    cond = ~eq(a, e) & ~eq(d, b)
    out[0::2, 0::2] = np.where((cond & eq(d, a))[..., None], a, c)
    out[0::2, 1::2] = np.where((cond & eq(a, b))[..., None], b, c)
    out[1::2, 0::2] = np.where((cond & eq(e, d))[..., None], d, c)
    out[1::2, 1::2] = np.where((cond & eq(b, e))[..., None], e, c)
    return out


def rotate_pixel_art(img, angle, centre):
    """Rotate pixel art without blurring it (the RotSprite method): enlarge 8x
    with Scale2x, rotate with nearest-neighbour sampling, then shrink back by
    taking the commonest colour in each 8x8 block."""
    big = scale2x(scale2x(scale2x(img)))
    k = 8
    cx, cy = (centre[0] + 0.5) * k, (centre[1] + 0.5) * k
    rot = np.array(Image.fromarray(big).rotate(angle, resample=Image.NEAREST, center=(cx, cy)))
    h, w = img.shape[:2]
    blocks = rot.reshape(h, k, w, k, 4).transpose(0, 2, 1, 3, 4).reshape(h, w, k * k, 4)
    out = np.zeros((h, w, 4), dtype=np.uint8)
    for y in range(h):
        for x in range(w):
            cell = blocks[y, x]
            solid = cell[cell[:, 3] > 0]
            if len(solid) * 2 < k * k:
                continue
            cols, counts = np.unique(solid[:, :3], axis=0, return_counts=True)
            out[y, x, :3] = cols[counts.argmax()]
            out[y, x, 3] = 255
    return out


def turbines():
    frames = {}
    rig = {}
    for size, (tower_box, rotor_box) in TURBINE_PARTS.items():
        tower = sprite("turbines.png", tower_box)
        rotor = sprite("turbines.png", rotor_box)

        # Red lights drawn on the nacelle: note where, then paint them over in
        # the nacelle colour (the game draws its own, blinking).
        r, g, b = (tower[..., i].astype(int) for i in range(3))
        warm = (tower[..., 3] > 0) & (r > b + 60) & (r > 120)
        lab, nb = ndimage.label(warm, np.ones((3, 3)))
        beacons = [(int(round(np.where(lab == i)[1].mean())), int(round(np.where(lab == i)[0].mean())))
                   for i in range(1, nb + 1)]
        if warm.any():
            nacelle = np.unique(tower[: 12][(tower[:12, :, 3] > 0) & ~warm[:12]][:, :3], axis=0, return_counts=True)
            tower[warm, :3] = nacelle[0][nacelle[1].argmax()]
        th, tw = tower.shape[:2]
        solid = tower[..., 3] > 0
        top_rows = solid[: max(4, th // 12)]
        top = int(np.where(solid.any(axis=1))[0][0])
        nose_x = int(np.where(top_rows.any(axis=0))[0].max())
        rows = np.where(solid[:, nose_x])[0]
        nose_y = int(rows[rows < th // 6].mean())
        if not beacons:  # one light on the roof of the nacelle
            beacons = [(int(np.where(solid[top])[0].mean()), top - 1)]

        # Rotor hub: the middle of the blades. Pad to a square around it so it
        # can turn without being clipped.
        ys, xs = np.where(rotor[..., 3] > 0)
        hub = (int(round(xs.mean())), int(round(ys.mean())))
        radius = int(np.ceil(np.sqrt(((xs - hub[0]) ** 2 + (ys - hub[1]) ** 2).max()))) + 1
        side = radius * 2 + 1
        square = np.zeros((side, side, 4), dtype=np.uint8)
        oy, ox = radius - hub[1], radius - hub[0]
        square[oy : oy + rotor.shape[0], ox : ox + rotor.shape[1]] = rotor

        frames[f"tower_{size}"] = tower
        frames[f"tower_{size}_day"] = gradient_map(tower, DAY_TURBINE)
        for i in range(ROTOR_FRAMES):
            f = square if i == 0 else rotate_pixel_art(square, -i * 120 / ROTOR_FRAMES, (radius, radius))
            clean(f)
            frames[f"rotor_{size}_{i}"] = f
            frames[f"rotor_{size}_day_{i}"] = gradient_map(f, DAY_TURBINE)

        # all positions relative to the bottom centre of the tower
        bx = tw / 2
        rig[size] = {
            "hub": [round(nose_x - bx), nose_y - th],
            "beacons": [[round(x - bx), y - th] for x, y in beacons],
            "height": th,
        }
    pack_atlas(frames, "turbines")
    rig["frames"] = ROTOR_FRAMES
    rig["painted"] = [{"x": hx, "y": hy, "size": size} for hx, hy, *_, size in PAINTED_ROTORS]
    (OUT / "turbine_rig.json").write_text(json.dumps(rig, indent=1))
    print("turbine rig", rig)


# --- characters ---------------------------------------------------------------
# Boxes in the source sheet, in the order the frames are written.
CHARACTER_BOXES = [
    ("coat", (129, 40, 354, 465)),
    ("walk0", (119, 490, 375, 926)),
    ("walk1", (548, 490, 772, 926)),
    ("walk2", (956, 490, 1212, 926)),
    ("walk3", (1364, 490, 1631, 926)),
    ("jump_up", (1771, 490, 2050, 926)),
    ("jump_down", (2179, 490, 2468, 926)),
    ("vest", (558, 40, 783, 465)),
    ("hoodie", (956, 40, 1180, 465)),
    ("npc_scientist", (130, 985, 386, 1388)),
    ("npc_technician", (516, 985, 815, 1388)),
    ("npc_delivery", (956, 985, 1234, 1388)),
]
# Frame numbers in character.png (mirrored in src/config.js).
CHARACTER_FRAMES = ["idle0", "idle1", "walk0", "walk1", "walk2", "walk3", "jump_up", "jump_down",
                    "vest", "hoodie", "npc_scientist", "npc_technician", "npc_delivery",
                    "npc_scientist_b", "npc_technician_b", "npc_delivery_b", "walk_pass"]
FRAME = 48


def character():
    cells = {}
    for name, box in CHARACTER_BOXES:
        spr = sprite("characters.jpg", box)
        # line frames up on the head, not the outline, so coat tails and held
        # tools do not make the body wobble between frames
        head = spr[: spr.shape[0] // 3, :, 3] > 0
        cx = int(round(np.where(head.any(axis=0))[0].mean()))
        frame = np.zeros((FRAME, FRAME, 4), dtype=np.uint8)
        x = int(np.clip(FRAME // 2 - cx, 0, FRAME - spr.shape[1]))
        frame[FRAME - spr.shape[0] :, x : x + spr.shape[1]] = spr
        cells[name] = frame

    # second idle frames: everything above the legs sinks one pixel (breathing)
    def breathe(frame):
        height = int((frame[..., 3] > 0).any(axis=1).sum())
        legs = round(height * 0.28)
        out = frame.copy()
        out[1 : FRAME - legs] = frame[: FRAME - legs - 1]
        out[0] = 0
        return out

    cells["idle0"], cells["idle1"] = cells["coat"], breathe(cells["coat"])

    # The walk cycle is stride (walk0), passing, stride (walk2), passing. The
    # passing pose is walk1 with the body lifted a pixel, the high point of a
    # step. (walk3 in the sheet is drawn in a different style, so it is left
    # out of the cycle.)
    def lift(frame):
        height = int((frame[..., 3] > 0).any(axis=1).sum())
        legs = round(height * 0.28)
        out = frame.copy()
        out[: FRAME - legs - 1] = frame[1 : FRAME - legs]
        out[FRAME - legs - 1] = frame[FRAME - legs]  # stretch the hip row, so no gap opens
        return out

    cells["walk_pass"] = lift(cells["walk1"])
    for npc in ("npc_scientist", "npc_technician", "npc_delivery"):
        cells[npc + "_b"] = breathe(cells[npc])

    save(np.concatenate([cells[n] for n in CHARACTER_FRAMES], axis=1), "character.png")


# --- background ---------------------------------------------------------------
SKY_ROWS = 66  # the flat horizon line in the background picture

# Daylight colours for the night-time layers, picked by brightness: (position 0-1, colour).
# The hills use two ramps, hazy blue for the far ridges at the top of the picture
# and green for the near ones lower down, blended by row.
DAY_FAR = [(0.0, (56, 84, 116)), (0.35, (104, 156, 200)), (0.6, (152, 198, 228)),
           (0.85, (208, 232, 242)), (1.0, (246, 250, 250))]
DAY_HILLS = [(0.0, (38, 70, 66)), (0.3, (62, 122, 92)), (0.55, (104, 170, 112)),
             (0.75, (150, 205, 150)), (0.9, (196, 228, 214)), (1.0, (244, 248, 244))]
DAY_CITY = [(0.0, (44, 84, 70)), (0.5, (70, 110, 96)), (1.0, (214, 226, 220))]


def gradient_map(rgba, stops):
    """Recolour by brightness: darkest pixel takes the first stop, brightest the last."""
    lum = rgba[..., :3].astype(float) @ np.array([0.299, 0.587, 0.114])
    solid = rgba[..., 3] > 0
    lo, hi = lum[solid].min(), lum[solid].max()
    t = np.clip((lum - lo) / max(hi - lo, 1), 0, 1)
    pos = [s[0] for s in stops]
    out = rgba.copy()
    for c in range(3):
        out[..., c] = np.interp(t, pos, [s[1][c] for s in stops]).round().astype(np.uint8)
    out[~solid] = 0
    return out


def split_lights(layer, beacons=False):
    """Remove warm lights from a layer (in place) and return them as overlays.

    Each light is painted over with the most common colour around it, so the
    layer underneath shows the window or nacelle switched off."""
    rgb = layer[..., :3].astype(int)
    warm = (layer[..., 3] > 0) & (rgb[..., 0] > rgb[..., 2] + 60) & (rgb[..., 0] > 120)
    labels, n = ndimage.label(warm, np.ones((3, 3)))
    lights = np.zeros_like(layer)
    marks = np.zeros_like(layer)
    near = ndimage.binary_dilation(warm, iterations=1) & ~warm
    for i, sl in enumerate(ndimage.find_objects(labels), start=1):
        blob = labels[sl] == i
        # a beacon is 3+ pixels with no other light within 6 pixels
        y0, y1 = max(sl[0].start - 6, 0), sl[0].stop + 6
        x0, x1 = max(sl[1].start - 6, 0), sl[1].stop + 6
        alone = (labels[y0:y1, x0:x1] > 0).sum() == blob.sum()
        target = marks if beacons and blob.sum() >= 3 and alone else lights
        target[sl][blob] = layer[sl][blob]
        # unlit colour: the commonest non-light colour touching the blob
        ring = ndimage.binary_dilation(labels == i, iterations=1) & near
        cols, counts = np.unique(layer[ring][:, :3], axis=0, return_counts=True)
        if len(cols):
            layer[sl][blob, :3] = cols[counts.argmax()]
    return lights, marks


# The rotors painted into the hills, measured on the tiled layer (x from the left
# of bg_hills.png): hub x, hub y, blade reach, the angle of each blade (degrees
# counter-clockwise from pointing right; painted blades are not always evenly
# spaced), tower left and right edge, and which
# rotor from turbines.png replaces it. The painted towers and nacelles stay;
# only the blades are painted out, and the game turns a rotor on each hub.
PAINTED_ROTORS = [
    (25, 58, 31, (93, 213, 333), 19, 30, "large"),
    (67, 59, 21, (14, 134, 254), 65, 75, "medium"),
    (117, 49, 21, (91, 211, 331), 113, 124, "medium"),
    (212, 40, 20, (90, 228, 330), 210, 221, "medium"),
    (284, 19, 20, (131, 238, 351), 280, 289, "medium"),
    (326, 24, 22, (95, 215, 335), 323, 332, "medium"),
    (364, 25, 21, (96, 216, 336), 361, 370, "medium"),
]
TILE_CROP = 26  # the tiled layers start this many pixels into the picture (see tile())


def erase_painted_blades(layer):
    """Paint the hills back over the painted blades, in place.

    Each blade is a thin strip from the hub. Where a strip crosses the tower,
    the tower is continued down from above; where it crosses a ridge line, the
    line is carried straight across; anything else takes the commonest colour
    around it, filling from the edges in."""
    h, w = layer.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w]
    mask = np.zeros((h, w), bool)
    tower = np.zeros((h, w), bool)
    lum0 = layer[..., :3].astype(int) @ np.array([3, 6, 1])

    def thin_score(hx, hy, reach, deg):
        """Share of points along a ray that look like a thin stroke."""
        t = np.radians(deg)
        dx, dy = np.cos(t), -np.sin(t)
        hit = n = 0
        for r in np.arange(5, reach - 1, 0.7):
            x, y = hx + dx * r, hy + dy * r
            pts = [(x, y), (x - dy * 3, y + dx * 3), (x + dy * 3, y - dx * 3)]
            if not all(0 <= round(px) < w and 0 <= round(py) < h for px, py in pts):
                continue
            c, a, b = (lum0[int(round(py)), int(round(px))] for px, py in pts)
            n += 1
            hit += abs(c - a) > 40 and abs(c - b) > 40
        return hit / max(n, 1)

    for hx, hy, reach, angles, x0, x1, _ in PAINTED_ROTORS:
        hx, x0, x1 = hx + TILE_CROP, x0 + TILE_CROP, x1 + TILE_CROP
        thick = 5.0 if reach > 25 else 3.6
        mask |= (xx - hx) ** 2 + (yy - hy) ** 2 <= 9  # the hub
        for guess in angles:
            best = max(range(guess - 4, guess + 5), key=lambda d: thin_score(hx, hy, reach, d))
            t = np.radians(best)
            dx, dy = np.cos(t), -np.sin(t)
            along = (xx - hx) * dx + (yy - hy) * dy
            across = np.abs(-(xx - hx) * dy + (yy - hy) * dx)
            taper = thick * (1 - 0.3 * np.clip(along / reach, 0, 1))  # blades narrow to the tip
            mask |= (along >= 0) & (along <= reach + 2.5) & (across <= taper)
        tower |= (xx >= x0) & (xx <= x1) & (yy > hy + 3)

    rgb = layer[..., :3].astype(int)
    lum = rgb @ np.array([3, 6, 1])

    # 1. the tower: copy each column down from just above... or up from below
    for y, x in sorted(zip(*np.where(mask & tower))):
        below = np.where(~mask[y:, x])[0]
        if len(below):
            layer[y, x, :3] = layer[y + below[0], x, :3]
            mask[y, x] = False

    # 2. ridge lines crossing a blade: join where they go in and come out
    ridge = (lum < 300) & ~mask
    labels, n = ndimage.label(mask)
    for i in range(1, n + 1):
        region = labels == i
        touch = ndimage.binary_dilation(region, np.ones((3, 3))) & ridge
        ys, xs = np.where(touch)
        if len(xs) < 2:
            continue
        # pair touching ridge pixels on opposite sides of the strip that lie on one line
        pts = sorted(zip(xs, ys))
        for (ax, ay), (bx, by) in zip(pts, pts[1:]):
            if bx - ax < 2 or abs(by - ay) > 3:
                continue
            steps = bx - ax
            for k in range(1, steps):
                x = ax + k
                y = int(round(ay + (by - ay) * k / steps))
                if mask[y, x] and region[y, x]:
                    layer[y, x, :3] = layer[ay, ax, :3]
                    mask[y, x] = False

    # 3. the rest: grow inwards from the edges, a ring at a time
    filled = mask.copy()
    known = ~mask
    while not known.all():
        ring = ndimage.binary_dilation(known) & ~known
        for y, x in zip(*np.where(ring)):
            y0, y1, x0, x1 = max(y - 1, 0), min(y + 2, h), max(x - 1, 0), min(x + 2, w)
            nb = layer[y0:y1, x0:x1][known[y0:y1, x0:x1]][:, :3]
            nb_lum = nb.astype(int) @ np.array([3, 6, 1])
            pick = nb[nb_lum >= 300] if (nb_lum >= 300).any() else nb  # do not smear outlines
            cols, counts = np.unique(pick, axis=0, return_counts=True)
            layer[y, x, :3] = cols[counts.argmax()]
        known |= ring

    # 4. growing in rings leaves stair-steps where two colours meet: settle
    # each filled pixel to the commonest colour around it, twice
    for _ in range(2):
        snapshot = layer.copy()
        for y, x in zip(*np.where(filled)):
            y0, y1, x0, x1 = max(y - 1, 0), min(y + 2, h), max(x - 1, 0), min(x + 2, w)
            nb = snapshot[y0:y1, x0:x1, :3].reshape(-1, 3)
            nb_lum = nb.astype(int) @ np.array([3, 6, 1])
            if (snapshot[y, x, :3].astype(int) @ np.array([3, 6, 1])) < 300:
                continue  # keep the outlines drawn in step 2
            pick = nb[nb_lum >= 300]
            cols, counts = np.unique(pick, axis=0, return_counts=True)
            layer[y, x, :3] = cols[counts.argmax()]


def background():
    from scipy import ndimage

    full, _ = native("background.jpg")
    full = full.copy()
    if full.shape[0] < 270:  # the picture is 268 art pixels tall: repeat the bottom row
        full = np.concatenate([full, np.repeat(full[-1:], 270 - full.shape[0], axis=0)], axis=0)

    # Mirror-tile so the left and right edges always match when it repeats.
    # The turbines cut off by the picture's edges are trimmed away first, or
    # each would meet its own reflection and look like a two-masted turbine.
    def tile(a):
        a = a[:, TILE_CROP:452]
        return np.concatenate([a, a[:, ::-1]], axis=1)

    sky = full[:SKY_ROWS].copy()
    hills = full[SKY_ROWS:].copy()
    erase_painted_blades(hills)

    # The moon: the bright shape in the upper-left of the sky.
    region = sky[10:50, 55:110]
    bright = region[..., :3].astype(int).sum(axis=2) > sky[2, 2, :3].astype(int).sum() + 90
    labels, n = ndimage.label(bright)
    biggest = 1 + np.argmax(ndimage.sum(bright, labels, range(1, n + 1)))
    ys, xs = np.where(labels == biggest)
    moon = region[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1].copy()
    moon[labels[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1] != biggest] = 0
    save(moon, "moon.png")
    # The near skyline is the solid dark mass that touches the bottom edge.
    rgb = hills[..., :3].astype(int)
    dark = np.abs(rgb - rgb[-1, 0]).sum(axis=2) < 40
    solid = ndimage.binary_opening(dark, np.ones((3, 3)))  # drop 1px outlines (turbine towers)
    labels, _ = ndimage.label(solid)
    ground = np.isin(labels, np.unique(labels[-1][labels[-1] > 0]))
    near = ndimage.binary_dilation(ground, iterations=2) & dark
    # close up the lit windows and gaps inside the buildings
    near = ndimage.binary_fill_holes(ndimage.binary_closing(near, np.ones((3, 3)), border_value=1))

    city = np.zeros_like(hills)
    city[near] = hills[near]

    # Paint over the gap the skyline leaves behind with whatever sits above it.
    # (also catches building tops the mask missed, but not 1px turbine outlines)
    gap = ndimage.binary_dilation(near, iterations=3)
    wide = ndimage.binary_opening(dark, np.ones((1, 2))) | gap
    labels, _ = ndimage.label(wide)
    gap = np.isin(labels, np.unique(labels[gap]))
    gap = ndimage.binary_dilation(gap, iterations=2)
    tops = {x: np.where(gap[:, x])[0].min() for x in range(480) if gap[:, x].any()}
    above = np.array([hills[max(t - 1, 0), x, :3] for x, t in tops.items()])
    colours, counts = np.unique(above, axis=0, return_counts=True)
    hill = colours[counts.argmax()]  # the usual hill colour behind the skyline
    for x, top in tops.items():
        px = hills[max(top - 1, 0), x, :3]
        # darker than the hill means a turbine tower: carry it down; otherwise flat hill
        hills[top:, x, :3] = px if int(px.sum()) < int(hill.sum()) - 10 else hill

    # Lift the lights out of both layers: the game draws them on top and
    # switches them on and off. Turbine aviation lights are the larger blobs
    # standing apart from everything else; the rest are windows.
    hills_lights, beacons = split_lights(hills, beacons=True)
    city_lights, _ = split_lights(city)
    save(tile(hills_lights), "bg_hills_lights.png")
    save(tile(beacons), "bg_beacons.png")
    save(tile(city_lights), "bg_city_lights.png")

    save(tile(hills), "bg_hills.png")
    save(tile(city), "bg_city.png")
    far, near_ramp = gradient_map(hills, DAY_FAR).astype(float), gradient_map(hills, DAY_HILLS).astype(float)
    w = np.clip((np.arange(hills.shape[0]) - 20) / 90, 0, 1)[:, None, None]
    hills_day = (far * (1 - w) + near_ramp * w).round().astype(np.uint8)
    # keep the flat look: snap the blend to bands of eight rows
    for y0 in range(0, hills.shape[0], 8):
        wb = np.clip((y0 - 20) / 90, 0, 1)
        hills_day[y0 : y0 + 8] = (far[y0 : y0 + 8] * (1 - wb) + near_ramp[y0 : y0 + 8] * wb).round().astype(np.uint8)
    save(tile(hills_day), "bg_hills_day.png")
    print("horizon colours (for HORIZON in src/config.js): night #%02x%02x%02x  day #%02x%02x%02x"
          % (*hills[0, 0, :3], *hills_day[0, 0, :3]))
    save(tile(gradient_map(city, DAY_CITY)), "bg_city_day.png")


# The book sheet (art-src/books.png) is on the characters' grid: 240 art pixels
# across. Boxes are in source-picture pixels.
BOOK_SPRITES = {
    "closed": (25, 22, 92, 100),       # small closed book: the door marker before a visit
    "open": (114, 24, 232, 100),       # small open book: the marker once visited
    "cover": (10, 122, 250, 425),      # the closed book that swings open
    "spread": (260, 18, 505, 175),     # open and flat
    "turn1": (767, 0, 1012, 178),      # the right page lifting
    "turn2": (260, 182, 505, 362),     # ... rising
    "turn3": (515, 178, 760, 362),     # ... over the spine
    "paper": (612, 380, 787, 555),     # one parchment page
}


def books():
    out = OUT / "book"
    out.mkdir(exist_ok=True)
    meta = {}
    for key, box in BOOK_SPRITES.items():
        spr = sprite("books.png", box)
        Image.fromarray(spr).save(out / f"{key}.png", optimize=True)
        meta[key] = {"w": spr.shape[1], "h": spr.shape[0]}
        print(f"book/{key}.png  {spr.shape[1]}x{spr.shape[0]}")
    (out / "book.json").write_text(json.dumps(meta, indent=1) + "\n")


# The street people: two sheets on a 200 grid, read at one pixel per art pixel
# and drawn at 1x, exactly as drawn. Each row is one animation, its frames in
# equal columns. Rows: (sheet, y0, y1, columns, name, frames used, anchor). The
# anchor is what holds still between frames: "head" for people who walk,
# "base" for people with a desk, bench, valve or bike, "rail" for the ladder
# (its right-hand rail, so the ladder stays put while he climbs).
BOXED3 = [(212, 232, 836, 880), (978, 232, 1602, 880), (1745, 232, 2368, 880)]

NPC_ROWS = [
    ("npcs_a.png", 30, 246, 6, "elder", 4, "base"),
    ("npcs_a.png", 270, 498, 6, "valve", 6, "base"),
    ("npcs_a.png", 521, 753, 4, "laptop", 4, "base"),
    ("npcs_a.png", 772, 1009, 8, "vest", 8, "head"),
    ("npcs_b.png", 35, 226, 6, "trolley", 6, "base"),
    ("ladder.jpg", 0, 338, 10, "ladder", 10, "rail"),
    ("npcs_b.png", 542, 738, 4, "bench", 4, "base"),
    ("npcs_b.png", 768, 1014, 4, "bike", 4, "base"),
    # idle, walk, and their own action (pointing, serving, on the laptop); each
    # frame is drawn inside a dark box, so the boxes are given just inside it
    ("npc_guide.jpg", 0, 0, 3, "guide", 3, "base", BOXED3),
    ("npc_barista.jpg", 0, 0, 3, "barista", 3, "base", BOXED3),
    ("npc_dev.jpg", 0, 0, 3, "dev", 3, "base", BOXED3),
]


def row_boxes(sheet, y0, y1, cols):
    """Frame boxes in one row of a sheet. Frames can be wider than an equal
    column (a valve wheel, a trolley), so each separate shape in the row goes
    to the column its middle falls in, and a frame's box is its shapes' extent."""
    src = np.asarray(Image.open(SRC / sheet).convert("RGB"), dtype=int)[y0:y1]
    width = src.shape[1]
    solid = ~((src[..., 0] > 170) & (src[..., 2] > 170) & (src[..., 1] < 110))
    solid = ndimage.binary_opening(solid, iterations=2)
    labels, n = ndimage.label(ndimage.binary_closing(solid, iterations=2))
    boxes = [[width, y1, 0, y0] for _ in range(cols)]
    for sl in ndimage.find_objects(labels):
        ys, xs = sl
        if (ys.stop - ys.start) * (xs.stop - xs.start) < 30:
            continue
        col = min(cols - 1, int((xs.start + xs.stop) / 2 / (width / cols)))
        b = boxes[col]
        b[0], b[2] = min(b[0], xs.start), max(b[2], xs.stop)
        b[1], b[3] = min(b[1], y0 + ys.start), max(b[3], y0 + ys.stop)
    return [tuple(b) for b in boxes if b[2] > b[0]]


def sprite_masked(sheet, box):
    """A sprite cut by its box, keeping only shapes that are mostly inside the
    box: bits of a neighbouring frame poking in at the sides are dropped."""
    spr = sprite(sheet, box)
    labels, n = ndimage.label(spr[..., 3] > 0, np.ones((3, 3)))
    if n > 1:
        sizes = ndimage.sum(np.ones(labels.shape), labels, range(1, n + 1))
        for i, (sl, size) in enumerate(zip(ndimage.find_objects(labels), sizes), start=1):
            at_side = sl[1].start == 0 or sl[1].stop == spr.shape[1]
            if at_side and size < 0.06 * sizes.max():
                spr[labels == i] = 0
    ys, xs = np.where(spr[..., 3] > 0)
    return spr[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def align_frames(frames, ground=True, reach=3, region=1.0):
    """Line every frame up with the first: try each small shift and keep the one
    where the most pixels agree (both drawn, similar colour). Each frame was
    sampled from the sheet on its own, so they can sit a pixel apart, which
    makes a still desk or a standing body jitter. With ground, frames only move
    sideways, so feet and furniture stay on the pavement."""
    m = reach
    h = max(f.shape[0] for f in frames)
    w = max(f.shape[1] for f in frames)
    pad = lambda f: np.pad(f, ((m + h - f.shape[0], m), (m, m + w - f.shape[1]), (0, 0)))
    ref = pad(frames[0]).astype(int)
    out = [ref.astype(np.uint8)]
    # compare only the lowest share of the frame (region): for someone at a desk
    # or on a bench, the furniture and legs, which should not move at all. A
    # negative region compares the top share instead (the top of the ladder and
    # its junction box, above where the climber reaches)
    rows = slice(int(ref.shape[0] * (1 - region)), None) if region > 0 else slice(0, int(ref.shape[0] * -region))
    for f in frames[1:]:
        f = pad(f)
        best, best_shift = None, (0, 0)
        for dy in [0] if ground else range(-m, m + 1):
            for dx in range(-m, m + 1):
                g = np.roll(np.roll(f, dy, axis=0), dx, axis=1).astype(int)
                g, r = g[rows], ref[rows]
                both = (g[..., 3] > 0) & (r[..., 3] > 0)
                near = both & (np.abs(g[..., :3] - r[..., :3]).sum(axis=2) < 90)
                score = near.sum() - ((g[..., 3] > 0) != (r[..., 3] > 0)).sum()
                if best is None or score > best:
                    best, best_shift = score, (dy, dx)
        out.append(np.roll(np.roll(f, best_shift[0], axis=0), best_shift[1], axis=1))
    return out



# --- the ladder worker, in two layers -------------------------------------------
# His sheet draws the ladder, conduit and junction box again in every frame, a
# little differently each time, and its rungs fall unevenly on the pixel grid.
# Played in sequence, the scenery wobbled. So the scenery is drawn once, from one
# frame: the ladder rebuilt by repeating one of its own drawn rung sections at a
# fixed spacing, the conduit and box as that frame draws them. Each frame's
# worker (whole, outline included, exactly as drawn) is laid over it. Nothing is
# recoloured or resized.

def worker_core(f):
    """Pixels that can only be the worker: hat, skin, overalls, belt, boots, tool glints, sparks."""
    r, g, b, a = (f[..., i].astype(int) for i in range(4))
    solid = a > 0
    orange = (r > 170) & (g > 70) & (b < 110) & (r > g + 40)          # hat, sparks
    skin = (r > 170) & (g > 110) & (b > 70) & (r > g) & (g > b) & (r - b > 50)
    blue = (b > r + 70) & (b > g + 15)                                   # overalls (the ladder is greyer)
    brown = (r > g) & (g >= b) & (r < 150) & (r > 50) & (r - b > 25)     # belt, boots, pouch
    return solid & (orange | skin | blue | brown)

def worker_mask(f):
    core = worker_core(f)
    core = ndimage.binary_closing(core, np.ones((3, 3)))
    # keep only sizeable blobs (stray specks of a matching colour on the ladder are not him)
    lab, n = ndimage.label(core, np.ones((3, 3)))
    if n:
        sizes = ndimage.sum(np.ones(lab.shape), lab, range(1, n + 1))
        main = lab == (int(np.argmax(sizes)) + 1)          # the worker himself
        near = ndimage.binary_dilation(main, np.ones((9, 9)))  # his tool, sparks
        keep = main.copy()
        for i, sl in enumerate(ndimage.find_objects(lab), start=1):
            comp = lab == i
            hgt, wid = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
            rail_like = wid <= 2 and hgt >= 4                   # a strip of ladder rail
            if not rail_like and (comp & near).any():
                keep |= comp
        core = keep
    # his outline and the dark parts of him: dark pixels touching the core
    r, g, b = (f[..., i].astype(int) for i in range(3))
    dark = (f[..., 3] > 0) & (r + g + b < 200)
    ring = ndimage.binary_dilation(core, np.ones((3, 3))) & dark
    # small enclosed pieces inside him (shading, tool) belong to him
    body = ndimage.binary_fill_holes(core | ring) & ndimage.binary_dilation(core, np.ones((5, 5)))
    return body

def even_ladder(f, hidden):
    """The scenery layer from one frame: the ladder rebuilt by repeating one of
    its own drawn rung sections at a fixed spacing (straight rails, even rungs),
    and the conduit and box as drawn in that frame, continued straight down
    where the worker hides them."""
    h, w = f.shape[:2]
    solid = (f[..., 3] > 0) & ~hidden
    open_rows = ~hidden.any(axis=1)
    tall = np.where(solid[open_rows].mean(axis=0) > 0.85)[0]
    runs = np.split(tall, np.where(np.diff(tall) > 1)[0] + 1)
    rail_l, rail_r = runs[0], runs[1]
    lad = slice(rail_l[0], rail_r[-1] + 1)          # the ladder's columns
    inner = slice(rail_l[-1] + 1, rail_r[0])         # between its rails
    rung = np.array([open_rows[y] and solid[y, inner].mean() > 0.8 for y in range(h)])
    starts = [y for y in range(h) if rung[y] and (y == 0 or not rung[y - 1])]
    thick = {s: int(np.argmin(rung[s:]) ) for s in starts}
    gaps = np.diff(starts)
    period = int(np.round(np.median(gaps)))
    t_mode = int(np.median(list(thick.values())))
    # the first fully visible section whose rung has the usual thickness and spacing
    unit_at = next(s for s, n in zip(starts, gaps) if thick[s] == t_mode and n == period)
    unit = f[unit_at : unit_at + period, lad].copy()
    out = f.copy()
    out[hidden] = 0
    first = starts[0]
    # the ladder from its first rung down: the one section, repeated
    for y in range(first, h):
        out[y, lad] = unit[(y - first) % period]
    # the conduit and box columns (right of the ladder): as drawn; where the
    # worker hid them, the nearest visible row above continues straight down
    right = slice(rail_r[-1] + 1, w)
    for y in range(h):
        miss = hidden[y, right]
        if miss.any():
            yy = y - 1
            while yy >= 0 and hidden[yy, right][miss].any():
                yy -= 1
            seg = out[y, right]
            seg[miss] = out[max(yy, 0), right][miss]
            out[y, right] = seg
    return out, period, unit_at, t_mode


def worker_full(f, backdrop):
    """The whole worker: his colours, plus every dark, hair or shadow pixel
    within two pixels of them that is not simply the ladder behind him."""
    core = worker_mask(f)
    r, g, b, a = (f[..., i].astype(int) for i in range(4))
    solid = a > 0
    near = ndimage.binary_dilation(core, np.ones((5, 5)))
    darkish = solid & ((r + g + b < 260) | ((r > g) & (g >= b) & (r - b > 15)))
    same = solid & (backdrop[..., 3] > 0) & (np.abs(f[..., :3].astype(int) - backdrop[..., :3].astype(int)).sum(axis=2) < 30)
    m = core | (near & darkish & ~same)
    # fill pinholes inside him
    return ndimage.binary_fill_holes(m) & ndimage.binary_dilation(core, np.ones((5, 5)))


def layer_climber(frames, base=0):
    hidden = worker_mask(frames[base])
    backdrop, _, _, _ = even_ladder(frames[base], hidden)
    out = []
    for f in frames:
        m = worker_full(f, backdrop)
        o = backdrop.copy()
        o[m] = f[m]
        out.append(o)
    return out


def trim_together(frames):
    """Crop all frames to the area any of them uses, keeping them in register."""
    used = np.stack([f[..., 3] > 0 for f in frames]).any(axis=0)
    ys, xs = np.where(used)
    return [f[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1] for f in frames], xs.min()


def npcs():
    """Cut the street people's frames exactly as drawn. The only change to a
    frame is where it sits: frames are lined up on their anchor, then nudged
    by whole pixels so the part that should hold still (a desk, a bench, a
    ladder, a body) lands on the same pixels in every frame. No pixel of the
    art is recoloured, resized or mixed with another frame."""
    sprites, meta = {}, {}
    for sheet, y0, y1, cols, name, count, anchor, *given in NPC_ROWS:
        boxes = given[0] if given else row_boxes(sheet, y0, y1, cols)
        frames = [sprite_masked(sheet, box) for box in boxes[:count]]

        # where each frame's anchor sits, measured from the frame's left edge
        def anchor_x(spr):
            solid = spr[..., 3] > 0
            if anchor == "rail":
                # the middle of the ladder: halfway between its two rails, the
                # first two columns that run unbroken down the frame's upper
                # part (the conduit beside it is drawn less consistently)
                band = solid[int(spr.shape[0] * 0.06) : int(spr.shape[0] * 0.3)]
                tall = np.where(band.mean(axis=0) > 0.85)[0]
                runs = np.split(tall, np.where(np.diff(tall) > 1)[0] + 1)
                rails = [r.mean() for r in runs[:2]]
                return float(sum(rails) / len(rails))
            rows = solid[: max(1, spr.shape[0] // 3)] if anchor == "head" else solid[-max(1, spr.shape[0] // 4) :]
            xs = np.where(rows.any(axis=0))[0]
            return (xs.min() + xs.max()) / 2

        ax = [anchor_x(f) for f in frames]
        left = max(round(a) for a in ax)
        right = max(f.shape[1] - round(a) for f, a in zip(frames, ax))
        h = max(f.shape[0] for f in frames)
        placed = []
        for f, a in zip(frames, ax):
            out = np.zeros((h, left + right, 4), dtype=np.uint8)
            x = left - round(a)
            out[h - f.shape[0] :, x : x + f.shape[1]] = f
            placed.append(out)
        # whole-pixel nudges: furniture rows line up on their lowest 45% (desk,
        # stool, bench, bike, ladder foot), others on the whole figure; people
        # keep their feet on the pavement
        furniture = name in ("laptop", "bench", "valve", "bike")
        reach = 3
        region = 0.45 if furniture else 1.0
        if anchor != "rail":  # the ladder is already lined up exactly on its rails
            placed = align_frames(placed, ground=anchor != "head", reach=reach, region=region)
        else:
            placed = [np.pad(f, ((0, 0), (reach, reach), (0, 0))) for f in placed]
        if anchor == "rail":
            placed = layer_climber(placed)
        placed, x0 = trim_together(placed)
        left = left + reach - x0  # the anchor, in the trimmed frames
        for i, f in enumerate(placed):
            sprites[f"{name}{i}"] = f
        h, w = placed[0].shape[:2]
        meta[name] = {"frames": count, "w": int(w), "h": int(h), "anchor": int(left)}
        print(f"npc {name:8s} {count} frames  {w}x{h}")
    pack_atlas(sprites, "npcs", width=512)
    (OUT / "npcs_meta.json").write_text(json.dumps(meta, indent=1) + "\n")


# --- interface and equipment --------------------------------------------------
# Each sheet: (file, names of its pieces in reading order, cell grid drawn?,
# and optionally how near, in pixels, separate bits must be to count as one piece).
# Pieces are found as shapes; bits within a few pixels of each other (a bulb's
# rays, a mug's steam, the dot of a "?") belong to the same piece.
UI_SHEETS = [
    ("ui_bars.jpg", ["bar_frame", "screen", "check", "cell_teal", "cell_orange", "orb"], False),
    ("ui_title.jpg", ["title"], False),
    ("ui_tiles.jpg", ["tile_flask", "tile_battery", "tile_flame", "tile_snow",
                      "tile_chip", "tile_gear", "tile_wind", "tile_star"], False, 1),
    ("ui_touch.jpg", ["touch_left", "touch_right", "touch_up", "touch_action", "touch_right_down"], True),
    ("ui_keys.jpg", ["key_light", "key_dark", "arrow_down", "bubble_alert", "bubble_dots", "tap", "door_glow"], True),
    ("ui_icons.jpg", ["close", "home", "pause", "play", "sound_on", "sound_off",
                      "pin", "list", "settings", "link", "download", "help"], True),
    ("ui_panels.jpg", ["panel", "window", "bubble", "label"], True),
    ("ui_buttons.jpg", ["btn_blue", "btn_blue_hover", "btn_blue_down", "btn_blue_off",
                        "btn_orange", "btn_orange_hover", "btn_orange_down", "btn_orange_off"], False),
    ("items.jpg", ["hard_hat", "dish", "notebook", "tablet", "mug", "plant",
                   "trophy", "certificate", "globe", "toolbox", "bulb", "battery_cell"], True),
]


def merge_close(img, close=3.0):
    """Fold colours that look the same (closer than `close` in Lab, below what
    the eye can tell apart) into the most used of them, so flat areas are
    truly flat. In place."""
    solid = img[..., 3] > 0
    cols, counts = np.unique(img[solid][:, :3], axis=0, return_counts=True)
    order = np.argsort(-counts)
    cols, lab = cols[order], to_lab(cols[order])
    into = np.arange(len(cols))
    for i in range(len(cols)):
        for j in range(i):
            if into[j] == j and np.linalg.norm(lab[i] - lab[j]) < close:
                into[i] = j
                break
    lookup = {tuple(c): cols[into[k]] for k, c in enumerate(cols)}
    flat = img[solid]
    flat[:, :3] = np.array([lookup[tuple(c)] for c in flat[:, :3]])
    img[solid] = flat


def dark(img):
    return (img[..., 3] > 0) & (img[..., :3].astype(int).sum(axis=2) < 200)


def drop_lines(img):
    """Clear drawn cell-grid lines that objects may touch: any row or column
    that is dark for more than 60% of the sheet. In place."""
    d = dark(img)
    h, w = d.shape
    for y in np.where(d.mean(axis=1) > 0.6)[0]:
        img[y, d[y]] = 0
    d = dark(img)
    for x in np.where(d.mean(axis=0) > 0.6)[0]:
        img[d[:, x], x] = 0


def drop_ground_line(part):
    """The line drawn under an object (its patch of ground in the sheet): the
    bottom one or two rows when they are a dark run across nearly the whole
    width. Returns the part without them, trimmed."""
    for _ in range(2):
        row = part[-1]
        solid = row[..., 3] > 0
        if solid.sum() < 0.8 * part.shape[1] or row[solid][:, :3].astype(int).sum(axis=1).mean() > 260:
            break
        part = part[:-1]
    ys, xs = np.where(part[..., 3] > 0)
    return part[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]


def pieces(name, names, grid, join=2, ground=False):
    """...; with ground, rows are found by where pieces stand (their bottoms),
    as everything in a row stands on the same line however tall it is."""
    img, _ = native(name)
    img = img.copy()
    merge_close(img)
    if grid == "lines":
        drop_lines(img)
        grid = True
    solid = img[..., 3] > 0
    if grid:
        # the cell grid is one thin shape spanning the sheet: drop it
        labels, n = ndimage.label(solid, np.ones((3, 3)))
        h, w = solid.shape
        for i, sl in enumerate(ndimage.find_objects(labels), start=1):
            bh, bw = sl[0].stop - sl[0].start, sl[1].stop - sl[1].start
            fill = (labels[sl] == i).mean()
            if (bw > 0.6 * w or bh > 0.6 * h) and fill < 0.25:
                img[labels == i] = 0
            # pieces of a grid line the sampling broke up: dark, thin and straight
            elif (min(bh, bw) == 1 and max(bh, bw) >= 2 or min(bh, bw) == 2 and max(bh, bw) >= 6) and img[labels == i][:, :3].astype(int).sum(1).max() < 200:
                img[labels == i] = 0
        solid = img[..., 3] > 0
    # specks: shapes of under 3 pixels
    labels, n = ndimage.label(solid, np.ones((3, 3)))
    sizes = ndimage.sum(solid, labels, range(1, n + 1))
    for i, size in enumerate(sizes, start=1):
        if size < 3:
            img[labels == i] = 0
    solid = img[..., 3] > 0
    joined, n = ndimage.label(ndimage.binary_dilation(solid, iterations=join), np.ones((3, 3)))
    boxes = [sl for sl in ndimage.find_objects(joined)]
    # reading order: rows (by where shapes start, within half a shape's height;
    # or for things standing on the ground, by where they end), then left to right
    if ground:
        boxes.sort(key=lambda sl: sl[0].stop)
        tol = 0.12 * img.shape[0]
        same_row = lambda a, b: abs(b[0].stop - a[0].stop) <= tol
    else:
        boxes.sort(key=lambda sl: sl[0].start)
        same_row = lambda a, b: b[0].start <= a[0].start + 0.5 * (a[0].stop - a[0].start)
    rows, row = [], []
    for sl in boxes:
        if row and not same_row(row[0], sl):
            rows.append(row)
            row = []
        row.append(sl)
    rows.append(row)
    ordered = [sl for r in rows for sl in sorted(r, key=lambda sl: sl[1].start)]
    assert len(ordered) == len(names), f"{name}: expected {len(names)} pieces, found {len(ordered)}"
    out = {}
    for key, sl in zip(names, ordered):
        part = img[sl].copy()
        mine = joined[sl] == np.bincount(joined[sl][solid[sl]]).argmax()
        part[~mine] = 0
        ys, xs = np.where(part[..., 3] > 0)
        part = part[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        out[key] = drop_ground_line(part) if ground else part
    return out


def ui():
    """The interface art as single images (public/assets/ui/*.png) for the page's
    HTML, and the equipment as an atlas (items) for the game. Each at one pixel
    per art pixel; the page scales them by whole numbers only."""
    folder = OUT / "ui"
    folder.mkdir(exist_ok=True)
    sizes = {}
    for sheet, names, grid, *join in UI_SHEETS:
        got = pieces(sheet, names, grid, *join)
        if sheet == "items.jpg":
            pack_atlas(got, "items")  # for the game; and as single images for the page, below
        for key, arr in got.items():
            Image.fromarray(arr).save(folder / f"{key}.png", optimize=True)
            sizes[key] = [int(arr.shape[1]), int(arr.shape[0])]
            print(f"ui {key:16s} {arr.shape[1]}x{arr.shape[0]}")
    # The speech bubble's tail is drawn at its bottom-left corner, so a bubble
    # could only hang off to one side of whoever speaks. Split it: the tail as
    # its own piece (with the two rows of edge it opens into), and the body
    # with that gap in its bottom edge filled from a plain column of the same
    # edge, which is all a 9-slice frame repeats anyway. The page lays the tail
    # over the body's edge wherever the speaker is.
    bub = np.array(Image.open(folder / "bubble.png").convert("RGBA"))
    solid = bub[..., 3] > 0
    wide = np.where(solid.sum(axis=1) >= 0.7 * bub.shape[1])[0]
    edge_end = wide.max()  # the last row of the body's bottom edge
    tail_rows = np.arange(edge_end + 1, bub.shape[0])
    tail_cols = np.where(solid[tail_rows].any(axis=0))[0]
    x0, x1 = tail_cols.min(), tail_cols.max() + 1  # and the edge's outline just past it
    tail = bub[edge_end - 1 :, x0 : x1 + 1]
    body = bub[: edge_end + 1].copy()
    plain = (x1 + 1 + bub.shape[1]) // 2  # a column of plain bottom edge, right of the tail
    body[edge_end - 1 :, x0 : x1 + 1] = body[edge_end - 1 :, plain : plain + 1]
    for name, arr in (("bubble_body", body), ("bubble_tail", tail)):
        Image.fromarray(arr).save(folder / f"{name}.png", optimize=True)
        sizes[name] = [int(arr.shape[1]), int(arr.shape[0])]
        print(f"ui {name:16s} {arr.shape[1]}x{arr.shape[0]}")
    window_equipment(folder, sizes)
    (folder / "ui.json").write_text(json.dumps(sizes, indent=1) + "\n")


# Pieces of street equipment the project window shows (ART in src/ui/modal.js),
# copied pixel for pixel out of the equipment atlas as eq_<name>.png. Runs
# after the equipment step, which writes that atlas.
WINDOW_EQUIPMENT = ["ev_charger"]


def window_equipment(folder=OUT / "ui", sizes=None):
    frames = json.loads((OUT / "equipment.json").read_text())["frames"]
    atlas = Image.open(OUT / "equipment.png").convert("RGBA")
    for name in WINDOW_EQUIPMENT:
        f = frames[name]["frame"]
        piece = atlas.crop((f["x"], f["y"], f["x"] + f["w"], f["y"] + f["h"]))
        piece.save(folder / f"eq_{name}.png", optimize=True)
        if sizes is not None:
            sizes[f"eq_{name}"] = [f["w"], f["h"]]
        print(f"ui eq_{name:13s} {f['w']}x{f['h']}")


# --- street equipment ------------------------------------------------------------
# Eight sheets of things that stand on the ground, each piece named in reading
# order. "lines": a drawn cell grid, cleared row by row (objects can touch it).
# Every object also stands on a short drawn ground line, dropped.
EQUIPMENT = [
    ("eq_ground.jpg", ["pipe", "cinder_blocks", "gravel", "grate", "manhole", "puddle", "kerb", "weeds"]),
    ("eq_furniture.jpg", ["bench2", "bin", "bike_rack", "street_lamp", "picnic_table", "signpost2", "planter", "fountain"]),
    ("eq_safety.jpg", ["extinguisher", "eyewash", "first_aid", "warning_sign", "gate", "locker", "beacon", "bollard"]),
    ("eq_thermal.jpg", ["heat_pump", "heat_exchanger", "buffer_tank", "cooling_tower", "pump", "pipe_run", "cold_store", "dry_cooler"]),
    ("eq_logistics.jpg", ["pallets", "wrapped_pallet", "pallet_jack", "roll_cage", "barrels", "tape_barrier", "cones", "ramp"]),
    ("eq_workshop.jpg", ["workbench", "tool_chest", "gas_trolley", "drill_press", "mobile_scaffold", "stepladder", "wheelbarrow", "floodlight"]),
    ("eq_hydrogen.jpg", ["h2_bundle", "h2_tank", "h2_column", "manifold", "pump_skid", "flare_stack", "vent_stack", "gauge_valve"]),
    ("eq_power.jpg", ["generator", "transformer", "bess", "ev_charger", "inverter", "turbine_base", "cable_drum", "switchgear"]),
]


# The sheets draw everything at much the same size, so on the street (22 px to
# the metre) the human-scale pieces come out about twice life size at 1x. These
# also get a half-size frame, "<name>_s": every 2x2 block of art pixels becomes
# one (reduce_blocks, as for the cat, outlines kept). Machinery is believable at
# 1x and is drawn as it is.
EQUIPMENT_HALF = {
    "bench2", "bin", "bike_rack", "picnic_table", "planter", "fountain", "cinder_blocks", "gravel",
    "extinguisher", "eyewash", "gate", "bollard", "heat_pump", "pallets", "wrapped_pallet", "pallet_jack",
    "roll_cage", "barrels", "tape_barrier", "cones", "ramp", "workbench", "tool_chest", "gas_trolley",
    "drill_press", "wheelbarrow", "gauge_valve", "ev_charger", "inverter", "cable_drum", "switchgear",
}


def equipment():
    sprites = {}
    for sheet, names in EQUIPMENT:
        grid = "lines" if sheet != "eq_hydrogen.jpg" else False
        got = pieces(sheet, names, grid, 2, ground=True)
        for k, v in got.items():
            sprites[k] = v
            if k in EQUIPMENT_HALF:
                half = reduce_blocks(v, 2)
                ys, xs = np.where(half[..., 3] > 0)
                sprites[f"{k}_s"] = half[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
            print(f"eq {k:16s} {v.shape[1]}x{v.shape[0]}" + (f"  half {sprites[k + '_s'].shape[1]}x{sprites[k + '_s'].shape[0]}" if k in EQUIPMENT_HALF else ""))
    pack_atlas(sprites, "equipment", width=1024)


if __name__ == "__main__":
    import sys

    OUT.mkdir(parents=True, exist_ok=True)
    steps = {f.__name__: f for f in (buildings, props, turbines, character, background, books, npcs, hoardings, critters, equipment, ui)}  # equipment before ui: ui copies pieces out of its atlas
    # a step's name runs just that step: python3 tools/process_assets.py books
    for step in sys.argv[1:] or steps:
        steps[step]()
