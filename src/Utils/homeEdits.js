// What a person can do to Home besides dragging: add, remove, undo, resize, turn
// snapping on and off, and move a card a step without dragging it. Pure: each
// takes a board and gives a new one back, or null when there is nothing to do.
//
// A board is { layout, rects, width, text, heights }: the layout as it is kept, where
// the shown cards stand right now, the page's width and text size (1 when left out),
// and how high the cards that change are (homeWidgets.js). After every edit the layout has the new places.
import {
  GAP,
  MARGIN,
  MAX_LINES,
  MIN_LINES,
  TOP,
  afterDrop,
  clearOverlaps,
  firstFree,
  settle,
  tidy,
  whileDragging,
} from "./homeBoard";
import { withPlaces } from "./homeLayout";
import { HOME_WIDGETS, boxOf, isOnHome, newItem } from "./homeWidgets";

const find = (list, id) => list.find((one) => one.id === id) ?? null;
const neat = (rects, { layout, width }) => (layout.snap ? tidy(rects, width) : rects);
const place = (layout, rects, { width, text = 1, heights }) => ({
  layout: withPlaces(layout, rects, width, text),
  rects,
  width,
  text,
  heights,
});
const samePlace = (a, b) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

function without(layout, id) {
  return { ...layout, items: layout.items.filter((item) => item.id !== id) };
}

/** -> { board, undo } */
export function removeCard(board, id) {
  const item = find(board.layout.items, id);

  if (!item || !find(board.rects, id)) {
    return null;
  }

  const rects = neat(board.rects.filter((rect) => rect.id !== id), board);

  return {
    board: place(without(board.layout, id), rects, board),
    undo: { type: "remove", item, before: board.rects, after: rects },
  };
}

/**
 * Brings a removed card back as it was, look and all. With nothing changed since,
 * the whole layout comes back; otherwise the card gets its old place among the
 * others. Null when its kind (or its exercise) has come to Home meanwhile.
 */
function undoRemove(board, { item, before, after }) {
  if (find(board.layout.items, item.id) || isOnHome(board.layout.items, item)) {
    return null;
  }

  const now = board.rects;
  const unchanged =
    now.length === after.length &&
    now.every((rect) => {
      const then = find(after, rect.id);

      return then !== null && samePlace(rect, then);
    });
  const rects = neat(
    unchanged ? before : afterDrop(now, find(before, item.id), board.width),
    board
  );
  const layout = { ...board.layout, items: [...board.layout.items, item] };

  return place(layout, rects, board);
}

/**
 * A card that was dragged has been let go, and `rects` is where the cards that were seen
 * stand now. One that was hiding (`closed` is without them) gets a place again: under the
 * same card as before.
 */
export function dropCard(board, id, rects) {
  const known = rects.filter((rect) => find(board.rects, rect.id));
  const missing = inOrder(board.rects.filter((rect) => !find(known, rect.id)));
  const back = missing.reduce((places, rect) => {
    const above = inOrder(board.rects)
      .filter((one) => one.id !== id && one.y + one.h <= rect.y && find(places, one.id))
      .at(-1);
    const under = above ? find(places, above.id) : null;
    const y = under ? under.y + under.h + GAP : TOP;

    // What stood there makes room, all of it together.
    return [
      ...places.map((one) => (one.y > y - 1 ? { ...one, y: one.y + rect.h + GAP } : one)),
      { ...rect, y },
    ];
  }, known);

  return place(
    board.layout,
    missing.length > 0 ? neat(clearOverlaps(back, null), board) : back,
    board
  );
}

/** Turns snapping on or off. On tidies the layout, which can be undone. -> { board, undo } */
export function setSnapping(board, on) {
  const layout = { ...board.layout, snap: on };

  if (!on || board.layout.snap) {
    return { board: { ...board, layout }, undo: null };
  }

  return {
    board: place(layout, tidy(board.rects, board.width), board),
    undo: { type: "snap", before: board.rects },
  };
}

function undoSnap(board, { before }) {
  const layout = { ...board.layout, snap: false };
  const now = board.rects;
  // A card added, removed or resized meanwhile: the layout stays as it is.
  const sameCards =
    now.length === before.length &&
    now.every((rect) => {
      const then = find(before, rect.id);

      return then !== null && then.w === rect.w && then.h === rect.h;
    });

  return sameCards ? place(layout, before, board) : { ...board, layout };
}

