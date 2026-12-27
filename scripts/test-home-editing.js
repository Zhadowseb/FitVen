// Editing Home, drawn with the real board, cards and buttons: holding a card, removing,
// undo, sizes, adding, and that what hides itself never changes what is kept
// (src/Pages/HomePage/useHomeEditing.js, Widgets/Editing, Widgets/AddWidgetPage).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

stubReactNative({ width: 360 });
let kept = null;
const db = { getAllAsync: async () => [], getFirstAsync: async () => null };
loadAppModule.stubModule("@supabase/supabase-js", inert());
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async (key) => (key.startsWith("fitven.home.layout.") ? kept : null), getAllKeys: async () => [], setItem: async () => {}, multiRemove: async () => {}, removeItem: async () => {} },
});
loadAppModule.stubModule("@react-navigation/native", inert({ NavigationContext: React.createContext(), useNavigation: () => ({ navigate() {} }), useFocusEffect: () => {}, useRoute: () => ({}) }));
loadAppModule.stubModule("expo-sqlite", inert({ useSQLiteContext: () => db }));

const HomeBoard = loadAppModule("src/Pages/HomePage/Widgets/HomeBoard/HomeBoard.js").default;
const AddWidgetPage = loadAppModule("src/Pages/HomePage/Widgets/AddWidgetPage/AddWidgetPage.js").default;
const useHomeEditing = loadAppModule("src/Pages/HomePage/useHomeEditing.js").default;
const { HOME_CARDS } = loadAppModule("src/Pages/HomePage/Widgets/homeCards.js");
const L = loadAppModule("src/Utils/homeLayout.js");
const G = loadAppModule("src/Utils/homeEditing.js");
const { WIDGET_GROUPS, HOME_WIDGETS } = loadAppModule("src/Utils/homeWidgets.js");
const { cardName } = loadAppModule("src/Utils/homeCardTexts.js");
const { translate } = loadAppModule("src/Localization/i18n.js");
const t = (key, params) => translate(key, params);
const E = "home.widgets.edit.";

const friend = (id) => ({ id, displayName: id, workoutId: id, activityState: "live" });
const homeOf = (more) => ({
  currentUser: { homeGym: { id: 4, name: "Sample Gym", memberCount: 12 } },
  people: [],
  peopleFailed: false,
  centreFailed: false,
  hasSteps: true,
  lastTrained: { days: 1, name: "Push" },
  splitGroups: [],
  splitMuscles: {},
  hasLoadedSplit: true,
  refreshKey: 0,
  tip: null,
  training: { people: [], cheers: {} },
  small: null,
  whenIdle: (run) => run,
  ...more,
});

/** The page around the board, as WidgetHome has it: what is on it can be changed. */
function open(layout, more = {}) {
  const page = { layout, saved: [], went: [], ended: 0, added: [], scrolled: [], home: homeOf(more), editing: null, opened: 0 };
  const boardRef = { current: null };

  function Page() {
    page.editing = useHomeEditing({
      boardRef,
      keep: (next) => {
        page.layout = next;
        page.saved.push(next);
      },
      scroll: { follow: (howFar) => page.scrolled.push(howFar(page.y ?? 0)), show() {} },
      onAdded: (kind) => page.added.push(kind),
      onEnd: () => (page.ended += 1),
    });

    const navigation = { navigate: page.editing.whenIdle((...to) => page.went.push(to)) };

    return React.createElement(HomeBoard, {
      layout: page.layout,
      home: { ...page.home, navigation },
      editing: page.editing,
      boardRef,
      onAdd: () => (page.opened += 1),
    });
  }

  const drawn = drawTree(React.createElement(Page));

  page.draw = () => {
    // Once for the change, and once for what the board then tells the page.
    drawn.layout({ width: 360, height: 700 });
    drawn.layout({ width: 360, height: 700 });
    return page;
  };
  page.nodes = () => page.draw() && drawn.nodes();
  page.text = () => page.draw() && drawn.text();
  page.button = (label) => page.nodes().find((node) => node.props?.accessibilityLabel === label && node.props.onPress);
  page.board = () => page.draw() && boardRef.current;
  // Where a card is drawn, by what it is called: the field over it while Home is edited.
  page.top = (id) => {
    const at = page.board().rects.find((rect) => rect.id === id);

    return at?.y;
  };
  page.kinds = () => page.layout.items.map((item) => item.kind);
  // The card's holder is the one that listens for a finger.
  page.holders = () => page.nodes().filter((node) => node.props?.onTouchStart);
  return page.draw();
}

