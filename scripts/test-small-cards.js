// Home's five small cards, all twenty-five looks, without a phone: each look is
// a plain description (SmallCards/parts.js), so every one can be built in both
// themes, all accents, all languages, small and large text, narrow and wide,
// with nothing, with little and with very much on it - and looked through for
// what must never be on a card: text outside it or over its name, a missing
// translation, a colour that is not one, a number while it is loading.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const folder = "src/Pages/HomePage/Widgets/SmallCards";

const parts = loadAppModule(`${folder}/parts.js`);
const { buildSmallCard } = loadAppModule(`${folder}/smallCardModel.js`);
const { smallCardPalette } = loadAppModule(`${folder}/palette.js`);
const { Colors, AccentThemes, applyAccentTheme, DEFAULT_ACCENT_THEME } = loadAppModule(
  "src/Resources/GlobalStyling/colors.js"
);
const i18n = loadAppModule("src/Localization/i18n.js");

const KINDS = ["pr", "orm", "streak", "total", "followers"];
const LOOKS = ["A", "B", "C", "D", "E"];
// A phone 320 wide, the drawings' own two, and a wide phone's.
const WIDTHS = [136, 159, 185, 280, 328, 400];

const people = (count) =>
  Array.from({ length: count }, (_, index) => ({
    id: `p${index}`,
    name: null,
    avatarUrl: index % 3 ? null : `https://example.com/${index}.jpg`,
  }));
const LONG_NAME = "Siddende skulderpres med håndvægte";
const DATA = {
  pr: [
    { exercise: "Bench Press", weight: 7.5 },
    { exercise: LONG_NAME, weight: 102.5 },
    { exercise: "Schrägbankdrücken mit Kurzhanteln", weight: 1234.5 },
  ],
  orm: [
    { exercise: "Bench Press", value: 9.5, set: { weight: 7.5, reps: 10 }, trainedBefore: true },
    { exercise: LONG_NAME, value: 102.5, set: { weight: 102.5, reps: 1 }, trainedBefore: true },
    { exercise: "X", value: 1234.5, set: { weight: 1102.5, reps: 12 }, trainedBefore: true },
  ],
  streak: [
    { weeks: 0, thisWeek: 1, goal: 2 },
    { weeks: 1, thisWeek: 2, goal: 2 },
    { weeks: 16, thisWeek: 0, goal: 2 },
    { weeks: 1040, thisWeek: 9, goal: 2 },
  ],
  total: [1, 9, 10, 99, 191, 1000, 12345].map((count) => ({ count })),
  followers: [
    { count: 1, fresh: 1, people: people(1) },
    { count: 14, fresh: 2, people: people(14) },
    { count: 14, fresh: null, people: [] },
    { count: 123456, fresh: 0, people: people(35) },
  ],
};
const EMPTY = {
  pr: [{ exercise: LONG_NAME, weight: null }],
  orm: [
    { exercise: "Bench Press", value: null, set: null, trainedBefore: false },
    { exercise: "Bench Press", value: null, set: null, trainedBefore: true },
  ],
  streak: [{ weeks: 0, thisWeek: 0, goal: 2 }],
  total: [{ count: 0 }],
  followers: [{ count: 0, fresh: null, people: [] }],
};

function casesOf(kind) {
  const cases = [
    ...DATA[kind].map((data) => ({ state: "ready", data })),
    ...EMPTY[kind].map((data) => ({ state: "empty", data })),
    { state: "loading", data: null },
  ];

  if (kind === "pr" || kind === "orm") cases.push({ state: "choose", data: null });
  if (kind === "followers") cases.push({ state: "offline", data: null });

  return cases;
}

