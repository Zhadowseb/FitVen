// A card on Home that changes in place, from one state to another, keeps showing what is on
// it. The view is the same one before and after, and is only told what is different.
//
// React Native 0.81 on Android: a border width that is taken away, not set to 0, becomes
// "not a number" there, and a view that hides what runs over its edge measures that edge
// from it. Everything in it is then hidden, while a screen reader still finds it. So a view
// that hides must never lose a width it had (src/Pages/HomePage/Widgets/LargeCards/StartCardStyle.js).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

stubReactNative();
loadAppModule.stubModule("@react-native-async-storage/async-storage", inert());

const { HOME_CARDS } = loadAppModule("src/Pages/HomePage/Widgets/homeCards.js");
const CardHolder = loadAppModule("src/Pages/HomePage/Widgets/CardHolder/CardHolder.js").default;
const { trainingLayout } = loadAppModule("src/Utils/homeTraining.js");
const { translate } = loadAppModule("src/Localization/i18n.js");
const { HOME_WIDGETS, LOOKS } = loadAppModule("src/Utils/homeWidgets.js");
const { SMALL_CARDS } = loadAppModule("src/Pages/HomePage/Widgets/SmallCards/index.js");

const HEIGHT = 88;
const home = { training: { people: [], cheers: {} }, cheering: {}, navigation: {} };

/** The card where it stands on Home. -> { views, text }, `views` by their place in the tree. */
function draw(kind, size, state, reduceMotion, more = {}) {
  const width = size === "S" ? 159 : 328;
  const drawn = drawTree(
    React.createElement(
      CardHolder,
      {
        item: { id: "one", kind, size },
        rect: { id: "one", x: 16, y: 16, w: width, h: HEIGHT },
        pageWidth: 360,
        label: "card",
        onPress() {},
        reduceMotion,
      },
      React.createElement(HOME_CARDS[kind], { kind, size, width, height: HEIGHT, home, look: state.look ?? LOOKS[0], ...state, ...more })
    )
  );

  return {
    views: new Map(drawn.nodes().filter((node) => node.where).map((node) => [node.where, node])),
    text: drawn.text(),
  };
}

/** The views that hide their own content on Android after going from one to the other. */
function hidden(before, after) {
  const empty = [];

  for (const [where, { style }] of after.views) {
    const had = before.views.get(where)?.style;
    const lost = Object.keys(had ?? {}).filter(
      (key) => /^border\w*Width$/.test(key) && had[key] !== undefined && style[key] === undefined
    );

    if (lost.length && ["hidden", "scroll"].includes(style.overflow)) empty.push(where);
  }

  return empty;
}

// It has to be able to see it at all.
const viewOf = (style) => ({ views: new Map([["box", { style }]]) });

assert.deepEqual(hidden(viewOf({ borderWidth: 1.5 }), viewOf({ overflow: "hidden" })), ["box"]);
assert.deepEqual(hidden(viewOf({ borderWidth: 1.5 }), viewOf({ overflow: "hidden", borderWidth: 0 })), []);

function everyChange(kind, sizes, states) {
  const names = Object.keys(states);

  for (const size of sizes) {
    for (const reduceMotion of [false, true]) {
      const drawn = Object.fromEntries(names.map((name) => [name, draw(kind, size, states[name], reduceMotion)]));

      for (const from of names) {
        for (const to of names) {
          assert.deepEqual(
            hidden(drawn[from], drawn[to]),
            [],
            `${kind} ${size}, ${from} -> ${to}${reduceMotion ? ", reduced motion" : ""}: empty on Android`
          );
        }
      }
    }
  }
}

/* ------------------------------------------------------------- the start card -- */

const workout = { isPaused: false, params: { workout_id: 7 } };
const start = {
  start: { state: "ready", data: { workout: null, isFirst: false } },
  first: { state: "ready", data: { workout: null, isFirst: true } },
  running: { state: "ready", data: { workout, isFirst: false } },
  paused: { state: "ready", data: { workout: { ...workout, isPaused: true }, isFirst: false } },
};

everyChange("start", ["L", "S"], start);

// The same view in every state, or the comparison above says nothing.
for (const size of ["L", "S"]) {
  const boxes = Object.values(start).map((state) =>
    [...draw("start", size, state, false).views].find(([, node]) => node.style.overflow === "hidden")
  );

  assert.equal(new Set(boxes.map(([where]) => where)).size, 1);
  assert.deepEqual(boxes.map(([, node]) => node.style.borderWidth), [0, 0, 1.5, 1.5]);
}

/* ---------------------------------------------- the other cards that change -- */

everyChange("days", ["L"], {
  loading: { state: "loading", data: null },
  empty: { state: "empty", data: null },
  ready: { state: "ready", data: { days: 2, name: "Sample workout" } },
});

const centre = { gymId: 1, name: "Sample Centre", photo: null, users: null };

everyChange("center", ["L", "S"], {
  loading: { state: "loading", data: null },
  empty: { state: "empty", data: null },
  failed: { state: "failed", data: null },
  ready: { state: "ready", data: centre },
  picture: { state: "ready", data: { ...centre, photo: "https://example.com/a.jpg", users: 12 } },
});

everyChange("tip", ["L"], {
  none: { state: "hidden", data: null },
  friend: { state: "ready", data: { tip: "friend" } },
  look: { state: "ready", data: { tip: "look" } },
});

const people = ["one", "two", "three"].map((id) => ({ id, displayName: `Friend ${id}` }));
const cheerLabel = translate("cheers.presets.goodWorkout");
const now = (count) => ({
  state: "ready",
  data: { people: people.slice(0, count), cheers: {}, layout: trainingLayout({ count, cheerLabel, pageWidth: 360 }) },
});

everyChange("now", ["L"], { nobody: { state: "hidden", data: null }, one: now(1), two: now(2), three: now(3) });

const set = { weight: 90, reps: 5 };
const SMALL = {
  pr: { exercise: "Squat", weight: 100 },
  orm: { exercise: "Squat", value: 104.5, set },
  streak: { weeks: 3, thisWeek: 1, goal: 3 },
  total: { count: 40 },
  followers: { count: 14, fresh: 2, people: [] },
};

assert.deepEqual(Object.keys(SMALL), Object.keys(SMALL_CARDS), "every small card the app has");

// Every small card in every look it has, and from one look to the next.
for (const [kind, data] of Object.entries(SMALL)) {
  for (const [index, look] of LOOKS.entries()) {
    everyChange(kind, HOME_WIDGETS[kind].sizes.map(({ key }) => key), {
      loading: { state: "loading", data: null, look },
      empty: { state: "empty", data: null, look },
      ready: { state: "ready", data, look },
      other: { state: "ready", data, look: LOOKS[(index + 1) % LOOKS.length] },
    });
  }
}

// A card that cannot be drawn is an error here, although Home shows a quiet one instead.
assert.throws(() => draw("streak", "S", { state: "ready", data: SMALL.streak, look: "none" }, false));

console.log("Home card changes: no card loses what is on it when it goes from one state to another, both ways.");
