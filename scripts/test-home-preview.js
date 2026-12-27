// The picture of Home in the first start (src/Pages/HomePage/HomePreview.js), drawn
// with the real cards: outside the navigation, without a tap that does anything, and
// with nothing loaded.
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

function load() {
  stubReactNative({ width: 360 });
  loadAppModule.stubModule("@supabase/supabase-js", inert());
  loadAppModule.stubModule("@react-native-async-storage/async-storage", {
    __esModule: true,
    default: { getItem: async () => null, getAllKeys: async () => [], setItem: async () => {}, multiRemove: async () => {} },
  });
  // What React Navigation does with no container around.
  const outside = () => {
    throw new Error("Couldn't find a navigation object");
  };

  loadAppModule.stubModule("@react-navigation/native", inert({ useNavigation: outside, useFocusEffect: outside, useRoute: outside }));
  loadAppModule.stubModule("expo-sqlite", inert({ useSQLiteContext: outside }));

  return loadAppModule("src/Pages/HomePage/HomePreview.js").default;
}

const HomePreview = load();
const { START_LAYOUTS } = loadAppModule("src/Utils/homeStartLayouts.js");
const { translate } = loadAppModule("src/Localization/i18n.js");
const t = (key, params) => translate(key, params);
const draw = (props) => {
  const drawn = drawTree(React.createElement(HomePreview, { width: 318, ...props }));

  drawn.layout({ width: 360, height: 600 });
  return drawn;
};

for (const name of Object.keys(START_LAYOUTS)) {
  const drawn = draw({ name });
  const nodes = drawn.nodes();
  const [outer, inner] = nodes;

  // One sentence for a screen reader, with every card of the layout in it.
  assert.equal(outer.props.accessible, true);
  for (const { kind } of START_LAYOUTS[name].items) {
    const cardName = t(`home.widgets.names.${kind}`);

    assert.ok(!cardName.includes("home.widgets"), `${kind} has no name`);
    assert.ok(outer.props.accessibilityLabel.includes(cardName), `${name}: ${kind}`);
  }
  assert.equal(inner.props.importantForAccessibility, "no-hide-descendants");
  assert.equal(inner.props.accessibilityElementsHidden, true);

  // No taps reach what is in it, and it does not scroll by itself.
  assert.equal(inner.props.pointerEvents, "none");
  assert.ok(nodes.every((node) => node.type !== "ScrollView"));
  assert.equal(outer.style.width, 318);
  assert.equal(Math.round(outer.style.height), 530);

  // Every card but the one that hides has its place, so none was left out or failed.
  const holders = nodes.filter((node) => node.style?.position === "absolute" && "left" in node.style && node.style.width === 328);

  assert.equal(holders.length, START_LAYOUTS[name].items.filter(({ kind }) => kind !== "now").length, name);
  assert.ok(!drawn.text().includes(t("home.widgets.cardFailed")));
}

const standard = draw({ name: "standard" }).text();

for (const key of ["start.first", "noCentre.title", "tips.edit.title", "days.never"]) {
  assert.ok(standard.includes(t(`home.widgets.${key}`)), key);
}
assert.ok(standard.includes(t("home.sections.nobodyYet")));
assert.ok(standard.includes(t("ask.placeholder")));

assert.ok(!standard.includes(t("home.widgets.names.now")), "nobody trains on a first day");

const chosen = draw({ name: "standard", gymName: "Sample Gym North", showHeader: false }).text();

assert.ok(chosen.includes("Sample Gym North") && !chosen.includes(t("home.widgets.noCentre.title")));
assert.ok(!chosen.includes(t("ask.placeholder")));

const own = draw({ name: "own" }).text();

assert.ok(own.includes(t("home.widgets.restTitle")) && !own.includes(t("home.widgets.tips.edit.title")));

console.log("Home preview: both start layouts are drawn without navigation, taps or loading.");
