// What a small card is made of. A look is a plain description - shapes, texts
// and boxes with numbers for their places - and SmallCard.js draws it. No
// React in here or in looks/, so scripts/test-small-cards.js can check every
// look, size, language and text size without a phone.
//
// All measures are in points on a card 104 high and at least 159 wide. A text
// sits on its baseline (`y`), the way the drawings place it.

export const CARD_WIDTH = 159;
export const CARD_HEIGHT = 104;
export const CARD_RADIUS = 18;
/** From this wide the card is a full-width one, and looks may spread out. */
export const WIDE_FROM = 260;
/** Text follows the phone's setting up to here; a card has a fixed height. */
export const MAX_TEXT_SCALE = 1.3;

/**
 * The size a card is drawn at. A place narrower than 159 gets the same card
 * scaled down, height and all, so nothing inside has to be laid out again.
 */
export function cardFrame(width) {
  const given = Number.isFinite(width) && width > 0 ? width : CARD_WIDTH;
  const scale = Math.min(1, given / CARD_WIDTH);

  return {
    width: Math.max(CARD_WIDTH, given),
    scale,
    wide: given >= WIDE_FROM,
    extra: Math.max(0, given - CARD_WIDTH),
  };
}

/* ------------------------------------------------------------ measuring -- */

// Generous on purpose: these are wider than the phone's own heavy digits, so
// a number that fits by this sum fits on the phone.
const DIGIT_EM = 0.667;
const SIGN_EM = 0.333;

export function numberEm(text) {
  return [...String(text)].reduce((sum, char) => sum + (/\d/.test(char) ? DIGIT_EM : SIGN_EM), 0);
}

/** The largest size, up to `max`, at which a number keeps within `room`. */
export function fitNumber(text, room, max) {
  return Math.min(max, Math.floor(room / numberEm(text)));
}

