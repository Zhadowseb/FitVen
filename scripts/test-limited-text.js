// A text with a limit to how large it gets: letters, line height and letter spacing stop at
// the same size. React Native 0.81 on Android only stops the letters (src/Utils/limitedText.js).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");

const { limitedText } = loadAppModule("src/Utils/limitedText.js");
const style = { fontSize: 10, lineHeight: 14, letterSpacing: -0.5, color: "red" };

assert.deepEqual(limitedText({ style, limit: 1.3, fontScale: 2, os: "android" }), {
  allowFontScaling: false,
  style: { fontSize: 13, lineHeight: 18.2, letterSpacing: -0.65, color: "red" },
});
assert.equal(style.fontSize, 10, "the style it was given is left alone");
assert.deepEqual(limitedText({ style: { color: "red" }, limit: 1.3, fontScale: 2, os: "android" }).style, { color: "red" });

for (const as of [
  { limit: 1.3, fontScale: 1, os: "android" },
  { limit: 1.3, fontScale: 1.3, os: "android" },
  { limit: 1.3, fontScale: 2, os: "ios" },
  { limit: undefined, fontScale: 2, os: "android" },
]) {
  assert.equal(limitedText({ style, ...as }), null, JSON.stringify(as));
}

console.log("Limited text: letters and lines stop at the same size.");