/** Undoes what `undo` came from. Null when there is nothing left to undo. */
export function undoEdit(board, undo) {
  if (undo?.type === "remove") {
    return undoRemove(board, undo);
  }

  return undo?.type === "snap" ? undoSnap(board, undo) : null;
}

/** A new card in the first free place. -> { board, id }, or null when Home has it. */
export function addCard(board, { kind, exercise = null, id }) {
  if (isOnHome(board.layout.items, { kind, exercise }) || find(board.layout.items, id)) {
    return null;
  }

  const item = newItem(kind, { id, exercise });
  const box = boxOf(item, board.width, board.text, board.heights);
  const spot = firstFree(board.rects, box.w, box.h, board.width);
  const rects = neat([...board.rects, { id, ...spot, ...box }], board);
  const layout = { ...board.layout, items: [...board.layout.items, item] };

  return { board: place(layout, rects, board), id };
}

/**
 * Another size, or for the note another number of lines (`step`: which of the
 * kind's sizes, or how many lines). `lift` is { base, from }: where everybody and
 * this card stood when it was lifted, so the others go back when it gets smaller
 * again. `narrowX` is where it stood before it went wide.
 * -> { board, narrowX }
 */
export function resizeCard(board, id, step, { lift = null, narrowX = null } = {}) {
  const item = find(board.layout.items, id);
  const was = find(board.rects, id);
  const { width } = board;

  if (!item || !was) {
    return null;
  }

  const size = item.kind === "note" ? null : HOME_WIDGETS[item.kind].sizes[step];

  if (item.kind !== "note" && !size) {
    return null;
  }

  const next = size
    ? { ...item, size: size.key }
    : { ...item, lines: Math.min(MAX_LINES, Math.max(MIN_LINES, step)) };
  const box = boxOf(next, width, board.text, board.heights);
  const wasWide = was.w > width * 0.7;
  const isWide = box.w > width * 0.7;
  let x = was.x;
  let keptX = narrowX;

  if (isWide && !wasWide) {
    keptX = was.x;
    x = box.w >= width ? 0 : MARGIN;
  } else if (!isWide && wasWide && narrowX !== null) {
    x = narrowX;
  }

  const rect = { id, x, y: was.y, ...box };
  const base = lift?.base ?? board.rects;
  const from = lift?.from ?? was;
  const rects = neat(afterDrop(whileDragging(base, rect, from, null, width), rect, width), board);
  const layout = {
    ...board.layout,
    items: board.layout.items.map((one) => (one.id === id ? next : one)),
  };

  return { board: place(layout, rects, board), narrowX: keptX };
}

/** A card's look or exercise. Its place, size and other fields stay. */
export function changeCard(board, id, { look, exercise }) {
  if (!find(board.layout.items, id)) {
    return null;
  }

  const change = {
    ...(look === undefined ? null : { look }),
    ...(exercise === undefined ? null : { exercise }),
  };

  return {
    ...board,
    layout: {
      ...board.layout,
      items: board.layout.items.map((item) => (item.id === id ? { ...item, ...change } : item)),
    },
  };
}

const inOrder = (rects) => [...rects].sort((a, b) => a.y - b.y || a.x - b.x);

/**
 * One step up (-1) or down (1) in the order the cards are read, for somebody who
 * does not drag. The card takes the place of the one it passes, by the same rules
 * as a drop. Null at either end.
 */
export function stepCard(board, id, direction) {
  const order = inOrder(board.rects);
  const at = order.findIndex((rect) => rect.id === id);
  const other = at === -1 ? null : order[at + direction];

  if (!other) {
    return null;
  }

  const me = order[at];
  const { width } = board;
  const narrow = (rect) => rect.w < width * 0.7;
  const target = {
    ...me,
    x: narrow(me) && narrow(other) ? other.x : me.x,
    y: direction < 0 || other.y === me.y ? other.y : other.y + other.h - me.h,
  };
  const rects = settle(
    whileDragging(board.rects, target, me, null, width),
    target,
    width,
    board.layout.snap
  );

  return place(board.layout, rects, board);
}
