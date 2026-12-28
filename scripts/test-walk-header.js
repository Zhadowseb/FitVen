// The top of the walk screen: on a narrow phone the title used to be cut to "…" beside
// Auto pause.

const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");

// JSX compiles to React.createElement; the app gets React from Metro.
global.React = require("react");

let width = 0;

loadAppModule.stubModule("react-native", {
  StyleSheet: { create: (styles) => styles, absoluteFillObject: {} },
  Text: "Text",
  View: "View",
  useColorScheme: () => "dark",
  useWindowDimensions: () => ({ width }),
});

const { default: WalkHeader, NARROW_HEADER } = loadAppModule(
  "src/Pages/WorkoutPage/WorkoutTypes/Walk/WalkHeader.js"
);

const childrenOf = (node) => [node?.props?.children].flat(Infinity).filter(Boolean);
const buttons = { back: "back", autoPause: "autoPause", options: "options" };

/** -> { row, below, texts }: what stands in the header, what is under it, and its texts. */
function draw(at, given = {}) {
  width = at;

  const [header, below = null] = childrenOf(
    WalkHeader({ eyebrow: "Workout", title: "Spaziergang", ...buttons, ...given })
  );
  const row = childrenOf(header);

  return {
    row: row.map((child) => (typeof child === "string" ? child : "title")),
    below: below && childrenOf(below),
    texts: childrenOf(row.find((child) => typeof child !== "string")),
  };
}

assert.equal(NARROW_HEADER, 360, "360 and wider are as they were");

for (const at of [360, 390, 430]) {
  const { row, below, texts } = draw(at);

  assert.deepEqual(row, ["back", "title", "autoPause", "options"], `${at}`);
  assert.equal(below, null);
  assert.ok(texts.every(({ props }) => !("adjustsFontSizeToFit" in props)));
}

for (const at of [320, 359]) {
  const { row, below, texts } = draw(at);

  assert.deepEqual(row, ["back", "title", "options"], `${at}: nothing beside the title takes its room`);
  assert.deepEqual(below, ["autoPause"], "still there, on its own row");
  assert.equal(texts.length, 2);
  assert.ok(
    texts.every(({ props }) => props.adjustsFontSizeToFit && props.minimumFontScale === 0.6 && props.numberOfLines === 1),
    "large text gets smaller before it is cut"
  );
}

// A walk that is done has no Auto pause, and no empty row for it.
assert.equal(draw(320, { autoPause: null }).below, null);
assert.deepEqual(draw(390, { autoPause: null }).row, ["back", "title", "options"]);

console.log("Walk header: the title has its own row on a narrow phone, and wider ones are as before.");
