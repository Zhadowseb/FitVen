// The room the exercise's name has on its card. Pure, so it can be tested.

export const NAME_LINE_HEIGHT = 25;
/** Closer in the open card, so two lines fit in a header as tall as the folded one. */
export const OPEN_NAME_LINE_HEIGHT = 22;
/** From the name to what is beside it. */
export const NAME_GAP = 10;
/** Above and below the row, in the card. */
export const HEADER_PADDING = 12;
/** The name stops growing here, as text on a Home card does: beside the buttons there is no room for more. */
export const NAME_MAX_SCALE = 1.3;
const ROW_HEIGHT = 32;
const OPEN_NAME_PADDING = 6;

/**
 * The name's row in a folded card at this text size: as tall as one line or as
 * the arrow beside it, whichever is taller, and the space that puts the line in
 * its middle.
 */
export function nameRow(fontScale = 1) {
  const scale = Math.min(Number(fontScale) > 0 ? Number(fontScale) : 1, NAME_MAX_SCALE);
  const line = NAME_LINE_HEIGHT * scale;
  const height = Math.max(ROW_HEIGHT, Math.ceil(line));

  return { minHeight: height, paddingTop: (height - line) / 2 };
}

/**
 * The same in an open card, whose header has no space around it: at least as
 * tall as the folded card, so a name on one line stays where it was, and taller
 * when the name's lines need it.
 */
export function openNameRow(fontScale = 1) {
  return {
    minHeight: nameRow(fontScale).minHeight + 2 * HEADER_PADDING,
    paddingVertical: OPEN_NAME_PADDING,
  };
}
