// Where a tap on each of the five small cards leads (HOME_WIDGET_TAPS), through the real
// board: approved, so a change here is a decision and not a slip. And the way back from
// the list of followers. Also what a card says while its number is missing.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative, touch } = require("./lib/drawTree");

stubReactNative({ width: 360 });

const nav = { calls: [], route: {} };
const navigation = Object.fromEntries(
  ["navigate", "replace", "goBack", "setParams"].map((name) => [name, (...what) => nav.calls.push([name, ...what])])
);
const user = { id: "account-a" };

loadAppModule.stubModule("@supabase/supabase-js", inert());
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async () => null, getAllKeys: async () => [], setItem: async () => {}, multiRemove: async () => {}, removeItem: async () => {} },
});
loadAppModule.stubModule("@react-navigation/native", inert({ NavigationContext: React.createContext(), useNavigation: () => navigation, useFocusEffect: () => {}, useRoute: () => nav.route }));
loadAppModule.stubModule("expo-sqlite", inert({ useSQLiteContext: () => ({}) }));

// Signed in: the default of the app's own context, as there is no provider here.
const { createContext } = React;

React.createContext = (initial) =>
  createContext(initial && typeof initial === "object" && "user" in initial ? { ...initial, user } : initial);

const HomeBoard = loadAppModule("src/Pages/HomePage/Widgets/HomeBoard/HomeBoard.js").default;
const useCardDrag = loadAppModule("src/Pages/HomePage/Widgets/Editing/useCardDrag.js").default;
const useHomeEditing = loadAppModule("src/Pages/HomePage/useHomeEditing.js").default;
const { HOME_CARDS } = loadAppModule("src/Pages/HomePage/Widgets/homeCards.js");
const { HOME_WIDGETS, LOOKS } = loadAppModule("src/Utils/homeWidgets.js");
const { translate } = loadAppModule("src/Localization/i18n.js");

const SET = { weight: 90, reps: 6 };
const NUMBERS = {
  exercises: new Map([["squat", { name: "Squat", record: 100, recordAt: 0, oneRepMax: { value: 104.5, set: SET } }]]),
  streak: { weeks: 3, thisWeek: 1, goal: 3 },
  total: { count: 40 },
};
const FOLLOWERS = { state: "ready", data: { count: 14, fresh: 2, people: [] } };

// The approved five, with something to show.
const LEADS = {
  pr: ["RecordsExercisePage", { exerciseName: "Squat" }],
  orm: ["OneRepMaxCalculatorPage", { exerciseName: "Squat", ...SET }],
  streak: ["StatisticsPage", undefined],
  total: ["WorkoutCalendarPage", undefined],
  followers: ["SocialPage", { open: "followers", fromHome: true }],
};

/** Home with one card on it. `tap()` is a tap on it, `card()` its holder. */
function homeWith(item, small, others = [], more = {}, mayFail = false) {
  const went = [];
  const chose = [];
  const boardRef = { current: null };
  let layout = { v: 1, width: 360, snap: true, items: [{ id: "a", col: item.size === "S" ? "left" : "full", y: 16, ...item }, ...others] };
  let editing;

  function Page() {
    const drag = useCardDrag();

    editing = useHomeEditing({ boardRef, drag, keep: (next) => (layout = next), scroll: { follow() {}, show() {} } });

    const home = {
      currentUser: null, people: [], splitGroups: [], splitMuscles: {}, lastTrained: null, tip: null,
      training: { people: [], cheers: {} }, refreshKey: 0, whenIdle: (run) => run, small,
      navigation: { navigate: (...to) => went.push(to) },
      onChooseExercise: (id) => chose.push(id),
      ...more,
    };

    return React.createElement(HomeBoard, { layout, home, editing, drag, boardRef, onAdd() {} });
  }

  const drawn = drawTree(React.createElement(Page), { mayFail });
  const draw = () => drawn.layout({ width: 360, height: 700 });
  const isOff = (node) => Boolean(node) && (node.props?.pointerEvents === "none" || isOff(node.parent));

  draw();
  draw();
  return {
    went,
    chose,
    edit: () => { editing.start(); draw(); },
    text: () => drawn.text(),
    nodes: () => drawn.nodes(),
    // The one that has this text in it.
    button(text) {
      let node = drawn.nodes().find((one) => one.text === text);

      while (node && !node.props?.onPress) node = node.parent;
      return node;
    },
    labels: () => drawn.nodes().map((node) => node.props?.accessibilityLabel),
    chosen: () => (draw(), editing.chosen),
    card: () => (draw(), drawn.nodes().find((node) => Array.isArray(node.props?.gesture?.gestures))),
    // Everything on the card that a finger can press.
    buttons: () => (draw(), drawn.nodes().filter((node) => node.props?.onPress && node.props.accessible !== false && !isOff(node))),
  };
}