const standard = () => L.startLayout(360, "standard");
const own = () => L.startLayout(360, "own");
const removeButton = (page, kind) => page.button(t(`${E}remove`, { name: cardName(kind, t) }));
const field = (page, kind) =>
  page.nodes().find((node) => node.props?.accessibilityLabel === cardName(kind, t) && node.props.accessibilityActions);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const finger = (x, y) => ({ nativeEvent: { pageX: x, pageY: y, touches: [{}] } });

async function hold() {
  const page = open(standard());

  assert.equal(page.holders().length, 4, "Training now and the tip hide themselves");
  assert.equal(page.nodes().filter((node) => node.props?.accessibilityLabel?.startsWith("Remove")).length, 0);

  // A tap opens, a finger that moves scrolls, and neither edits.
  const start = () => page.holders().find((node) => node.style.top === 172);

  start().props.onTouchStart(finger(100, 200));
  start().props.onTouchMove(finger(100, 212));
  await wait(G.HOLD_MS + 40);
  assert.equal(page.editing.isOn, false);
  start().props.onTouchStart(finger(100, 200));
  start().props.onTouchEnd(finger(100, 200));
  await wait(G.HOLD_MS + 40);
  assert.equal(page.editing.isOn, false);

  // Held: all are marked, and nothing has moved yet under the finger.
  const tap = page.nodes().find((node) => node.props?.accessibilityLabel?.startsWith("Start a workout,"));

  start().props.onTouchStart(finger(100, 200));
  await wait(G.HOLD_MS + 40);
  assert.equal(page.draw().editing.isOn, true);
  assert.equal(page.editing.chosen, "start-start");
  assert.equal(page.holders().length, 4);
  assert.ok(start(), "it is still where the finger is");
  // Letting go is not a tap on what is under it.
  tap.props.onPress();
  assert.deepEqual(page.went, []);

  // Let go: the hidden ones have a place too, and can be removed.
  page.y = 300;
  start().props.onTouchEnd(finger(100, 200));
  assert.equal(page.draw().holders().length, 6);
  for (const kind of ["friends", "now", "start", "center", "tip", "days"]) assert.ok(removeButton(page, kind), kind);
  assert.ok(page.text().includes(t("home.widgets.now.when")));
  assert.deepEqual(page.scrolled, [88], "what was looked at stays in sight");
  // Nothing promises a dragging that is not there.
  assert.ok(!page.text().some((line) => /drag|hold/i.test(line)));

  page.editing.end();
  assert.equal(page.draw().holders().length, 4);
  assert.deepEqual(page.saved, [], "nothing was changed, so nothing is kept");
  assert.equal(page.ended, 1);

  tap.props.onPress();
  assert.equal(page.went.length, 1);
}

function removing() {
  for (const kind of ["friends", "now", "start", "center", "tip", "days"]) {
    const page = open(standard());

    page.editing.start();
    removeButton(page, kind).props.onPress();
    assert.ok(!page.kinds().includes(kind));
    assert.equal(page.saved.at(-1).items.length, 5, "the first change keeps the whole layout");
    assert.equal(page.draw().editing.note.text, t(`${E}removed`, { name: cardName(kind, t) }));
    page.editing.undo();
    assert.deepEqual(page.draw().layout.items, open(standard()).editing && L.withPlaces(standard(), open(standard()).board().rects, 360).items);
    assert.equal(page.editing.note, null);
  }

  // Training now is gone for good, also when a friend starts.
  const page = open(standard());

  page.editing.start();
  removeButton(page, "now").props.onPress();
  page.draw().editing.end();
  page.home = homeOf({ training: { people: [friend("Alex")], cheers: {} } });
  assert.ok(!page.text().includes("Alex"));

  // The last one: Home is empty, says so, and has the way back.
  const last = open(own());

  assert.ok(last.button(t("home.widgets.add")), "the button on Build your own");
  last.button(t("home.widgets.add")).props.onPress();
  assert.equal(last.opened, 1);
  last.editing.start();
  removeButton(last, "friends").props.onPress();
  assert.equal(last.draw().editing.isOn, false);
  assert.ok(last.text().includes(t("home.widgets.emptyTitle")));
  last.button(t("home.widgets.add")).props.onPress();
  assert.equal(last.opened, 2);
  last.editing.undo();
  assert.deepEqual(last.draw().kinds(), ["friends"]);
}

