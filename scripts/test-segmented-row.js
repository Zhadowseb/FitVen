// A row of choices that is wider than its place scrolls sideways, with the chosen one in
// view and every one within reach, and one that fits is a plain row
// (src/Utils/segmentedRow.js, src/Resources/ThemedComponents/ThemedSegmentedControl.js).
//
// Every place that has such a row, in every language, at 320 and 360 wide and with text up
// to twice the size.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");

const S = loadAppModule("src/Utils/segmentedRow.js");
const { translate } = loadAppModule("src/Localization/i18n.js");
const { WEIGHT_MODES, weightModeLabelKey } = loadAppModule("src/Utils/customExercises.js");
const { EXERCISE_PERIODS, RECORDS_PERIODS } = loadAppModule("src/Utils/recordsInsights.js");

const LANGUAGES = ["en", "da", "sv", "nb", "de", "fr", "es"];
const FONT = 13;
// How wide Android's bold letters are, in thousandths of the text's size.
const LETTERS = {
  "0": 574, "1": 574, "2": 574, "3": 574, "4": 574, "5": 574, "6": 574, "7": 574, "8": 574,
  "9": 574, "a": 535, "b": 563, "c": 521, "d": 563, "e": 540, "f": 358, "g": 571, "h": 560,
  "i": 265, "j": 260, "k": 534, "l": 265, "m": 866, "n": 561, "o": 564, "p": 563, "q": 564,
  "r": 366, "s": 514, "t": 338, "u": 560, "v": 506, "w": 734, "x": 509, "y": 503, "z": 509,
  "A": 672, "B": 638, "C": 654, "D": 650, "E": 563, "F": 549, "G": 682, "H": 706, "I": 292,
  "J": 559, "K": 636, "L": 541, "M": 875, "N": 706, "O": 689, "P": 645, "Q": 689, "R": 641,
  "S": 616, "T": 620, "U": 659, "V": 653, "W": 875, "X": 635, "Y": 619, "Z": 607, " ": 249,
  ".": 290, "-": 394, "/": 371, "æ": 845, "ø": 564, "å": 535, "ä": 535, "ö": 564, "ô": 564, "ü": 560,
  "ß": 632, "é": 540, "è": 540, "ê": 540, "à": 535, "ç": 521, "ñ": 561, "ó": 564, "í": 273,
  "ú": 560, "û": 560, "î": 273, "Å": 672, "Æ": 938, "Ø": 688,
};
const textWidth = (text, scale) =>
  [...text].reduce((sum, letter) => {
    assert.ok(letter in LETTERS, `"${letter}" in "${text}" has no width here`);
    return sum + LETTERS[letter];
  }, 0) * (FONT * scale) / 1000;

const periods = (list, key) => list.map((entry) => `${key}.${entry.key}`);
// Where, how much of the width is something else, and the texts.
const PLACES = {
  "ProfilePage, the look": [70, ["dark", "light", "auto"].map((key) => `profile.appearance.${key}`)],
  ExploreSearchPage: [40, ["all", "gyms", "people"].map((key) => `explore.search.scope.${key}`)],
  "StatisticsOverview and StatisticsDetailPage": [40, periods(RECORDS_PERIODS, "statistics.periods")],
  StepsPage: [40, ["day", "week", "month"].map((key) => `steps.periods.${key}`), "stretch"],
  RecordsExercise: [74, periods(EXERCISE_PERIODS, "records.exercise.periods")],
  MyExercisePage: [40, WEIGHT_MODES.map(weightModeLabelKey)],
  EditProfilePage: [40, ["male", "female"].map((key) => `profile.sex.${key}`)],
  FeedbackModal: [60, ["kindBug", "kindIdea", "kindPraise"].map((key) => `profile.feedbackModal.${key}`)],
};

/** The segments beside each other, each as wide as its text, from `x`. */
function layOut(texts, x) {
  let at = x;

  return texts.map((text) => {
    const segment = { x: at, width: text + 2 * S.SEGMENT_PADDING };

    at += segment.width + S.ROW_GAP;
    return segment;
  });
}

const scrolls = {};