const eachCard = (kind, run) => {
  for (const { key: size } of HOME_WIDGETS[kind].sizes) for (const look of LOOKS) run({ kind, size, look });
};

function whereTheyLead() {
  let drawn = 0;

  for (const [kind, [screen, params]] of Object.entries(LEADS)) {
    const exercise = HOME_WIDGETS[kind].exercise ? "Squat" : undefined;

    eachCard(kind, (item) => {
      const home = homeWith({ ...item, exercise }, { numbers: NUMBERS, followers: FOLLOWERS });

      home.buttons()[0].props.onPress();
      assert.deepEqual(home.went, [[screen, params]], JSON.stringify(item));

      // Edited, the same card has nothing to press but what is around it: a tap chooses.
      const edited = homeWith({ ...item, exercise }, { numbers: NUMBERS, followers: FOLLOWERS });

      edited.edit();
      assert.equal(edited.chosen(), null);
      touch(edited.card()).lift();
      assert.equal(edited.chosen(), "a", kind);
      assert.deepEqual(edited.went, []);
      drawn += 1;
    });
  }
  assert.equal(drawn, 8 * 5, "three of them also have a wide card, and all have five looks");
}

// The approved four: loading is the name alone, and only what cannot get its number asks
// for something.
function whatIsMissing() {
  const says = (item, small) => homeWith(item, small).text().join(" ").replace(/\s+/g, " ").trim();
  const choose = translate("smallCards.chooseExercise");
  const offline = translate("smallCards.followersOffline");
  let drawn = 0;

  for (const kind of Object.keys(LEADS)) {
    const about = HOME_WIDGETS[kind].exercise;

    eachCard(kind, (item) => {
      const name = translate(`smallCards.title.${kind}`);
      const note = JSON.stringify(item);
      const with_ = { ...item, exercise: about ? "Squat" : undefined };

      for (const nothing of [null, { numbers: null, followers: null }]) {
        assert.equal(says(with_, nothing), name, note);
      }

      const there = { numbers: NUMBERS, followers: FOLLOWERS };
      const full = says(with_, there);

      // Not read as text: one look draws its number with lamps.
      assert.ok(homeWith(with_, there).nodes().length > homeWith(with_, null).nodes().length, note);
      assert.ok(!full.includes(choose) && !full.includes(offline), note);
      drawn++;

      if (about) {
        // Whether the numbers are there or not: it is the exercise that is missing.
        for (const small of [null, { numbers: NUMBERS, followers: FOLLOWERS }]) {
          const text = says(item, small);

          assert.ok(text.includes(choose) && !/\d{2}/.test(text), `${note} ${text}`);
        }
      }

      if (kind === "followers") {
        assert.ok(says(item, { numbers: NUMBERS, followers: { state: "offline", data: null } }).includes(offline), note);
      }
    });
  }
  assert.ok(drawn >= 25);
}

