// Text that stops growing at a limit, line height and all.
//
// React Native 0.81 on Android holds `maxFontSizeMultiplier` against the letters only
// (TextAttributeProps.setLineHeight and getLetterSpacing do not read it): with the limit
// at 1.3 and the phone at 2, the letters are 1.3 times as large in lines twice as high,
// and what stands in a fixed height is cut. An iPhone limits them all. Pure, so
// scripts/test-limited-text.js runs it in Node.

const SCALED = ["fontSize", "lineHeight", "letterSpacing"];

/**
 * The props that keep a text at `limit` times its own size on a phone set larger than
 * that. `style` is one flat object. A text that is not inside another one must have a
 * `fontSize`, or it is drawn at the phone's own 14 without growing.
 * -> { allowFontScaling, style }, or null when React Native is right as it is: an iPhone,
 * no limit, or a phone at or under it.
 */
export function limitedText({ style, limit, fontScale, os }) {
  if (os !== "android" || !(limit >= 1) || !(fontScale > limit)) {
    return null;
  }

  const sized = { ...style };

  for (const name of SCALED) {
    if (typeof sized[name] === "number") {
      sized[name] *= limit;
    }
  }

  return { allowFontScaling: false, style: sized };
}
