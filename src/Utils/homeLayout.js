// Home's layout as it is kept (docs/HOME-WIDGETS.md), and the way between it and
// the places on a page of a given width. What the app does not know - a kind, a
// look, a field - goes through all of this untouched.
import {
  EDGE,
  GAP,
  MARGIN,
  MAX_LINES,
  MIN_LINES,
  TOP,
  clearOverlaps,
  maxBottom,
  tidy,
} from "./homeBoard";
import { DEFAULT_START_LAYOUT, START_LAYOUTS } from "./homeStartLayouts";
import { boxOf, cardTextScale, isKnownKind } from "./homeWidgets";

export const LAYOUT_VERSION = 1;

/** What is kept when somebody picks a start layout: its name, until they change it. */
export const pickedStart = (name) => ({ v: LAYOUT_VERSION, start: name });

const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

/**
 * One of the start layouts (Utils/homeStartLayouts.js) fitted to a page this
 * wide. A name that is not there gives the default one.
 */
export function startLayout(width, name = DEFAULT_START_LAYOUT, layouts = START_LAYOUTS) {
  const layout = Object.hasOwn(layouts, name) ? layouts[name] : layouts[DEFAULT_START_LAYOUT];

  return withPlaces(layout, toRects(layout, width), width);
}

function readItem(item) {
  if (item.kind !== "note") {
    return item;
  }

  const lines = Number.isFinite(item.lines) ? Math.round(item.lines) : MIN_LINES;

  return { ...item, lines: Math.min(MAX_LINES, Math.max(MIN_LINES, lines)) };
}

/**
 * What was kept, read back. `status` is
 * - "none": nothing, or nothing that can be read: Home shows the start layout;
 * - "newer": written by a later version of the app. It is not used and must not
 *   be written over;
 * - "start": somebody picked a start layout and has changed nothing since; `start`
 *   is its name;
 * - "ok", with the `layout`. No items is a Home somebody emptied, not "none".
 */
export function readLayout(stored) {
  let layout = stored;

  if (typeof stored === "string") {
    try {
      layout = JSON.parse(stored);
    } catch {
      return { status: "none", layout: null };
    }
  }

  if (!isObject(layout) || !Number.isInteger(layout.v) || layout.v < 1) {
    return { status: "none", layout: null };
  }

  if (layout.v > LAYOUT_VERSION) {
    return { status: "newer", layout: null };
  }

  if (!Array.isArray(layout.items)) {
    return typeof layout.start === "string"
      ? { status: "start", layout: null, start: layout.start }
      : { status: "none", layout: null };
  }

  const ids = new Set();
  const items = layout.items.filter(isObject).map((item) => {
    if (!isKnownKind(item.kind)) {
      return item;
    }

    // Two cards with one id would move as one.
    let id = typeof item.id === "string" && item.id ? item.id : item.kind;

    while (ids.has(id)) {
      id = `${id}-2`;
    }

    ids.add(id);
    return readItem(id === item.id ? item : { ...item, id });
  });

  return { status: "ok", layout: { ...layout, snap: layout.snap !== false, items } };
}

/**
 * The cards that are drawn: the kinds the app knows, without the ones in `away`
 * - nobody training now, no step count on this phone.
 */
export function shownItems(layout, away = []) {
  return layout.items.filter((item) => isKnownKind(item.kind) && !away.includes(item.kind));
}

/**
 * Whether Home has to say that it is empty and offer to add a widget: there is no
 * card to lift, and so no other way to the add button. It goes by what is drawn,
 * so a Home with only cards that are away is not a blank page.
 */
export function isEmptyHome(layout, away = []) {
  return shownItems(layout, away).length === 0;
}

function leftOf(item, w, width) {
  if (w >= width) {
    return 0;
  }

  if (w >= width * 0.7 || item.col === "left") {
    return MARGIN;
  }

  if (item.col === "right") {
    return width - MARGIN - w;
  }

  const share = Number.isFinite(item.x) ? Math.min(1, Math.max(0, item.x)) : null;

  return share === null ? MARGIN : EDGE + share * (width - 2 * EDGE - w);
}

function placeAt(rect, width) {
  if (rect.w >= width * 0.7) {
    return { col: "full" };
  }

  if (Math.abs(rect.x - MARGIN) < 0.01) {
    return { col: "left" };
  }

  if (Math.abs(rect.x - (width - MARGIN - rect.w)) < 0.01) {
    return { col: "right" };
  }

  return { col: "free", x: (rect.x - EDGE) / (width - 2 * EDGE - rect.w) };
}

function rectsAt(items, width, text) {
  const rects = [];
  const lost = [];

  for (const item of items) {
    const { w, h } = boxOf(item, width, text);
    const rect = { id: item.id, x: leftOf(item, w, width), y: item.y, w, h };

    if (Number.isFinite(item.y)) {
      rects.push({ ...rect, y: Math.max(TOP, item.y) });
    } else {
      lost.push(rect);
    }
  }

  // A card without a height it can stand at goes last rather than away.
  for (const rect of lost) {
    rects.push({ ...rect, y: maxBottom(rects) + GAP });
  }

  return rects;
}

/**
 * The same layout on another width or with text of another size: every card follows
 * the ones above it, which can have become taller or shorter. Cards side by side
 * have the same ones above them, so they stay level.
 */
function followHeights(before, after) {
  const height = new Map(after.map((rect) => [rect.id, rect]));
  const done = [];

  for (const rect of [...before].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const next = height.get(rect.id);
    let above = null;

    for (const other of done) {
      const bottom = other.y + other.h;

      if (bottom > rect.y + 0.5) {
        continue;
      }

      if (!above || bottom > above.bottom || (bottom === above.bottom && other.end > above.end)) {
        above = { bottom, end: other.end };
      }
    }

    next.y = above ? above.end + (rect.y - above.bottom) : rect.y;
    done.push({ y: rect.y, h: rect.h, end: next.y + next.h });
  }

  return after;
}

/** Where the shown cards stand on a page this wide, with text this large. */
export function toRects(layout, width, away = [], text = 1) {
  const items = shownItems(layout, away);
  const keptWidth = Number.isFinite(layout.width) && layout.width > 0 ? layout.width : width;
  const keptText = cardTextScale(layout.text);
  let rects = rectsAt(items, width, text);

  if (keptWidth !== width || keptText !== text) {
    rects = followHeights(rectsAt(items, keptWidth, keptText), rects);
  }

  return layout.snap ? tidy(rects, width) : clearOverlaps(rects, null);
}

/** The layout with the cards where `rects` has them, in reading order. */
export function withPlaces(layout, rects, width, text = 1) {
  const places = new Map(rects.map((rect) => [rect.id, rect]));
  const items = layout.items.map((item) => {
    const rect = isKnownKind(item.kind) ? places.get(item.id) : null;

    if (!rect) {
      return item;
    }

    const { x: _x, col: _col, ...rest } = item;

    return { ...rest, ...placeAt(rect, width), y: rect.y };
  });
  // By the points on the page: two free cards on one line are read left to right.
  const at = (item) => places.get(item.id);
  const yOf = (item) => (Number.isFinite(item.y) ? item.y : Infinity);

  items.sort((a, b) => {
    const [ya, yb] = [yOf(a), yOf(b)];

    return ya === yb ? (at(a)?.x ?? 0) - (at(b)?.x ?? 0) : ya - yb;
  });

  return { ...layout, v: LAYOUT_VERSION, width, text, items };
}