for (const [place, [beside, keys, stretch]] of Object.entries(PLACES)) {
  for (const language of LANGUAGES) {
    for (const phone of [320, 360]) {
      for (const scale of [1, 1.3, 2]) {
        const what = `${place}, ${language}, ${phone}, x${scale}`;
        const width = phone - beside;
        const texts = keys.map((key) => textWidth(translate(key, undefined, language), scale));
        const plain = layOut(texts, S.ROW_BORDER + S.ROW_PADDING);
        const end = plain.at(-1).x + plain.at(-1).width;
        const share = (width - 2 * (S.ROW_BORDER + S.ROW_PADDING) - S.ROW_GAP * (texts.length - 1)) / texts.length;
        const isTooWide = stretch ? S.shareOverflows({ width, texts }) : S.rowOverflows({ width, end });

        scrolls[what] = isTooWide;
        if (!isTooWide) {
          // Seen whole: every choice inside the border, and every text on one line.
          if (stretch) texts.forEach((text) => assert.ok(text + 2 * S.SEGMENT_PADDING <= share + 0.5, what));
          else assert.ok(end <= width - S.ROW_BORDER, what);
          continue;
        }

        const view = width - 2 * S.ROW_BORDER;
        const segments = layOut(texts, S.ROW_PADDING);
        const content = Math.max(view, segments.at(-1).x + segments.at(-1).width + S.ROW_PADDING);

        segments.forEach((segment, index) => {
          const offset = S.offsetToShow({ segment, view, content });
          const sides = S.hiddenSides({ offset, view, content });

          assert.ok(offset >= 0 && offset <= content - view, `${what}: never past the ends`);
          assert.ok(segment.width <= view, `${what}: one choice is never wider than the row`);
          assert.ok(segment.x >= offset && segment.x + segment.width <= offset + view, `${what}: ${index} is seen when it is chosen`);
          // What is outside is told of, and nothing is told of that is not there.
          assert.equal(sides.left, offset > 1, what);
          assert.equal(sides.right, offset + view < content - 1, what);
        });
      }
    }
  }
}

// The two the fault was seen in, and rows that are to be left alone.
assert.equal(scrolls["RecordsExercise, nb, 360, x1"], true);
assert.equal(scrolls["MyExercisePage, de, 320, x1"], true);
for (const place of Object.keys(PLACES)) assert.equal(scrolls[`${place}, en, 360, x1`], false, place);
assert.ok(Object.values(scrolls).some((one) => !one) && Object.values(scrolls).some(Boolean));

// A row that is just as wide as its choices, as the ones that do not fill their place are,
// is not too wide because the phone rounds.
assert.equal(S.rowOverflows({ width: 158, end: 154 }), false);
assert.equal(S.rowOverflows({ width: 158, end: 156 }), true);
assert.equal(S.rowOverflows({ width: 0, end: 154 }), false, "not measured yet");
assert.equal(S.shareOverflows({ width: 0, texts: [40, 40] }), false, "not measured yet");
assert.deepEqual(S.hiddenSides({ offset: 0, view: 200, content: 200 }), { left: false, right: false });

