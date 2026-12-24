// The exercise's name on its card: one line, "…" when it is longer, and in the
// open card a "…" to tap to read all of it. Pure, so it can be tested.

export const NAME_LINE_HEIGHT = 25;
/** From the name to the set dots. */
export const NAME_GAP = 10;
const ROW_HEIGHT = 32;
const CUT_TOUCH_WIDTH = 44;

/**
 * The name's row at this text size: as tall as one line or as the arrow beside
 * it, whichever is taller, and the space that puts the line in its middle. The
 * same folded and open, so nothing in the row moves as the card opens.
 */
export function nameRow(fontScale = 1) {
  const line = NAME_LINE_HEIGHT * (Number(fontScale) > 0 ? Number(fontScale) : 1);
  const height = Math.max(ROW_HEIGHT, Math.ceil(line));

  return { height, paddingTop: (height - line) / 2 };
}

/** Whether a name that is `fullHeight` tall when written out needs a second line. */
export function isNameCut(fullHeight, fontScale = 1) {
  const scale = Number(fontScale) > 0 ? Number(fontScale) : 1;

  return fullHeight > NAME_LINE_HEIGHT * scale * 1.5;
}

// Letters measured one by one are not quite as wide as the word they make.
const LETTER_SLACK = 2;

const ZERO_WIDTH_JOINER = 0x200d;

/** What is drawn on top of, or as part of, the letter before it. */
function belongsToLetterBefore(code) {
  return (
    code === ZERO_WIDTH_JOINER ||
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    (code >= 0x1f3fb && code <= 0x1f3ff)
  );
}

/**
 * A name's letters as they are seen: an accent stays on its letter and a joined
 * emoji is one. By hand, because Hermes has no Intl.Segmenter.
 */
export function nameLetters(name) {
  const letters = [];
  let joins = false;

  for (const character of Array.from(name ?? "")) {
    const code = character.codePointAt(0);

    if (letters.length > 0 && (joins || belongsToLetterBefore(code))) {
      letters[letters.length - 1] += character;
    } else {
      letters.push(character);
    }

    joins = code === ZERO_WIDTH_JOINER;
  }

  return letters;
}

/**
 * The start of a name that fits on a line `width` wide with "…" after it, and
 * the middle of that "…". `widths` is each letter's, and the "…"'s last, as
 * measured, so they follow the font and the text size. Null when that cannot be
 * told, and the line is then cut by Text itself.
 */
export function cutName(name, widths = [], width = 0, fontScale = 1) {
  const letters = nameLetters(name);

  if (!(width > 0) || letters.length === 0 || widths.length !== letters.length + 1) {
    return null;
  }

  const room = width - widths[letters.length] - LETTER_SLACK * Math.max(1, fontScale);
  let used = 0;
  let count = 0;

  while (count < letters.length && used + widths[count] <= room) {
    used += widths[count];
    count += 1;
  }

  // All of it fits by this count, though it does not on the screen.
  if (count === 0 || count === letters.length) {
    return null;
  }

  // No space left hanging before the "…".
  while (count > 1 && letters[count - 1].trim() === "") {
    count -= 1;
    used -= widths[count];
  }

  return {
    start: letters.slice(0, count).join(""),
    middle: used + widths[letters.length] / 2,
  };
}

/**
 * Where the "…" is hit: 44 wide around it, never over the dots. With no `cut`
 * the line was cut by Text itself and the "…" is at its end.
 */
export function cutTouchArea(cut, width) {
  const middle = cut ? cut.middle : width - NAME_GAP;
  const right = Math.min(middle + CUT_TOUCH_WIDTH / 2, width + NAME_GAP);

  return { left: Math.max(0, right - CUT_TOUCH_WIDTH), width: CUT_TOUCH_WIDTH };
}
