// The row of interval numbers above the treadmill's main card
// (TreadmillLive.js). Every interval is on one line, across the whole width:
// the numbers share what the rest bar leaves, and they only get smaller when
// a share is too narrow for them at full size.
//
// Pure: the screen measures the row and passes its width in.

export const NUMBER_ROW_FONT_SIZE = 18;
export const NUMBER_ROW_MIN_FONT_SIZE = 8;

// The bar that fills up during a rest, in front of the interval that comes
// next: 44 wide when there is room, less on a crowded row.
const REST_TRACK_WIDTH = 44;
const REST_TRACK_MIN_WIDTH = 16;
const REST_TRACK_MARGIN = 6;

// A digit of the heavy tabular face is about 0.62 of the font size wide, and
// the ring around the current number adds about two thirds of it: 34 for two
// digits at 18, the ring the row has always had.
const DIGIT_WIDTH = 0.62;
const RING_PADDING = 0.67;
const RING_HEIGHT = 2.1;

function ringWidth(fontSize, digits) {
  return fontSize * (DIGIT_WIDTH * digits + RING_PADDING);
}

/**
 * Sizes for a row `width` wide holding `count` numbers, the highest being
 * `maxNumber`, with the rest bar in it or not. Before the row has been
 * measured (`width` 0), the full sizes.
 *
 * { slotWidth, fontSize, cellWidth, cellHeight, trackWidth, trackMargin }
 */
export function numberRowLayout({ width, count, maxNumber, withRestTrack = false }) {
  const digits = String(Math.max(1, Math.trunc(Number(maxNumber)) || 1)).length;
  const fullCell = ringWidth(NUMBER_ROW_FONT_SIZE, digits);
  const usable = Math.max(0, Number(width) || 0);
  const slots = Math.max(0, Math.trunc(Number(count)) || 0);

  const full = {
    slotWidth: fullCell,
    fontSize: NUMBER_ROW_FONT_SIZE,
    cellWidth: Math.round(fullCell),
    cellHeight: Math.round(NUMBER_ROW_FONT_SIZE * RING_HEIGHT),
    trackWidth: withRestTrack ? REST_TRACK_WIDTH : 0,
    trackMargin: withRestTrack ? REST_TRACK_MARGIN : 0,
  };

  if (usable === 0 || slots === 0) {
    return full;
  }

  // The bar gives way first: never more than a tenth of the row.
  const restTrack = Math.max(REST_TRACK_MIN_WIDTH, Math.min(REST_TRACK_WIDTH, Math.floor(usable * 0.1)));
  const trackWidth = withRestTrack ? restTrack : 0;
  const trackMargin = withRestTrack ? REST_TRACK_MARGIN : 0;
  const slotWidth = (usable - trackWidth - trackMargin * 2) / slots;

  // The size is worked out as if the bar were there, so the numbers keep it
  // when a rest begins and ends; only their spacing moves.
  const narrowestSlot = (usable - restTrack - REST_TRACK_MARGIN * 2) / slots;
  const fitting = Math.floor(narrowestSlot / (DIGIT_WIDTH * digits + RING_PADDING));
  const fontSize = Math.max(NUMBER_ROW_MIN_FONT_SIZE, Math.min(NUMBER_ROW_FONT_SIZE, fitting));

  return {
    slotWidth,
    fontSize,
    cellWidth: Math.round(Math.min(slotWidth, ringWidth(fontSize, digits))),
    cellHeight: Math.round(fontSize * RING_HEIGHT),
    trackWidth,
    trackMargin,
  };
}