function comingAndGoing() {
  const two = { people: [friend("Alex"), friend("Kim")], cheers: {} };
  const page = open(standard());
  const places = () => JSON.stringify(L.withPlaces(page.layout, L.toRects(page.layout, 360, [], 1, { now: 72 }), 360).items);
  const before = places();

  // Nobody, two, edited, and nobody again: the layout never moves.
  page.home = homeOf({ training: two });
  assert.ok(page.text().includes("Alex"));
  page.editing.start("center-start");
  page.draw().editing.end();
  page.home = homeOf();
  page.draw();
  assert.deepEqual(page.saved, []);

  // Something else is changed while two are training.
  page.home = homeOf({ training: two });
  page.draw().editing.start();
  page.draw().editing.snap();
  page.draw().editing.snap();
  page.editing.end();
  page.home = homeOf();
  page.draw();
  assert.equal(places(), before);
}

function choosing() {
  const page = open(standard());

  page.editing.start();
  field(page, "start").props.onPress();
  assert.equal(page.draw().editing.chosen, "start-start");
  assert.deepEqual(page.went, [], "a tap chooses it and does not open it");
  assert.ok(page.text().includes(t(`${E}sizes.W`)));

  // The handle: the next size, and back to where everybody stood.
  const before = JSON.stringify(page.board().rects);

  page.button(t(`${E}size`)).props.onPress();
  assert.ok(page.text().includes(t(`${E}sizes.S`)));
  assert.notEqual(JSON.stringify(page.board().rects), before);
  page.button(t(`${E}size`)).props.onPress();
  assert.equal(JSON.stringify(page.board().rects), before);

  // Without a finger that drags: up, down and remove.
  const act = (kind, actionName) => field(page, kind).props.onAccessibilityAction({ nativeEvent: { actionName } });

  act("start", "up");
  assert.deepEqual(page.draw().kinds().slice(0, 3), ["friends", "start", "now"]);
  act("start", "down");
  assert.deepEqual(page.draw().kinds().slice(0, 3), ["friends", "now", "start"]);
  act("days", "remove");
  assert.ok(!page.draw().kinds().includes("days"));
}

function adding() {
  const page = open(own());

  // From the box, before anything is edited: it lands on Home, chosen.
  assert.equal(page.editing.add("days"), true);
  assert.deepEqual(page.draw().kinds(), ["friends", "days"]);
  assert.equal(page.editing.isOn, true);
  assert.equal(page.editing.chosen, page.layout.items[1].id);
  assert.equal(page.editing.add("days"), false, "one of each");
  assert.equal(page.editing.add("pr", "Squat"), true);
  page.draw();
  assert.equal(page.editing.add("pr", "Bench Press"), true);
  assert.equal(page.draw().editing.add("pr", "squat"), false);
  assert.deepEqual(page.added, ["days", "pr", "pr"]);

  const pr = page.layout.items.find((item) => item.exercise === "Squat");

  assert.equal(pr.look, "E");
  // Two with a gear: it opens the card's settings, and what is picked is kept at once.
  const gears = page.nodes().filter((node) => node.props?.accessibilityLabel === t("smallCards.settings.open", { title: cardName("pr", t) }));

  assert.equal(gears.length, 2);
  page.editing.openSettings(pr.id);
  assert.equal(page.draw().editing.settingsOf, pr.id);
  page.editing.change(pr.id, { look: "B" });
  assert.equal(page.saved.at(-1).items.find((item) => item.id === pr.id).look, "B");
}

function thePage() {
  // Every kind that can be drawn is found on the page, once.
  const grouped = Object.values(WIDGET_GROUPS).flat();

  assert.deepEqual([...grouped].sort(), Object.keys(HOME_WIDGETS).sort());

  const added = [];
  const exercises = new Map([["squat", { name: "Squat", record: 100, oneRepMax: { value: 110, set: { weight: 100, reps: 3 } } }]]);
  const draw = (group, layout) => {
    const drawn = drawTree(
      React.createElement(AddWidgetPage, {
        visible: true,
        group,
        layout,
        width: 360,
        home: { ...homeOf({ small: { numbers: { exercises, streak: null, total: null }, followers: null } }), navigation: { navigate() {} } },
        onAdd: (...what) => added.push(what),
        onClose() {},
      })
    );

    return {
      text: drawn.text(),
      button: (kind) =>
        drawn.nodes().find((node) => node.props?.accessibilityLabel === t(`${E}addA11y`, { name: cardName(kind, t) })),
    };
  };

  for (const [group, kinds] of Object.entries(WIDGET_GROUPS)) {
    const { text, button } = draw(group, own());

    for (const kind of kinds) {
      assert.equal(text.includes(cardName(kind, t)), kind in HOME_CARDS, kind);
      assert.equal(Boolean(button(kind)), kind in HOME_CARDS && kind !== "friends", kind);
    }
    assert.ok(!text.includes(t("home.widgets.cardFailed")), group);
  }

  draw("training", own()).button("days").props.onPress();
  draw("you", own()).button("orm").props.onPress();
  assert.deepEqual(added, [["days", null], ["orm", "Squat"]]);
  // A record is about an exercise, which is asked for first.
  // It is put on Home when the list has left the screen, and not before.
  let isOpen = true;
  const page = drawTree(
    React.createElement(AddWidgetPage, {
      visible: isOpen,
      group: "you",
      layout: own(),
      width: 360,
      home: { ...homeOf({ small: { numbers: { exercises, streak: null, total: null }, followers: null } }), navigation: { navigate() {} } },
      onAdd: (...what) => added.push(what),
      onClose() {},
    })
  );
  const again = () => page.layout({ width: 360, height: 700 });
  const list = () => page.nodes().filter((node) => node.type === "Modal").at(-1).props;
  const row = () => page.nodes().find((node) => node.type === "SectionList").props;

  assert.equal(list().visible, false);
  page.nodes().find((node) => node.props?.accessibilityLabel === t(`${E}addA11y`, { name: cardName("pr", t) })).props.onPress();
  again();
  assert.equal(list().visible, true);
  assert.equal(added.length, 2);

  const [{ data }] = row().sections;

  assert.equal(data[0].name, "Squat");
  row().renderItem({ item: data[0] }).props.onPick("Squat");
  assert.equal(added.length, 2);
  again();
  assert.equal(list().visible, false);
  assert.deepEqual(added.slice(2), [["pr", "Squat"]]);
  again();
  assert.equal(added.length, 3, "once");
}