// The control itself, drawn with stand-ins for what is on the phone: too wide, it fades out
// to the very edge on both sides. A phone takes a parent's padding off the width of an Svg
// that is placed absolutely and is "100%" wide, and a browser does not.
{
  const React = require("react");
  const asIs = (names) => Object.fromEntries(names.map((name) => [name, name]));
  const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  // What each component remembers, by its place in the tree.
  const kept = new Map();
  let slots = [];
  let at = 0;
  const slot = (first) => (slots[at] ??= { value: first() }) && slots[at++];
  const useState = (first) => {
    const one = slot(() => (typeof first === "function" ? first() : first));

    return [one.value, (next) => (one.value = typeof next === "function" ? next(one.value) : next)];
  };

  loadAppModule.stubModule("react", {
    ...React,
    useState,
    useRef: (first) => slot(() => ({ current: first })).value,
    useId: () => slot(() => "id").value,
    useContext: (context) => context._currentValue,
    useEffect: () => {},
  });
  // The compiled JSX asks for it by name.
  globalThis.React = React;
  loadAppModule.stubModule("react-native", {
    ...asIs(["ScrollView", "TouchableOpacity", "View", "Text"]),
    AccessibilityInfo: { isReduceMotionEnabled: async () => false, addEventListener: () => ({ remove() {} }) },
    Animated: { View: "View", Text: "Text", Value: class {} },
    Easing: {},
    Platform: { OS: "android", select: (one) => one.android ?? one.default },
    StyleSheet: { create: (styles) => styles, absoluteFill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }, flatten: flat },
    useColorScheme: () => "dark",
    useWindowDimensions: () => ({ width: 360, height: 800, fontScale: 1 }),
  });
  loadAppModule.stubModule("react-native-svg", { __esModule: true, default: "Svg", ...asIs(["Circle", "Defs", "G", "LinearGradient", "Path", "Rect", "Stop"]) });
  loadAppModule.stubModule("@react-native-async-storage/async-storage", { __esModule: true, default: { getItem: async () => null } });

  const Control = loadAppModule("src/Resources/ThemedComponents/ThemedSegmentedControl.js").default;
  const labels = ["1 mnd.", "3 mnd.", "6 mnd.", "1 år", "Alt"];
  const props = { options: labels.map((label) => ({ label, value: label })), value: "3 mnd.", onChange() {} };

  /** Everything that is drawn, outermost first, each with its `parent`. */
  const drawn = () => {
    const nodes = [];
    const draw = (what, parent, where) => {
      if (Array.isArray(what)) return what.forEach((one, index) => draw(one, parent, `${where}/${index}`));
      if (!what?.type) return;
      if (what.type === React.Fragment) return draw(what.props.children, parent, `${where}/f`);

      const here = `${where}/${what.type.name ?? what.type}`;

      if (typeof what.type === "function") {
        const before = [slots, at];

        if (!kept.has(here)) kept.set(here, []);
        [slots, at] = [kept.get(here), 0];

        const made = what.type(what.props);

        [slots, at] = before;
        return draw(made, parent, here);
      }

      const node = { type: what.type, props: what.props, style: flat(what.props.style), parent };

      nodes.push(node);
      draw(what.props.children, node, here);
    };

    draw(React.createElement(Control, props), null, "");
    return nodes;
  };
  const layout = (node, size) => node.props.onLayout({ nativeEvent: { layout: size } });
  const buttons = (nodes) => nodes.filter(({ type }) => type === "TouchableOpacity");
  const fades = (nodes) => nodes.filter(({ type, style }) => type === "Svg" && style.position === "absolute");

  // As wide as its place, and the last choice ends outside.
  let nodes = drawn();

  layout(nodes[0], { width: 286 });
  layout(buttons(nodes).at(-1), { x: 262, width: 43 });
  nodes = drawn();

  const scroller = nodes.find(({ type }) => type === "ScrollView");

  assert.ok(scroller, "it scrolls");
  assert.equal(fades(nodes).length, 0, "nothing is known to be outside yet");
  layout(scroller, { width: 284 });
  scroller.props.onContentSizeChange(310);
  assert.equal(fades(drawn()).length, 1, "more to the right");
  scroller.props.onScroll({ nativeEvent: { contentOffset: { x: 13 } } });
  nodes = drawn();
  assert.equal(fades(nodes).length, 2, "more to both sides");

  const edges = fades(nodes).map((fade) => {
    const { parent, style, props: size } = fade;

    for (const key of Object.keys(parent.style)) assert.doesNotMatch(key, /^padding|^border/, `the fade's parent has ${key}`);
    assert.equal(size.width, "100%");
    assert.equal(size.height, "100%");
    for (const side of ["left", "right", "top", "bottom"]) assert.equal(style[side], 0);
    assert.equal(parent.style.width, 36);
    assert.equal(parent.style.top, 0);
    assert.equal(parent.style.bottom, 0);

    // The arrow is where it was: four points from the edge.
    const arrow = nodes.find((node) => node.type === "Svg" && node !== fade && node.parent.parent === parent);

    assert.equal(arrow.parent.style.paddingHorizontal, 4);
    return ["left", "right"].filter((side) => parent.style[side] === 0).join();
  });

  assert.deepEqual(edges, ["left", "right"]);
}

// Every row in the app is among the places above.
const root = path.join(__dirname, "..", "src");
const files = fs
  .readdirSync(root, { recursive: true })
  .filter((file) => file.endsWith(".js") && fs.readFileSync(path.join(root, file), "utf8").includes("<ThemedSegmentedControl"))
  .map((file) => path.basename(file, ".js"));

assert.ok(files.length >= 8);
for (const file of files) assert.ok(Object.keys(PLACES).some((place) => place.includes(file)), `${file} has a row that is not tested here`);

console.log("Segmented row: scrolls only when it is too wide, with every choice within reach, from 320 wide and up to twice the text.");
