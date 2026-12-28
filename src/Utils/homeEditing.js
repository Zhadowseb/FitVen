// The numbers of editing Home, and what does not need React. What an edit does to the
// layout is homeEdits.js.
import { HOME_WIDGETS } from "./homeWidgets";

/** How long a finger rests on a card before Home is edited. */
export const HOLD_MS = 500;
/**
 * How long it rests before that one card comes loose, while Home is edited: long enough
 * for a swipe to have begun, and short enough to feel as if it was at once.
 */
export const MOVE_HOLD_MS = 200;

// The cards rock while Home is edited: degrees to each side, and how long there and back
// takes, different from card to card. The edge moves about 1.5 points on both widths.
// `restWhileDragging` makes the others stand still while one is dragged: the first thing
// to try if an old phone cannot keep up.
export const WOBBLE = {
  half: 1.1,
  wide: 0.55,
  shortest: 280,
  longest: 340,
  restWhileDragging: false,
};

/** How far a finger moves, in all, before a card follows it. Less than that is a tap. */
export const MOVE_SLOP = 6;
/** Points a frame the page scrolls with a card at its very edge. */
export const EDGE_SPEED = 11;
/** How much larger than the card the layer with its buttons is, on each side. */
export const MARKS_ROOM = 36;

/** How long an edit is offered to be undone. */
export const UNDO_MS = 6000;
/** What the buttons at the bottom take of the page. */
export const BAR_HEIGHT = 82;
/** How high the row at the top is, which stays there while the page scrolls. */
export const HEADER_HEIGHT = 52;

export const isWide = (w, pageWidth) => w >= pageWidth * 0.7;

/** Whether a card has a gear: it can look in more than one way. */
export const hasGear = (kind) => Boolean(HOME_WIDGETS[kind]?.startLook);

/** A card's own rhythm, the same every time it is drawn: from its id. */
export function wobbleOf(id, wide) {
  let mixed = 7;

  for (const letter of String(id)) {
    mixed = (mixed * 31 + letter.codePointAt(0)) % 9973;
  }

  const share = mixed / 9973;

  return {
    swing: wide ? WOBBLE.wide : WOBBLE.half,
    period: WOBBLE.shortest + share * (WOBBLE.longest - WOBBLE.shortest),
    phase: (share * 17) % 1,
  };
}

export function turnAt(ms, { swing, period, phase }) {
  "worklet";
  return swing * Math.sin(2 * Math.PI * (ms / period + phase));
}

/** Where each card stands, by its id. */
export function placesOf(rects) {
  "worklet";
  const places = {};

  for (const { id, x, y } of rects) {
    places[id] = { x, y };
  }

  return places;
}

/** The field around a chosen card. A card from edge to edge has its lines inside. */
export function frameOf({ w, h }, pageWidth) {
  const side = w >= pageWidth ? -9 : 7;

  return { left: -side, top: -12, width: w + 2 * side, height: h + 24 };
}

/** The size after the card's own, round and round; null with only one. */
export function nextSize(item) {
  const { sizes } = HOME_WIDGETS[item.kind];
  const at = Math.max(0, sizes.findIndex((size) => size.key === item.size));

  return sizes.length > 1 ? (at + 1) % sizes.length : null;
}

/**
 * How far to scroll with the cards when the ones that hide themselves come or go, so
 * that what is being looked at stays: as far as the first card in sight moves.
 */
export function followScroll(from, to, scrollY) {
  const seen = [...from]
    .sort((a, b) => a.y - b.y)
    .find((rect) => rect.y + rect.h > scrollY && to.some((one) => one.id === rect.id));

  return seen ? to.find((one) => one.id === seen.id).y - seen.y : 0;
}

/**
 * Where to scroll so that a card and its buttons are in sight, or null when they are.
 * `covered` is what lies over the bottom of the page.
 */
export function scrollToCard(rect, { scrollY, height, covered = BAR_HEIGHT }) {
  const top = rect.y - 28;
  const low = rect.y + rect.h + 24 + covered - height;

  if (top < scrollY) {
    return top;
  }

  return low > scrollY ? Math.min(low, top) : null;
}