const each = (nodes, visit, inside = null) => {
  for (const node of nodes) {
    visit(node, inside);
    if (node.node === "box") each(node.children, visit, node);
  }
};
const eachShape = (shapes, visit) => {
  for (const shape of shapes) {
    visit(shape);
    if (shape.children) eachShape(shape.children, visit);
  }
};
const COLOR = /^(#[0-9a-f]{6}|#[0-9a-f]{8}|none|transparent|rgba?\([\d., ]+\))$/i;
const PLACES = ["left", "top", "bottom", "width", "height", "size", "y", "lineHeight", "radius"];

let built = 0;

function check(card, { kind, look, state, scale, where }) {
  const { frame, background, border, nodes } = card;

  built += 1;
  assert.match(background, COLOR, `${where}: the background is no colour`);
  if (border) assert.match(border, COLOR, `${where}: the edge is no colour`);
  assert(frame.width >= 159, `${where}: laid out narrower than the drawing`);

  let texts = 0;

  each(nodes, (node, inside) => {
    for (const key of PLACES) {
      assert(
        node[key] === undefined || Number.isFinite(node[key]),
        `${where}: ${node.node}.${key} is ${node[key]}`
      );
    }

    if (node.node === "art") {
      eachShape(node.shapes, (shape) => {
        for (const [key, value] of Object.entries(shape)) {
          if (key === "fill" || key === "stroke") assert.match(value, COLOR, `${where}: ${key} ${value}`);
          if (typeof value === "number") assert(Number.isFinite(value), `${where}: ${key} is ${value}`);
          if (typeof value === "string") {
            assert(!/NaN|undefined|Infinity/.test(value), `${where}: ${key} is ${value}`);
          }
        }
      });
      return;
    }

    if (node.node !== "text" && node.node !== "block") return;

    texts += 1;
    assert(node.text.trim(), `${where}: an empty text`);
    assert(!/smallCards\.|undefined|null|NaN|[{}]/.test(node.text), `${where}: says "${node.text}"`);
    assert.match(node.color, COLOR, `${where}: "${node.text}" has no colour`);
    assert(node.size >= 5, `${where}: "${node.text}" is ${node.size}, too small to read`);

    // Inside a box the places are the box's own.
    if (inside) return;

    assert(node.left >= 0, `${where}: "${node.text}" starts outside the card`);
    assert(
      node.left + node.width <= frame.width + 0.5,
      `${where}: "${node.text}" ends outside the card`
    );
  });

  // The name first, and nothing said in its place reaches up into it.
  const blocks = nodes.filter((node) => node.node === "block");
  const name = blocks.find((node) => node.keep);

  if (name && name.top !== undefined && ["choose", "offline"].includes(state)) {
    const under = name.top + name.lineHeight;

    for (const message of blocks.filter((node) => node !== name)) {
      const lines = message.text.split("\n").length;
      const top = message.top ?? parts.CARD_HEIGHT - message.bottom - lines * message.lineHeight;

      assert(top >= under - 0.5, `${where}: "${message.text}" reaches the name`);
      assert(lines <= message.lines, `${where}: "${message.text}" is cut`);
    }
  }

  assert(texts > 0, `${where}: says nothing`);

  if (state === "loading") {
    assert.strictEqual(texts, 1, `${where}: more than the name while loading`);
    each(nodes, (node) => {
      if (node.text) assert(!/\d(?!RM)/.test(node.text), `${where}: "${node.text}" while loading`);
    });
  }
}

for (const accent of Object.keys(AccentThemes)) {
  applyAccentTheme(accent);

  for (const isDark of [true, false]) {
    const colors = smallCardPalette({
      theme: isDark ? Colors.dark : Colors.light,
      lightTheme: Colors.light,
      darkTheme: Colors.dark,
      isDark,
    });

    for (const [name, value] of Object.entries(colors)) {
      if (typeof value === "string") assert.match(value, COLOR, `${accent}: ${name} is ${value}`);
    }

    // The colours do not move anything, so every language is only built in one.
    const languages = accent === DEFAULT_ACCENT_THEME && isDark ? i18n.SUPPORTED_LANGUAGES : ["da"];

    for (const language of languages) {
      i18n.setLanguage(language);

      for (const kind of KINDS) {
        for (const look of LOOKS) {
          for (const { state, data } of casesOf(kind)) {
            for (const width of WIDTHS) {
              for (const fontScale of [0.8, 1, 1.3, 2]) {
                check(
                  buildSmallCard({
                    kind,
                    look,
                    state,
                    data,
                    width,
                    colors,
                    fontScale,
                    t: i18n.t,
                    number: i18n.formatNumber,
                  }),
                  {
                    kind,
                    look,
                    state,
                    where: `${kind} ${look} ${state} ${JSON.stringify(data)?.slice(0, 60)} ${language} ${accent} ${width}pt x${fontScale}`,
                  }
                );
              }
            }
          }
        }
      }
    }
  }
}

applyAccentTheme(DEFAULT_ACCENT_THEME);

/* ------------------------------------------------------- what they say -- */

const colors = smallCardPalette({
  theme: Colors.dark,
  lightTheme: Colors.light,
  darkTheme: Colors.dark,
  isDark: true,
});
const textsOf = (kind, look, state, data) => {
  const said = [];

  each(
    buildSmallCard({ kind, look, state, data, width: 159, colors, t: i18n.t, number: i18n.formatNumber }).nodes,
    (node) => node.text && said.push(node.text.replace(/\n/g, " "))
  );

  return said;
};

i18n.setLanguage("en");

for (const look of LOOKS) {
  assert(
    textsOf("pr", look, "ready", { exercise: "Bench Press", weight: 102.5 }).includes("102.5"),
    `record ${look} does not show the record`
  );
  assert(
    textsOf("orm", look, "ready", DATA.orm[0]).includes("9.5"),
    `1RM ${look} does not show the 1RM`
  );
  assert(textsOf("streak", look, "ready", DATA.streak[2]).includes("16"), `streak ${look}`);
  assert(textsOf("followers", look, "ready", DATA.followers[1]).includes("14"), `followers ${look}`);
  assert(
    textsOf("pr", look, "choose", null).includes(i18n.t("smallCards.chooseExercise")),
    `record ${look} does not ask for an exercise`
  );
  assert(
    textsOf("followers", look, "offline", null).includes(i18n.t("smallCards.followersOffline")),
    `followers ${look} says nothing without a connection`
  );
  assert(
    textsOf("orm", look, "empty", EMPTY.orm[1]).includes(i18n.t("smallCards.noRecentSet")),
    `1RM ${look} does not tell an old set from none`
  );
}

// Somebody who never trained is told what comes, not that they stopped.
for (const language of ["en", "da"]) {
  i18n.setLanguage(language);

  for (const look of LOOKS) {
    const said = textsOf("orm", look, "empty", EMPTY.orm[0]);

    assert(!said.includes(i18n.t("smallCards.noRecentSet")), `${language}: 1RM ${look} for a new person`);
    assert(
      said.includes(i18n.t("smallCards.afterFirstSet")) ||
        said.includes(i18n.t("smallCards.oneRepMaxAfterFirstSet")),
      `${language}: 1RM ${look} does not say what a new person gets`
    );
  }
}

i18n.setLanguage("en");

for (const look of LOOKS) {
  assert(textsOf("pr", look, "empty", EMPTY.pr[0]).includes(i18n.t("smallCards.noRecord")));
}

for (const look of ["B", "C", "D"]) {
  assert(textsOf("total", look, "ready", { count: 191 }).includes("191"), `total ${look}`);
}

// The next goal, and never a goal already reached.
assert(textsOf("total", "B", "ready", { count: 191 }).includes("9 to 200"));
assert(textsOf("total", "B", "ready", { count: 200 }).some((text) => text.endsWith("250")));

/* -------------------------------------------------- the screen reader -- */

const { smallCardLabel } = loadAppModule("src/Utils/smallCardLabel.js");
const label = (kind, state, data) => smallCardLabel(kind, { state, data, t: i18n.t });

assert.match(label("pr", "ready", DATA.pr[1]), /102\.5/);
assert.notStrictEqual(label("orm", "empty", EMPTY.orm[0]), label("orm", "empty", EMPTY.orm[1]));
assert.notStrictEqual(
  label("followers", "ready", DATA.followers[1]),
  label("followers", "ready", DATA.followers[2]),
  "the new followers are not said"
);

for (const language of i18n.SUPPORTED_LANGUAGES) {
  i18n.setLanguage(language);

  for (const kind of KINDS) {
    for (const { state, data } of casesOf(kind)) {
      const said = label(kind, state, data);

      assert(
        said && !/smallCards\.|undefined|null|NaN|[{}]/.test(said),
        `${language}: a ${state} ${kind} card is read as "${said}"`
      );
    }
  }
}

/* ---------------------------------------------------- the pages' rules -- */

for (const file of ["index.js", "SmallCard.js"]) {
  const source = fs.readFileSync(path.join(root, folder, file), "utf8");

  assert(
    !/Pressable|Touchable|hitSlop|\baccessible\b/.test(source),
    `${file} takes taps or speaks: that is its holder's, see docs/HOME-WIDGETS.md`
  );
}

console.log(`Small cards: ${built} cards built and looked through.`);