// A card that cannot be drawn leaves a quiet one in its place, and the rest are as they were.
function oneThatFails() {
  const { total } = HOME_CARDS;
  const { error } = console;
  const errors = [];
  const others = [
    { id: "b", kind: "streak", size: "S", look: "D", col: "right", y: 16 },
    { id: "c", kind: "pr", size: "S", look: "E", col: "left", y: 136, exercise: "Squat" },
  ];
  const draw = () => homeWith({ kind: "total", size: "S", look: "D" }, { numbers: NUMBERS, followers: FOLLOWERS }, others, {}, true);
  const places = (page) => page.nodes().filter((node) => Array.isArray(node.props?.gesture?.gestures)).map(({ style: { left, top, width, height } }) => [left, top, width, height]);
  const whole = places(draw());

  console.error = (...what) => errors.push(what);
  HOME_CARDS.total = () => {
    throw new Error("made up");
  };

  try {
    const page = draw();
    const failed = translate("home.widgets.cardFailed");

    assert.equal(page.text().filter((text) => text === failed).length, 1);
    assert.ok(!page.text().includes("40"));
    assert.ok(page.text().includes(translate("smallCards.title.streak")));
    assert.ok(page.text().includes("100") && page.text().includes("3"));
    assert.deepEqual(places(page), whole);
    assert.equal(whole.length, 3);
    assert.ok(errors.length > 0 && errors.every(([what]) => what.includes("the card a")));

    // It can still be taken away.
    page.edit();
    assert.ok(page.labels().includes(translate("home.widgets.edit.remove", { name: translate("smallCards.title.total") })));
  } finally {
    HOME_CARDS.total = total;
    console.error = error;
  }
}

// Two of a kind: each has its own number and leads to its own exercise.
function severalOfAKind() {
  const deadlift = { weight: 150, reps: 3 };
  const numbers = { ...NUMBERS, exercises: new Map([...NUMBERS.exercises, ["deadlift", { name: "Deadlift", record: 160, recordAt: 0, oneRepMax: { value: 165.5, set: deadlift } }]]) };
  const page = homeWith({ kind: "orm", size: "S", exercise: "Squat" }, { numbers, followers: FOLLOWERS }, [
    { id: "b", kind: "orm", size: "S", look: "D", col: "right", y: 16, exercise: "Deadlift" },
  ]);
  const buttons = page.buttons();

  assert.ok(page.text().includes("104.5") && page.text().includes("165.5"));
  buttons.forEach((button) => button.props.onPress());
  assert.deepEqual(page.went, [LEADS.orm, [LEADS.orm[0], { exerciseName: "Deadlift", ...deadlift }]]);
  assert.equal(new Set(buttons.map((button) => button.props.accessibilityLabel)).size, 2);

  // Told apart by a screen reader while Home is edited, too.
  page.edit();
  for (const exercise of ["Squat", "Deadlift"]) {
    const name = `${translate("smallCards.title.orm")}, ${exercise}`;

    assert.ok(page.labels().includes(name), name);
    assert.ok(page.labels().includes(translate("home.widgets.edit.remove", { name })));
  }
}

function seeAllFriends() {
  const people = ["b", "c", "d", "e", "f"].map((id) => ({ id, displayName: id, activityState: "rest" }));
  const page = homeWith({ kind: "friends", size: "W" }, null, [], { people });

  page.button(translate("common.seeAll")).props.onPress();
  assert.deepEqual(page.went, [["SocialPage", { open: "following", fromHome: true }]]);
}

