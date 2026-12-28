// Editing Home, drawn with the real board, cards and buttons: holding a card, removing,
// undo, sizes, adding, and that what hides itself never changes what is kept
// (src/Pages/HomePage/useHomeEditing.js, Widgets/Editing, Widgets/AddWidgetPage).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, frames, inert, stubReactNative, touch } = require("./lib/drawTree");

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
const useCardDrag = loadAppModule("src/Pages/HomePage/Widgets/Editing/useCardDrag.js").default;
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
  const page = { layout, drag: null, shown: 0, saved: [], went: [], ended: 0, added: [], scrolled: [], home: homeOf(more), editing: null, opened: 0 };
  const boardRef = { current: null };

  function Page() {
    page.drag = useCardDrag();
    page.editing = useHomeEditing({
      boardRef,
      drag: page.drag,
      keep: (next, isDone) => {
        page.layout = next;
        page.shown += 1;
        if (isDone) page.saved.push(next);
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
      drag: page.drag,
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
  page.button = (label) => page.nodes().find((node) => node.props?.accessibilityLabel === label && (node.props.onPress || node.props.onAccessibilityTap));
  page.press = (label) => {
    const { props } = page.button(label);

    (props.onPress ?? props.onAccessibilityTap)();
  };
  page.board = () => page.draw() && boardRef.current;
  // Where a card is drawn, by what it is called: the field over it while Home is edited.
  page.top = (id) => {
    const at = page.board().rects.find((rect) => rect.id === id);

    return at?.y;
  };
  page.kinds = () => page.layout.items.map((item) => item.kind);
  // The card's holder is the one with the two gestures of a card.
  page.holders = () => page.nodes().filter((node) => Array.isArray(node.props?.gesture?.gestures));
  // Where a card is seen right now, not where React thinks it is.
  page.seen = () =>
    page.draw().holders().map((node) => {
      const [{ translateX }, { translateY }] = node.style.transform;

      return { x: translateX, y: translateY, w: node.style.width, h: node.style.height };
    });
  page.holder = (id) => page.holders()[page.board().layout.items.filter((item) => page.editing.isOn || !["now", "tip"].includes(item.kind)).findIndex((item) => item.id === id)];
  return page.draw();
}

const standard = () => L.startLayout(360, "standard");
const own = () => L.startLayout(360, "own");
const removeButton = (page, kind) => page.button(t(`${E}remove`, { name: cardName(kind, t) }));
const field = (page, kind) =>
  page.nodes().find((node) => node.props?.accessibilityLabel === cardName(kind, t) && node.props.accessibilityActions);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function hold() {
  const page = open(standard());
  const tapLabel = () => page.nodes().find((node) => node.props?.onPress && node.props.accessibilityLabel?.startsWith("Start a workout,"));

  assert.equal(page.holders().length, 4, "Training now and the tip hide themselves");
  assert.equal(page.nodes().filter((node) => node.props?.accessibilityLabel?.startsWith("Remove")).length, 0);

  // A tap is the card's own, a finger that moves scrolls, and neither edits.
  let finger = touch(page.holder("start-start"));

  finger.lift();
  finger = touch(page.holder("start-start"));
  finger.move(0, 12);
  finger.rest();
  assert.equal(finger.isActive(), false);
  finger.lift();
  assert.equal(page.draw().editing.isOn, false);

  // Held: all are marked, and nothing has moved yet under the finger.
  const before = page.seen();
  const tap = tapLabel();

  finger = touch(page.holder("start-start"));
  finger.rest();
  assert.equal(page.draw().editing.isOn, true);
  assert.equal(page.editing.chosen, "start-start");
  assert.deepEqual(page.seen(), before, "it is still where the finger is");
  // Letting go is not a tap on what is under it.
  tap.props.onPress();
  assert.deepEqual(page.went, []);

  // Let go: the hidden ones have a place too, and can be removed.
  page.y = 300;
  finger.lift();
  assert.equal(page.draw().holders().length, 6);
  for (const kind of ["friends", "now", "start", "center", "tip", "days"]) assert.ok(removeButton(page, kind), kind);
  assert.ok(page.text().includes(t("home.widgets.now.when")));
  assert.deepEqual(page.scrolled, [88], "what was looked at stays in sight");

  page.editing.end();
  assert.equal(page.draw().holders().length, 4);
  assert.deepEqual(page.saved, [], "nothing was changed, so nothing is kept");
  assert.equal(page.ended, 1);

  tap.props.onPress();
  assert.equal(page.went.length, 1);
}

/** A finger that has rested on a card while Home is edited, until it came loose. */
const take = (node, where) => {
  const finger = touch(node, where);

  finger.rest(G.MOVE_HOLD_MS);
  return finger;
};

const overlaps = (cards) =>
  cards.some((a, i) => cards.some((b, k) => k > i && a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5));

function dragging() {
  // Edited, and the last card is taken to the top: it is under the finger all the way,
  // the others make room, and it is written once, when it is let go.
  const page = open(standard());

  page.editing.start();
  page.draw();

  const from = page.board().rects.find((rect) => rect.id === "days-start");
  let finger = take(page.holder("days-start"));

  assert.equal(finger.isActive(), true, "the page does not scroll under a card that is loose");
  assert.equal(page.draw().editing.chosen, "days-start", "and it is seen that it is");
  finger.move(0, -10);
  assert.equal(page.draw().editing.chosen, "days-start");
  for (let y = 0; y < from.y; y += 20) {
    finger.move(3, -20);
    assert.equal(page.drag.v.y.value, Math.max(16, from.y - y - 20));
  }
  assert.equal(page.shown, 0, "nothing is written while the finger is down");

  const shown = page.seen();

  assert.equal(shown.filter((card) => card.y < 100).length >= 1, true);
  finger.lift();
  assert.equal(page.saved.length, 1);
  assert.equal(page.shown, 1);
  assert.equal(page.draw().kinds()[0], "days");
  assert.equal(page.saved[0].items.length, 6);
  assert.ok(!overlaps(page.seen()));
  // React says the same as the finger did, so nothing jumps after the drop.
  assert.deepEqual(page.seen().map(({ y }) => y).sort((a, b) => a - b), page.board().rects.map(({ y }) => y).sort((a, b) => a - b));

  // Taken away by the phone, by a second finger, or because the editing ended.
  for (const interrupt of [(one) => one.lift(false), (one) => one.second(), () => page.editing.end()]) {
    if (!page.draw().editing.isOn) page.editing.start();
    page.draw();

    const layout = JSON.stringify(page.layout);
    const places = page.seen();

    finger = take(page.holder("friends-start"));
    finger.move(0, 10);
    finger.move(0, 260);
    page.draw();
    interrupt(finger);
    finger.move(0, 90);
    finger.lift();
    if (!page.draw().editing.isOn) page.editing.start();
    assert.equal(JSON.stringify(page.draw().layout), layout);
    assert.deepEqual(page.seen(), places, "everybody is back");
    assert.equal(page.saved.length, 1);
  }

  // A second finger on another card does the same.
  const layoutNow = JSON.stringify(page.draw().layout);

  finger = take(page.holder("friends-start"));
  finger.move(0, 10);
  finger.move(0, 200);
  take(page.holder("days-start"));
  finger.lift();
  assert.equal(JSON.stringify(page.draw().layout), layoutNow);
  assert.equal(page.saved.length, 1);

  // A tap chooses, and a few points is still a tap.
  finger = take(page.holder("center-start"));
  finger.move(2, 2);
  finger.lift();
  assert.equal(page.draw().editing.chosen, "center-start");
  assert.equal(page.saved.length, 1);
}

function swiping() {
  // Home is edited, and a finger that moves on a card has the page: large and small cards,
  // to every side, and however long it then lies still.
  const half = (id, kind, col) => ({ id, kind, size: "S", look: "D", col, y: 16 });
  const halves = { v: 1, width: 360, snap: true, items: [half("a", "streak", "left"), half("b", "total", "right")] };

  assert.ok(G.MOVE_HOLD_MS >= 150 && G.MOVE_HOLD_MS <= 250, "as if it was at once");
  for (const [layout, ids] of [[standard(), ["friends-start", "start-start", "center-start", "days-start"]], [halves, ["a", "b"]]]) {
    for (const id of ids) {
      const page = open(layout);

      page.editing.start();
      page.draw();

      const places = page.seen();
      const nothing = (what) => {
        assert.deepEqual(page.seen(), places, `${id}: ${what}`);
        assert.equal(page.shown, 0, `${id}: ${what}`);
        assert.equal(page.drag.v.id.value, null, `${id}: ${what}`);
      };

      for (const [dx, dy] of [[0, -14], [0, 14], [12, 0], [-9, 9]]) {
        const finger = touch(page.holder(id));

        finger.move(dx, dy);
        assert.equal(finger.scrolls(), true, `${id}: a swipe scrolls`);
        finger.move(dx * 9, dy * 9);
        finger.rest(3000);
        finger.move(dx, dy * 4);
        assert.equal(finger.isActive(), false, "a scroll never becomes a drag");
        nothing("swiped");
        finger.lift();
        assert.equal(page.draw().editing.chosen, null, "and is not a tap");
      }

      // Almost long enough, and then it moves: still the page's.
      let finger = touch(page.holder(id));

      finger.rest(G.MOVE_HOLD_MS - 20);
      finger.move(0, 12);
      finger.rest();
      assert.equal(finger.scrolls(), true);
      finger.lift();
      nothing("too soon");

      // A finger that shakes has not moved.
      finger = touch(page.holder(id));
      finger.rest(G.MOVE_HOLD_MS / 2);
      finger.move(3, -4);
      finger.move(-2, 3);
      finger.rest(G.MOVE_HOLD_MS / 2);
      assert.equal(finger.isActive(), true);
      finger.move(0, 2);
      assert.deepEqual(page.seen(), places);
      // Taken away before it moved: nothing is lifted.
      finger.lift(false);
      nothing("taken away");

      // Two fingers never move a card: on the same one, before and after it came loose, ...
      for (const rest of [0, G.MOVE_HOLD_MS]) {
        finger = touch(page.holder(id));
        finger.rest(rest);
        finger.second();
        finger.rest();
        finger.move(0, 200);
        nothing("two fingers");
        finger.lift();
        nothing("two fingers");
      }

      // ... and on one each, at the same time.
      const other = ids.find((one) => one !== id);
      const fingers = [touch(page.holder(id)), touch(page.holder(other))];

      fingers.forEach((one) => one.rest(G.MOVE_HOLD_MS));
      fingers.forEach((one) => one.move(0, 200));
      nothing("a finger on each");
      fingers.forEach((one) => one.lift());
      nothing("a finger on each");
      assert.equal(page.saved.length, 0);

      // And then one finger that rests has it, as ever.
      finger = take(page.holder(id));
      finger.move(0, 10);
      finger.move(0, 150);
      assert.equal(page.drag.v.id.value, id);
      assert.equal(page.drag.v.moved.value, true);
      finger.lift();
      assert.equal(page.draw().saved.length, 1);
    }
  }

  // The buttons on a card do not wait.
  const page = open(standard());

  page.editing.start();
  touch(page.nodes().find((node) => node.props?.accessibilityLabel === t(`${E}remove`, { name: cardName("days", t) }) && node.props.gesture)).lift();
  assert.equal(page.draw().kinds().includes("days"), false);
}

function draggingInOneGo() {
  // Held and dragged without letting go: what hides itself is not there yet, and still
  // has its place afterwards.
  const page = open(standard());
  const finger = touch(page.holder("center-start"));

  finger.rest();
  page.draw();
  finger.move(0, -10);
  finger.move(0, -150);
  assert.equal(page.draw().holders().length, 4);
  finger.lift();
  assert.equal(page.draw().holders().length, 6);
  assert.equal(page.saved.length, 1);
  assert.deepEqual([...page.kinds()].sort(), ["center", "days", "friends", "now", "start", "tip"]);
  assert.ok(page.kinds().indexOf("center") < page.kinds().indexOf("start"));
  assert.equal(page.kinds()[page.kinds().indexOf("friends") + 1], "now", "Training now is still right under the friends");
  assert.ok(!overlaps(page.board().rects));

  // Every card to many places, with and without snapping: nobody is lost or covered.
  for (const snap of [true, false]) {
    for (const { id } of L.startLayout(360, "standard").items.filter((item) => !["now", "tip"].includes(item.kind))) {
      for (const by of [-400, -90, -30, 45, 170, 500]) {
        const one = open({ ...standard(), snap });
        const drag = touch(one.holder(id));

        drag.rest();
        one.draw();
        drag.move(0, Math.sign(by) * 10);
        drag.move(0, by);
        one.draw();
        drag.lift();
        assert.equal(one.draw().board().rects.length, 6);
        assert.ok(!overlaps(one.board().rects), `${id} ${by} ${snap}`);
        assert.equal(one.saved.length, 1);
      }
    }
  }
}

function halves() {
  // Two halves change sides, and without snapping a card stays where it was let go.
  const item = (id, kind, col, y) => ({ id, kind, size: "S", look: "D", col, y });
  const two = (snap) => ({ v: 1, width: 360, snap, items: [item("a", "streak", "left", 16), item("b", "total", "right", 16)] });

  for (const snap of [true, false]) {
    const page = open(two(snap));

    page.editing.start();
    page.draw();

    const finger = take(page.holder("a"));

    finger.move(10, 0);
    finger.move(150, snap ? 0 : 7);
    finger.lift();

    const at = Object.fromEntries(page.draw().board().rects.map((rect) => [rect.id, rect]));

    assert.equal(at.b.x, 16, "the other takes the empty place");
    if (snap) {
      assert.deepEqual([at.a.x, at.a.y], [360 - 16 - at.a.w, 16]);
    } else {
      assert.deepEqual([at.a.x, at.a.y], [166, 23]);
    }
  }
}

function edges() {
  // Held near the bottom the page scrolls, and the card stays under the finger.
  const page = open(standard());

  page.editing.start();
  page.draw();
  assert.equal(frames.each === null, false);

  const { v } = page.drag;

  v.height.value = 500;
  v.content.value = 900;
  v.top.value = 60;
  frames.scrolled.length = 0;

  const { y } = page.board().rects.find((rect) => rect.id === "start-start");
  const finger = take(page.holder("start-start"), { y: 300 });

  finger.move(0, 10);
  finger.move(0, 500 - 60 - y - 60);
  for (let frame = 0; frame < 12; frame++) frames.each({ timeSincePreviousFrame: 16.7 });
  assert.ok(v.scrollY.value > 0 && frames.scrolled.length > 0);
  assert.equal(v.y.value, y + 500 - 60 - y - 60 + v.scrollY.value);
  for (let frame = 0; frame < 900; frame++) frames.each({ timeSincePreviousFrame: 16.7 });
  assert.equal(v.scrollY.value, 400, "and stops at the end of it");
  finger.lift(false);

  // With a workout's bar over the bottom it begins that much higher up.
  const scrollsAt = (lift, inView) => {
    v.lift.value = lift;
    v.scrollY.value = 0;

    const held = take(page.holder("start-start"), { y: 300 });

    held.move(0, 10);
    held.move(0, inView - 60 - y - 30);
    frames.each({ timeSincePreviousFrame: 16.7 });
    held.lift(false);
    return v.scrollY.value > 0;
  };

  assert.equal(scrollsAt(0, 390), false);
  assert.equal(scrollsAt(72, 390), true);

  // Dropped on the last row, the page has grown to hold it and it is the last card.
  v.lift.value = 72;
  v.scrollY.value = 0;

  const low = take(page.holder("friends-start"));

  low.move(0, 10);
  low.move(0, 700);
  low.lift();
  assert.equal(page.draw().kinds().at(-1), "friends");
  frames.scrolled.length = 0;
  frames.each({ timeSincePreviousFrame: 16.7 });
  assert.deepEqual(frames.scrolled, []);
}

function handle() {
  const page = open(standard());
  const grip = () => page.nodes().find((node) => node.props?.accessibilityLabel === t(`${E}size`) && node.props.gesture);

  page.editing.start("start-start");

  const before = JSON.stringify(page.board().rects);
  let finger = touch(grip());

  // Dragged through the sizes: seen at once, written when it is let go.
  finger.move(0, 50);
  assert.equal(page.draw().saved.length, 0);
  assert.notEqual(JSON.stringify(page.board().rects), before);
  finger.lift();
  assert.equal(page.saved.length, 1);

  const small = JSON.stringify(page.draw().board().rects);

  // Interrupted: the size it had.
  finger = touch(grip());
  finger.move(0, -50);
  assert.notEqual(JSON.stringify(page.draw().board().rects), small);
  finger.lift(false);
  assert.equal(JSON.stringify(page.draw().board().rects), small);
  assert.equal(page.saved.length, 1);
  // A tap is the next one.
  touch(grip()).lift();
  assert.equal(JSON.stringify(page.draw().board().rects), before);
}

// The split's own sideways swipe and Home's hold never both answer. A swipe has moved
// too far to be a hold, on either phone, before the fan takes it.
function theFan() {
  const fan = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/Resources/Components/SplitFan/SplitFan.js"), "utf8");
  const slop = Number(/const DRAG_SLOP = (\d+);/.exec(fan)[1]);

  // Android gives up a hold after 8 points and iPhone after 10.
  assert.ok(slop >= 8);
  assert.ok(/onMoveShouldSetPanResponder/.test(fan) && !/onStartShouldSetPanResponder/.test(fan), "the fan may not take a finger that rests");
  assert.ok(/onPanResponderTerminate:/.test(fan), "a fan whose finger is taken by the hold comes to rest");

  const page = open({ v: 1, width: 360, snap: true, items: [{ id: "q", kind: "quick", size: "L", col: "full", y: 16 }] });
  let finger = touch(page.holder("q"));

  finger.move(12, 0);
  finger.rest();
  assert.equal(page.draw().editing.isOn, false);
  finger = touch(page.holder("q"));
  finger.rest();
  page.draw();

  const content = page.holder("q");
  const isOff = (node) => node && (node.props?.pointerEvents === "none" || isOff(node.parent));

  assert.equal(page.nodes().filter((node) => node.props?.onPress && node.parent && isInside(node, content)).every(isOff), true, "nothing on it answers while it is edited");
}

const isInside = (node, holder) => Boolean(node) && (node === holder || isInside(node.parent, holder));

function removing() {
  for (const kind of ["friends", "now", "start", "center", "tip", "days"]) {
    const page = open(standard());

    page.editing.start();
    page.press(t(`${E}remove`, { name: cardName(kind, t) }));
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
  removeButton(page, "now").props.onAccessibilityTap();
  page.draw().editing.end();
  page.home = homeOf({ training: { people: [friend("Alex")], cheers: {} } });
  assert.ok(!page.text().includes("Alex"));

  // The last one: Home is empty, says so, and has the way back.
  const last = open(own());

  assert.ok(last.button(t("home.widgets.add")), "the button on Build your own");
  last.button(t("home.widgets.add")).props.onPress();
  assert.equal(last.opened, 1);
  last.editing.start();
  removeButton(last, "friends").props.onAccessibilityTap();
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
  field(page, "start").props.onAccessibilityTap();
  assert.equal(page.draw().editing.chosen, "start-start");
  assert.deepEqual(page.went, [], "a tap chooses it and does not open it");
  assert.ok(page.text().includes(t(`${E}sizes.W`)));

  // The handle: the next size, and back to where everybody stood.
  const before = JSON.stringify(page.board().rects);

  page.press(t(`${E}size`));
  assert.ok(page.text().includes(t(`${E}sizes.S`)));
  assert.notEqual(JSON.stringify(page.board().rects), before);
  page.press(t(`${E}size`));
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
  // A screen reader tells the two apart.
  for (const exercise of ["Squat", "Bench Press"]) {
    const title = `${cardName("pr", t)}, ${exercise}`;

    assert.equal(page.nodes().filter((node) => node.props?.accessibilityLabel === t("smallCards.settings.open", { title })).length, 1, title);
  }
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
  assert.deepEqual(added, [["days", null]]);
  // A record and a 1RM are about an exercise, which is asked for first.
  // It is put on Home when the list has left the screen, and not before.
  for (const kind of ["pr", "orm"]) {
    const before = added.length;
    const page = drawTree(
      React.createElement(AddWidgetPage, {
        visible: true,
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
    page.nodes().find((node) => node.props?.accessibilityLabel === t(`${E}addA11y`, { name: cardName(kind, t) })).props.onPress();
    again();
    assert.equal(list().visible, true);
    assert.equal(added.length, before);

    const [{ data }] = row().sections;

    assert.equal(data[0].name, "Squat");
    row().renderItem({ item: data[0] }).props.onPick("Squat");
    assert.equal(added.length, before);
    again();
    assert.equal(list().visible, false);
    assert.deepEqual(added.slice(before), [[kind, "Squat"]]);
    again();
    assert.equal(added.length, before + 1, "once");
  }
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

Promise.resolve()
  .then(() => [hold, swiping, dragging, draggingInOneGo, halves, edges, handle, theFan, removing, comingAndGoing, choosing, adding, thePage, numbers].forEach((run) => run()))
  .then(theWholePage)
  .then(() => console.log("Home editing: hold, drag, remove, undo, size, add and settings, and hiding never changes what is kept."))
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
