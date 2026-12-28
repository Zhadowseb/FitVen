// When a row of choices is wider than its place, and where it then has to stand
// (src/Resources/ThemedComponents/ThemedSegmentedControl.js). Everything in points.

// The border, and the space between it and the first and last choice.
export const ROW_BORDER = 1;
export const ROW_PADDING = 4;
export const ROW_GAP = 2;
export const SEGMENT_PADDING = 13;

// Three measurements, each rounded by itself, against a row that is just as wide as its
// choices. As much too wide is only a little less space after the last one.
const ROW_ROUNDING = 1.5;
// A text that is given less than it needs is folded, so this is smaller.
const TEXT_ROUNDING = 0.5;

/** A row that is `width` wide, whose last choice ends at `end`, both from its left edge. */
export function rowOverflows({ width, end }) {
  return width > 0 && end + ROW_PADDING + ROW_BORDER > width + ROW_ROUNDING;
}

/** Choices that share the row equally: whether one of the `texts` is wider than its share. */
export function shareOverflows({ width, texts }) {
  const inside = width - 2 * (ROW_BORDER + ROW_PADDING) - ROW_GAP * (texts.length - 1);
  const share = inside / texts.length - 2 * SEGMENT_PADDING;

  return width > 0 && texts.some((text) => text > share + TEXT_ROUNDING);
}

const furthest = ({ view, content }) => Math.max(0, content - view);

/** How far a row that scrolls has to be moved for `segment` to stand in the middle, or as near as it goes. */
export function offsetToShow({ segment, view, content }) {
  const middle = segment.x + segment.width / 2 - view / 2;

  return Math.min(Math.max(0, middle), furthest({ view, content }));
}

/** To which sides there is more than is seen. */
export function hiddenSides({ offset, view, content }) {
  return { left: offset > 1, right: offset < furthest({ view, content }) - 1 };
}