function withNothingYet() {
  const none = { numbers: { exercises: new Map(), streak: { weeks: 0, thisWeek: 0, goal: 3 }, total: { count: 0 } }, followers: { state: "empty", data: { count: 0, fresh: 0, people: [] } } };

  for (const kind of ["pr", "orm"]) {
    eachCard(kind, (item) => {
      // No exercise: it is chosen, and no page is opened.
      const home = homeWith(item, none);

      home.buttons()[0].props.onPress();
      assert.deepEqual(home.chose, ["a"], JSON.stringify(item));
      assert.deepEqual(home.went, []);
    });
  }

  // An exercise that has not been trained: its own page, and an empty calculator.
  const after = (kind, exercise) => {
    const home = homeWith({ kind, size: "S", exercise }, none);

    home.buttons()[0].props.onPress();
    return home.went;
  };

  assert.deepEqual(after("pr", "Squat"), [LEADS.pr]);
  assert.deepEqual(after("orm", "Squat"), [[LEADS.orm[0], undefined]]);
  for (const kind of ["streak", "total", "followers"]) assert.deepEqual(after(kind), [LEADS[kind]]);
}

/* ------------------------------------------------------------------ the way back -- */

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

async function backFromTheFollowers() {
  const { socialService } = loadAppModule("src/Services/index.js");

  socialService.getFollowCounts = async () => ({ followers: 1, following: 0 });
  socialService.getFollowing = async () => [];
  socialService.getFollowers = async () => [{ id: "b", username: "sam", displayName: "Sam" }];

  const SocialPage = loadAppModule("src/Pages/SocialPage/SocialPage.js").default;
  const open = async (params) => {
    nav.calls = [];
    nav.route = { params };

    const page = drawTree(React.createElement(SocialPage));

    for (let turn = 0; turn < 4; turn++) {
      await wait(5);
      page.layout({ width: 360, height: 700 });
    }
    nav.calls = nav.calls.filter(([name]) => name !== "setParams");
    return page;
  };
  // Android's back button is the modal's onRequestClose.
  const back = (page) => page.nodes().find((node) => node.type === "Modal" && node.props.visible).props.onRequestClose();
  const sam = (page) => page.nodes().find((node) => node.props?.accessibilityHint === translate("publicProfile.opensProfile"));

  back(await open({ open: "followers", fromHome: true }));
  assert.deepEqual(nav.calls, [["goBack"]], "from Home it is one step back to Home");
  sam(await open({ open: "followers", fromHome: true })).props.onPress();
  assert.deepEqual(nav.calls, [["replace", "PublicProfilePage", { userId: "b" }]], "and from a profile too");

  // The friends' "See all" is the other list from Home, and behaves the same.
  back(await open({ open: "following", fromHome: true }));
  assert.deepEqual(nav.calls, [["goBack"]]);

  // From the profile page it is as it was.
  back(await open({ open: "followers" }));
  assert.deepEqual(nav.calls, []);
  sam(await open({ open: "followers" })).props.onPress();
  assert.deepEqual(nav.calls, [["navigate", "PublicProfilePage", { userId: "b" }]]);
}

// The other four are ordinary pages on top of Home, which stays where it is under them:
// the header's arrow goes back, and nothing takes the phone's back button or the swipe.
function backFromTheRest() {
  const app = read("App.js");

  for (const [kind, [screen]] of Object.entries(LEADS)) {
    const line = app.split("\n").find((one) => one.includes(`name="${screen}"`));

    assert.ok(line, screen);
    assert.ok(!/gestureEnabled|presentation/.test(line), screen);
    if (kind === "followers") continue;

    const page = read(`src/Pages/${screen}/${screen}.js`);

    // Its own top bar is as good, when that has the way back.
    const hasArrow = /<ThemedHeader/.test(page) || /onBack=\{\(\) => navigation\.goBack\(\)\}/.test(page);

    assert.ok(hasArrow && !/showBack=\{false\}/.test(page), screen);
    assert.ok(!/BackHandler|beforeRemove|gestureEnabled/.test(page), screen);
  }
}

Promise.resolve()
  .then(whereTheyLead)
  .then(whatIsMissing)
  .then(oneThatFails)
  .then(severalOfAKind)
  .then(seeAllFriends)
  .then(withNothingYet)
  .then(backFromTheRest)
  .then(backFromTheFollowers)
  .then(() => {
    console.log("Home taps: the five small cards lead where they should, and back is Home.");
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