function charEm(char) {
  if (/[iljtfrI.,:;'’!|() ·\u00a0]/.test(char)) return 0.34;
  if (/[mwMW]/.test(char)) return 0.9;
  if (/[A-ZÆØÅÄÖÜÉ×]/.test(char)) return 0.7;

  return 0.58;
}

export function wordsEm(text) {
  return [...String(text)].reduce((sum, char) => sum + charEm(char), 0);
}

/** The largest size, up to `max`, at which one line of words keeps within `room`. */
export function fitLine(text, room, max) {
  return Math.min(max, Math.floor((room / wordsEm(text)) * 10) / 10);
}

export function countLines(text, room, size) {
  let lines = 1;
  let used = 0;

  for (const word of String(text).split(" ")) {
    const wide = wordsEm(word) * size;
    const gap = used > 0 ? charEm(" ") * size : 0;

    if (wide > room) return Infinity;

    if (used + gap + wide > room) {
      lines += 1;
      used = wide;
    } else {
      used += gap + wide;
    }
  }

  return lines;
}

/** The largest size at which the longest word still keeps within `room`. */
function fitWord(value, room, max) {
  const longest = Math.max(...String(value).split(" ").map(wordsEm));

  return Math.min(max, Math.floor((room / longest) * 10) / 10);
}

/** The largest size at which words wrap into `lines` lines of `room`. */
export function fitLines(text, room, lines, max, min = 8) {
  let size = max;

  while (size > min && countLines(text, room, size) > lines) size -= 0.5;

  return Math.max(min, size);
}

/**
 * The words with their line breaks put in, the lines as even as they can be:
 * "No set / in 30 days", never "No set in 30 / days".
 */
export function breakLines(text, room, size) {
  const words = String(text).split(" ");
  const lines = countLines(text, room, size);

  if (!Number.isFinite(lines) || lines < 2) return String(text);

  let best = null;
  const take = (from, left, taken) => {
    if (left === 1) {
      const all = [...taken, words.slice(from).join(" ")];
      const widest = Math.max(...all.map(wordsEm));

      // Close to even is even: then the longer line comes first.
      if (!best || widest <= best.widest * 1.05) {
        best = { widest: Math.min(widest, best?.widest ?? widest), all };
      }
      return;
    }

    for (let to = from + 1; to <= words.length - left + 1; to += 1) {
      take(to, left - 1, [...taken, words.slice(from, to).join(" ")]);
    }
  };

  take(0, lines, []);

  return best.all.join("\n");
}

/* --------------------------------------------------------------- shapes -- */

export const circle = (cx, cy, r, fill, rest = {}) => ({ shape: "circle", cx, cy, r, fill, ...rest });
export const rect = (x, y, width, height, rx, fill, rest = {}) => ({
  shape: "rect",
  x,
  y,
  width,
  height,
  rx,
  fill,
  ...rest,
});
export const path = (d, rest = {}) => ({ shape: "path", d, fill: "none", ...rest });
export const line = (x1, y1, x2, y2, stroke, strokeWidth = 2, rest = {}) =>
  path(`M${x1} ${y1}L${x2} ${y2}`, { stroke, strokeWidth, strokeLinecap: "round", ...rest });
export const polygon = (points, fill, rest = {}) =>
  path(`M${points.map((point) => point.map(round).join(" ")).join("L")}Z`, { fill, ...rest });
export const group = (transform, children, rest = {}) => ({
  shape: "group",
  transform,
  children: children.filter(Boolean),
  ...rest,
});
export const dashed = (stroke, strokeWidth = 2) => ({
  fill: "none",
  stroke,
  strokeWidth,
  strokeDasharray: "4 3.5",
});

export function round(value) {
  return Math.round(value * 100) / 100;
}

/* ---------------------------------------------------------------- nodes -- */

/** Shapes over the whole card, moved `shift` to the right. */
export const art = (shapes, shift = 0) => ({ node: "art", shift, shapes: shapes.filter(Boolean) });

/** The card's own outline, for a look that is not a plain rounded box. */
export const ground = (shapes) => ({ ...art(shapes), keep: true });

/** One line on a baseline. It shrinks rather than being cut. */
export const text = (value, props) => ({
  node: "text",
  text: String(value),
  weight: "700",
  align: "left",
  letterSpacing: 0,
  ...props,
});

/** Words that may wrap, held to a number of lines from the top or the bottom. */
export const block = (value, props) => ({
  node: "block",
  text: String(value),
  weight: "700",
  lines: 1,
  ...props,
});

/** A box of its own: it can clip, turn, or lie half see-through over the rest. */
export const box = (props, children = []) => ({ node: "box", ...props, children });

/** A face: the picture when there is one, otherwise a grey person. */
export const person = (props) => ({ node: "person", ...props });

/* ------------------------------------------------- the texts cards share -- */

/** A small text at a point of the drawing, held to `room`. */
export function mark(value, { x, y, room, size, scale = 1, align = "left", ...rest }) {
  return text(value, {
    left: align === "center" ? x - room / 2 : align === "right" ? x - room : x,
    width: room,
    y,
    align,
    size: fitLine(value, room - 1, size * scale),
    ...rest,
  });
}

// Where a line of text stood in the drawings, as its baseline: they placed the
// heavy numbers by the edge of a box as high as the text.
const heavy = (weight) => Number(weight) >= 800;
export const baselineFromBottom = (bottom, size, weight) =>
  CARD_HEIGHT - bottom - (heavy(weight) ? 0.105 : 0.1535) * size;
export const baselineFromTop = (top, size, weight) =>
  top + (heavy(weight) ? 0.895 : 0.8465) * size;

const NAME_SIZE = 13;
const NAME_TOP = 11;
const NAME_LINE = 15;

/**
 * The card's name, or the exercise's, at the top left. It stays while loading.
 * A long one gives back the extra size of large text before it is cut, and
 * never breaks inside a word. `shrink` is for the cards' own names: they are
 * always there in full.
 */
export function nameText(value, color, { frame, scale, right = 12, lines = 1, shrink = false }) {
  const room = frame.width - 12 - right;
  const wanted = NAME_SIZE * scale;
  const fitted = shrink
    ? fitLine(value, room, wanted)
    : fitWord(value, room, fitLines(value, room, lines, wanted, Math.min(wanted, NAME_SIZE)));
  const size = Math.max(9, fitted);

  return block(value, {
    keep: true,
    color,
    left: 12,
    width: room,
    top: NAME_TOP,
    size,
    // The first line keeps its place beside a drawing whatever its size.
    lineHeight: lines > 1 && size < wanted ? size * (NAME_LINE / NAME_SIZE) : NAME_LINE * scale,
    lines,
    letterSpacing: -0.1,
  });
}

/** The big number, with its unit after it. */
export function numberText(
  value,
  { frame, scale, x = 12, bottom, top, size, weight = "900", letterSpacing = 0, color, unit, unitSize = 13, unitColor }
) {
  return text(value, {
    left: x,
    width: frame.width - x - 2,
    y: top === undefined ? baselineFromBottom(bottom, size, weight) : baselineFromTop(top, size, weight),
    size,
    weight,
    letterSpacing,
    color,
    fits: true,
    unit: unit ? { text: unit, size: unitSize * scale, color: unitColor ?? color } : null,
  });
}

/**
 * What the card says instead of a number: from the bottom up, or from `top`
 * down to `until`. It takes the height there is, so it never reaches the name.
 */
export function messageText(
  value,
  color,
  {
    frame,
    scale,
    left = 12,
    right = 12,
    size = 14,
    lines = 2,
    bottom = 11,
    top,
    until,
    leading = 2,
    align,
  }
) {
  const room = frame.width - left - right;
  const height =
    top === undefined
      ? CARD_HEIGHT - bottom - (NAME_TOP + NAME_LINE * scale + 1)
      : until - top;
  let wanted = fitLines(value, room, lines, size * scale);

  while (wanted > 8 && countLines(value, room, wanted) * (wanted + leading) > height) {
    wanted -= 0.5;
  }

  return block(breakLines(value, room, wanted), {
    color,
    left,
    width: room,
    ...(top === undefined ? { bottom } : { top }),
    size: wanted,
    lineHeight: wanted + leading,
    lines,
    align,
  });
}

/** A look on the theme's own card, which has an edge. */
export const onCard = (colors, nodes) => ({
  background: colors.card,
  border: colors.border,
  nodes,
});