// The whole page, with a phone that answers nothing: Home still comes, and the button on
// it opens the list of widgets, whether Home has the friends or nothing at all.
async function theWholePage() {
  const WidgetHome = loadAppModule("src/Pages/HomePage/WidgetHome.js").default;

  for (const items of [null, []]) {
    kept = items && JSON.stringify({ v: 1, width: 360, snap: true, items });
    if (!items) kept = JSON.stringify({ ...L.startLayout(360, "own"), picked: true });

    const page = drawTree(React.createElement(WidgetHome));
    const again = () => page.layout({ width: 360, height: 700 });
    const lists = () => page.nodes().filter((node) => node.type === "Modal" && node.props.visible);

    // The tip has half a second to answer.
    for (let turn = 0; turn < 14; turn++) {
      await wait(50);
      again();
    }

    const button = page.nodes().find((node) => node.props?.accessibilityLabel === t("home.widgets.add") || (node.props?.onPress && page.nodes().some((one) => one.text === t("home.widgets.add") && one.parent?.parent === node)));

    assert.ok(button, items ? "on Here is empty" : "on Build your own");
    assert.equal(lists().length, 0);
    button.props.onPress();
    again();
    assert.equal(lists().length, 1);
    assert.ok(page.text().includes(t("home.widgets.groups.social")));
  }
}

function numbers() {
  for (const wide of [true, false]) {
    for (const id of ["friends-1", "a", "total-k3xb"]) {
      const wobble = G.wobbleOf(id, wide);

      assert.ok(wobble.period >= G.WOBBLE.shortest && wobble.period <= G.WOBBLE.longest);
      for (let ms = 0; ms < 700; ms += 13) assert.ok(Math.abs(G.turnAt(ms, wobble)) <= (wide ? 0.55 : 1.1));
    }
  }
  assert.notEqual(G.wobbleOf("a", true).phase, G.wobbleOf("b", true).phase, "not in step");

  // Seen from the top nothing scrolls, and further down the page follows the cards.
  const open_ = [{ id: "a", y: 16, h: 140 }, { id: "now", y: 172, h: 72 }, { id: "b", y: 260, h: 88 }, { id: "c", y: 364, h: 124 }];
  const closed = [open_[0], { ...open_[2], y: 172 }, { ...open_[3], y: 276 }];

  assert.equal(G.followScroll(open_, closed, 0), 0);
  assert.equal(G.followScroll(open_, closed, 280), -88);
  assert.equal(G.followScroll(closed, open_, 200), 88);

  const view = { scrollY: 0, height: 600 };

  assert.equal(G.scrollToCard({ y: 172, h: 88 }, view), null);
  assert.ok(G.scrollToCard({ y: 560, h: 72 }, view) > 0);
  assert.equal(G.scrollToCard({ y: 172, h: 88 }, { ...view, scrollY: 200 }), 144);
}

hold()
  .then(() => [removing, comingAndGoing, choosing, adding, thePage, numbers].forEach((run) => run()))
  .then(theWholePage)
  .then(() => console.log("Home editing: hold, remove, undo, size, add and settings, and hiding never changes what is kept."))
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
