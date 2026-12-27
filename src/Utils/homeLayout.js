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
import { HOME_WIDGETS, boxOf, cardTextScale, isKnownKind } from "./homeWidgets";

export const LAYOUT_VERSION = 1;


const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const startOf = (name, layouts) =>
  Object.hasOwn(layouts, name) ? layouts[name] : layouts[DEFAULT_START_LAYOUT];

/**
 * What is kept when somebody picks a start layout: all of it. `picked` is that it has
 * not been changed since, so picking again may take its place; nothing else reads it.
 */
export function pickedStart(name, layouts = START_LAYOUTS) {
  return { ...startOf(name, layouts), picked: true };
}

/**
 * One of the start layouts (Utils/homeStartLayouts.js) fitted to a page this
 * wide. A name that is not there gives the default one.
 */
export function startLayout(width, name = DEFAULT_START_LAYOUT, layouts = START_LAYOUTS) {
  const layout = startOf(name, layouts);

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
    return { status: "none", layout: null };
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
 * The cards that can be drawn: the kinds the app knows, without the ones in `away`
 * - no step count on this phone. A card that hides itself is one of them (`closeUp`).
 */
export function shownItems(layout, away = []) {
  return layout.items.filter((item) => isKnownKind(item.kind) && !away.includes(item.kind));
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

function rectsAt(items, width, text, heights) {
  const rects = [];
  const lost = [];

  for (const item of items) {
    const { w, h } = boxOf(item, width, text, heights);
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

// How high the cards that change were when the layout was kept.
function keptHeights(items) {
  return Object.fromEntries(
    items
      .filter((item) => HOME_WIDGETS[item.kind].changes && Number.isFinite(item.h))
      .map((item) => [item.kind, item.h])
  );
}

/**
 * Where the shown cards stand on a page this wide, with text this large. `heights` is
 * how high the cards that change are now, by kind.
 */
export function toRects(layout, width, away = [], text = 1, heights = {}) {
  const items = shownItems(layout, away);
  const keptWidth = Number.isFinite(layout.width) && layout.width > 0 ? layout.width : width;
  const keptText = cardTextScale(layout.text);
  let rects = rectsAt(items, width, text, heights);
  const before = rectsAt(items, keptWidth, keptText, keptHeights(items));

  if (keptWidth !== width || before.some((rect, at) => rect.h !== rects[at].h)) {
    rects = followHeights(before, rects);
  }

  return layout.snap ? tidy(rects, width) : clearOverlaps(rects, null);
}

/**
 * The places on Home when it is not being edited: the cards with these ids hide
 * themselves for now, and what stands under one moves up into its place. Only for
 * drawing. The layout is always kept from the places of all the cards, so a card
 * that comes back has the place it had.
 */
export function closeUp(rects, hidden) {
  const left = rects.filter((rect) => !hidden.includes(rect.id));
  const gone = rects.filter((rect) => hidden.includes(rect.id)).sort((a, b) => b.y - a.y);

  // From the bottom, so each is measured against places that still hold.
  return gone.reduce((places, { y, h }) => {
    const beside = places.some((rect) => rect.y < y + h && rect.y + rect.h > y);
    const under = places.filter((rect) => rect.y >= y + h);

    if (beside || under.length === 0) {
      return places;
    }

    const up = Math.min(...under.map((rect) => rect.y)) - y;

    return places.map((rect) => (rect.y >= y + h ? { ...rect, y: rect.y - up } : rect));
  }, left);
}

/** Whether Home holds nothing but the friends: then it says how to add the rest. */
export function hasOnlyFriends(layout, away = []) {
  const items = shownItems(layout, away);

  return items.length === 1 && items[0].kind === "friends";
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
    const height = HOME_WIDGETS[item.kind].changes ? { h: rect.h } : null;

    return { ...rest, ...placeAt(rect, width), y: rect.y, ...height };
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
