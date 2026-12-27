// Home's layout as it is kept (src/Utils/homeLayout.js, docs/HOME-WIDGETS.md) and
// the edits besides dragging (src/Utils/homeEdits.js).
//
// What would go wrong quietly: a layout that comes back a little different each
// time it is opened, a card from a newer app lost on the first edit, a layout that
// overlaps on another phone, an emptied Home that fills itself again, an old card
// that changes its look by itself, and an Undo that puts back too much or nothing.

const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");

const L = loadAppModule("src/Utils/homeBoard.js");
const W = loadAppModule("src/Utils/homeWidgets.js");
const K = loadAppModule("src/Utils/homeLayout.js");
const E = loadAppModule("src/Utils/homeEdits.js");
const S = loadAppModule("src/Utils/homeStartLayouts.js");

function test(name, run) {
  try {
    run();
  } catch (error) {
    error.message = `${name}: ${error.message}`;
    throw error;
  }
}

const WIDTHS = [320, 360, 412];
const get = (list, id) => list.find((one) => one.id === id);
const close = (a, b) => Math.abs(a - b) < 0.001;
const samePlaces = (a, b) =>
  a.length === b.length &&
  a.every((rect) => {
    const other = get(b, rect.id);

    return other && close(rect.x, other.x) && close(rect.y, other.y) && close(rect.h, other.h);
  });
const noOverlap = (rects) => {
  for (const a of rects) {
    for (const b of rects) {
      if (a.id < b.id) assert.equal(L.overlapArea(a, b), 0, `${a.id} and ${b.id}`);
    }
  }
};
const boardOf = (layout, width) => ({ layout, rects: K.toRects(layout, width), width });
const reopen = (layout) => {
  const { status, layout: read } = K.readLayout(JSON.stringify(layout));

  assert.equal(status, "ok");
  return read;
};

// Friends, two records beside each other, a total on the left, the note, the centre.
const items = () => [
  { id: "friends-1", kind: "friends", size: "W", col: "full", y: 16 },
  { id: "pr-1", kind: "pr", size: "S", look: "E", exercise: "Bench Press", col: "left", y: 172 },
  { id: "pr-2", kind: "pr", size: "S", look: "B", exercise: "Squat", col: "right", y: 172 },
  { id: "total-1", kind: "total", size: "S", look: "D", col: "right", y: 292 },
  { id: "note-1", kind: "note", lines: 6, col: "full", y: 412 },
  { id: "center-1", kind: "center", size: "L", col: "full", y: 622 },
];
const layout360 = (change = {}) => ({ v: 1, width: 360, snap: true, items: items(), ...change });

/* --------------------------------------------------------------- the cards -- */

test("sizes fit the page", () => {
  assert.equal(W.smallCardHeight(159), 104);
  assert.equal(W.smallCardHeight(328), 104);
  assert.equal(W.smallCardHeight(139), 91);

  for (const width of WIDTHS) {
    for (const [kind, widget] of Object.entries(W.HOME_WIDGETS)) {
      for (const size of widget.sizes) {
        const box = W.boxOf({ kind, size: size.key }, width);

        assert.ok(box.w > 0 && box.w <= width && box.h > 0, `${kind} ${size.key} ${width}`);
      }
    }
  }
});

test("a new card has its start look written on it, an old one without is A", () => {
  const looks = Object.fromEntries(
    ["pr", "orm", "streak", "total", "followers"].map((kind) => [kind, W.newItem(kind, { id: "x" }).look])
  );

  assert.deepEqual(looks, { pr: "E", orm: "D", streak: "D", total: "D", followers: "D" });
  assert.equal(W.lookOf({ kind: "pr" }), "A");
  assert.equal(W.lookOf({ kind: "pr", look: "Q" }), "A");
  assert.equal(W.lookOf({ kind: "pr", look: "C" }), "C");
  assert.equal(W.lookOf({ kind: "friends", look: "C" }), null);
  assert.equal("look" in W.newItem("friends", { id: "x" }), false);
});

test("several estimated 1RM, each about its own exercise", () => {
  // As it was kept when there could only be one.
  const old = JSON.stringify({ v: 1, width: 360, snap: true, items: [{ id: "orm-1", kind: "orm", size: "S", look: "D", exercise: "Squat", col: "left", y: 16 }] });
  const { status, layout } = K.readLayout(old);

  assert.equal(status, "ok");
  assert.equal(JSON.stringify(layout), old);

  const boardOf = (from) => ({ layout: from, rects: K.toRects(from, 360), width: 360, text: 1, heights: {} });
  const one = boardOf(layout);

  for (const exercise of ["Squat", " squat ", "SQUAT"]) assert.equal(E.addCard(one, { kind: "orm", exercise, id: "orm-2" }), null, exercise);

  const two = E.addCard(E.addCard(one, { kind: "orm", exercise: "Deadlift", id: "orm-2" }).board, { kind: "pr", exercise: "Squat", id: "pr-1" }).board;

  assert.deepEqual(two.layout.items.map((item) => [item.kind, item.exercise]), [["orm", "Squat"], ["orm", "Deadlift"], ["pr", "Squat"]]);
  assert.deepEqual(K.readLayout(JSON.stringify(two.layout)).layout, two.layout);

  const removed = E.removeCard(two, "orm-1");

  assert.deepEqual(removed.board.layout.items.map((item) => item.id), ["orm-2", "pr-1"]);
  assert.equal(E.undoEdit(removed.board, removed.undo).layout.items.length, 3);
});

test("a tap leads somewhere the app has, and nowhere without an exercise", () => {
  assert.deepEqual(W.tapTarget({ kind: "pr", exercise: "Squat" }), {
    screen: "RecordsExercisePage",
    params: { exerciseName: "Squat" },
  });
  assert.equal(W.tapTarget({ kind: "pr" }), null);
  assert.equal(W.tapTarget({ kind: "center" }, {}), null);
  assert.equal(W.tapTarget({ kind: "from-the-future" }), null);
  // A name from outside is never looked up on Object itself.
  assert.equal(W.isKnownKind("constructor"), false);

  const app = require("node:fs").readFileSync(`${__dirname}/../App.js`, "utf8");

  for (const kind of Object.keys(W.HOME_WIDGET_TAPS)) {
    const { screen } = W.HOME_WIDGET_TAPS[kind]({ kind, exercise: "Squat" }, { gymId: 1 });

    assert.ok(app.includes(`name="${screen}"`), screen);
  }
});

/* ------------------------------------------------------------ kept and read -- */

// Holds for every layout in the list, whatever is in it.
test("every start layout can be read, and is tidy at every width", () => {
  const { START_LAYOUTS, DEFAULT_START_LAYOUT } = S;

  assert.ok(START_LAYOUTS[DEFAULT_START_LAYOUT], "the default is one of them");

  for (const [name, data] of Object.entries(START_LAYOUTS)) {
    const before = JSON.stringify(data);
    const kept = K.readLayout(before);

    assert.equal(kept.status, "ok", name);
    assert.deepEqual(kept.layout, data, `${name}: two cards with one id, or a note out of bounds`);

    for (const item of data.items) {
      assert.ok(W.isKnownKind(item.kind), `${name}: ${item.kind}`);
      assert.ok(item.kind === "note" || W.HOME_WIDGETS[item.kind].sizes.some((size) => size.key === item.size), `${name}: ${item.id}`);
    }

    for (const width of WIDTHS) {
      const start = K.startLayout(width, name);
      const rects = K.toRects(start, width);

      assert.equal(start.width, width);
      assert.equal(rects.length, data.items.length);
      noOverlap(rects);
      for (const item of start.items) assert.ok(close(get(rects, item.id).y, item.y), `${name}: ${item.id}`);
      assert.ok(samePlaces(K.toRects(reopen(K.withPlaces(start, rects, width)), width), rects));
    }

    assert.equal(JSON.stringify(data), before, `${name} was changed by being used`);
  }

  assert.deepEqual(K.startLayout(360, "no such name"), K.startLayout(360));
  assert.deepEqual(K.startLayout(360, "constructor"), K.startLayout(360));
});

test("another start layout is only another entry in the list", () => {
  const layouts = { ...S.START_LAYOUTS, other: layout360({ snap: true }) };

  assert.deepEqual(
    K.startLayout(360, "other", layouts).items.map((item) => item.id).sort(),
    layouts.other.items.map((item) => item.id).sort()
  );
});

test("nothing kept is not the same as an emptied Home", () => {
  for (const nothing of [null, undefined, "", "{", "null", "[]", "7", "{}", '{"v":1}', '{"v":"1","items":[]}', '{"v":0,"items":[]}']) {
    assert.deepEqual(K.readLayout(nothing), { status: "none", layout: null }, String(nothing));
  }

  const empty = K.readLayout('{"v":1,"items":[]}');

  assert.equal(empty.status, "ok");
  assert.deepEqual(empty.layout.items, []);
  assert.deepEqual(K.toRects(empty.layout, 360), []);
});

test("an empty Home is a choice of its own, and always says how to add a widget", () => {
  const empty = K.startLayout(360, "own", { ...S.START_LAYOUTS, own: { v: 1, width: 360, snap: true, items: [] } });

  assert.deepEqual(empty.items, [], "an empty start layout is not swapped for the default");
  assert.equal(K.readLayout(JSON.stringify(empty)).status, "ok");
  assert.equal(K.shownItems(empty).length, 0);

  const only = (...kinds) => ({ v: 1, width: 360, snap: true, items: kinds.map((kind, at) => ({ id: `${at}`, kind, size: "W", col: "full", y: 16 + at * 200 })) });

  assert.equal(K.shownItems(only("friends")).length, 1);
  assert.equal(K.shownItems(only("now"), ["now"]).length, 0, "nothing is drawn, so there is nothing to lift");
  assert.equal(K.shownItems(only("from-a-newer-app")).length, 0);

  // "Build the rest yourself" goes by what is on Home, not by what was picked.
  assert.ok(K.hasOnlyFriends(K.startLayout(360, "own")));
  assert.ok(K.hasOnlyFriends(only("friends", "now"), ["now"]));
  assert.ok(!K.hasOnlyFriends(only("friends", "days")));
  assert.ok(!K.hasOnlyFriends(only("days")));
  assert.ok(!K.hasOnlyFriends(empty));
});

test("a newer layout is not used", () => {
  assert.deepEqual(K.readLayout('{"v":2,"items":[]}'), { status: "newer", layout: null });
  assert.deepEqual(K.readLayout('{"v":2,"cards":{}}'), { status: "newer", layout: null });
});

test("without snapping every place comes back exactly, gaps and all", () => {
  for (const width of WIDTHS) {
    let seed = 3;
    const random = (n) => (seed = (seed * 16807) % 2147483647) % n;

    for (let run = 0; run < 200; run++) {
      let board = boardOf(layout360({ snap: false }), width);

      for (let step = 0; step < 5; step++) {
        const one = board.rects[random(board.rects.length)];
        const target = L.keepInside(
          { ...one, x: random(4000) / 9 - 40, y: random(15000) / 7 - 100 },
          width,
          board.rects
        );
        const rects = L.settle(
          L.whileDragging(board.rects, target, one, null, width),
          target,
          width,
          false
        );

        board = { ...board, layout: K.withPlaces(board.layout, rects, width), rects };
      }

      assert.ok(samePlaces(K.toRects(reopen(board.layout), width), board.rects), `${width} ${run}`);
    }
  }
});

test("with snapping a tidy layout comes back exactly, a room beside a card included", () => {
  const board = boardOf(layout360(), 360);

  assert.deepEqual(
    board.rects.map((rect) => [rect.id, rect.x, rect.y]),
    [["friends-1", 16, 16], ["pr-1", 16, 172], ["pr-2", 185, 172], ["total-1", 185, 292], ["note-1", 16, 412], ["center-1", 16, 622]]
  );
  assert.ok(samePlaces(K.toRects(reopen(K.withPlaces(board.layout, board.rects, 360)), 360), board.rects));
});

test("no place is kept in points across the page", () => {
  const board = boardOf(layout360({ snap: false }), 360);
  const moved = L.settle(board.rects, { ...get(board.rects, "total-1"), x: 90, y: 900 }, 360, false);

  for (const item of K.withPlaces(board.layout, moved, 360).items) {
    assert.ok(["left", "right", "full", "free"].includes(item.col), item.id);
    assert.equal("x" in item, item.col === "free", item.id);
    if (item.col === "free") assert.ok(item.x >= 0 && item.x <= 1);
  }
});

test("on another width the columns follow, rows stay level and spaces stay ordinary", () => {
  for (const snap of [true, false]) {
    for (const width of WIDTHS) {
      const rects = K.toRects(layout360({ snap }), width);
      const half = (width - 42) / 2;

      noOverlap(rects);
      for (const rect of rects) assert.ok(rect.x >= 0 && rect.x + rect.w <= width + 0.01);
      assert.equal(get(rects, "pr-2").x, width - 16 - half);
      assert.equal(get(rects, "pr-1").y, get(rects, "pr-2").y);
      assert.equal(get(rects, "total-1").x, width - 16 - half, "still on the right");
      assert.equal(get(rects, "total-1").y, get(rects, "pr-2").y + W.smallCardHeight(half) + 16);
      assert.equal(get(rects, "note-1").y, get(rects, "total-1").y + W.smallCardHeight(half) + 16);
    }
  }
});

test("random layouts moved between phones never overlap or leave the screen", () => {
  let seed = 19;
  const random = (n) => (seed = (seed * 16807) % 2147483647) % n;

  for (let run = 0; run < 600; run++) {
    const from = WIDTHS[random(3)];
    let board = boardOf(layout360({ snap: run % 2 === 0 }), from);

    for (let step = 0; step < 4; step++) {
      const one = board.rects[random(board.rects.length)];
      const target = L.keepInside({ ...one, x: random(400) - 40, y: random(1200) }, from, board.rects);
      const rects = L.settle(L.whileDragging(board.rects, target, one, null, from), target, from, board.layout.snap);

      board = { ...board, layout: K.withPlaces(board.layout, rects, from), rects };
    }

    for (const width of WIDTHS) {
      const rects = K.toRects(reopen(board.layout), width);

      assert.equal(rects.length, 6);
      noOverlap(rects);
      for (const rect of rects) {
        assert.ok(rect.x >= 0 && rect.x + rect.w <= width + 0.01 && rect.y >= L.TOP - 0.01);
      }
    }
  }
});

test("a broken place or a doubled id loses no card", () => {
  const broken = items();

  delete broken[1].y;
  broken[2].col = "sideways";
  broken[3].id = "friends-1";
  broken[4].lines = "many";

  const layout = reopen(layout360({ items: [null, 7, ...broken] }));
  const rects = K.toRects(layout, 360);

  assert.equal(rects.length, 6);
  assert.equal(new Set(rects.map((rect) => rect.id)).size, 6);
  for (const rect of rects) assert.ok(Object.values(rect).every((value) => typeof value === "string" || Number.isFinite(value)));
  noOverlap(rects);
});

/* ------------------------------------------------- what the app does not know -- */

const future = { id: "moon-1", kind: "moon", size: "Q", tilt: { by: 4 }, col: "full", y: 300 };
const withFuture = () => {
  const layout = layout360({ theme: { from: "later" } });

  layout.items[1].look = "Q";
  layout.items[1].frame = "gold";
  layout.items[5].size = "XXL";
  layout.items.splice(3, 0, future);
  return layout;
};

test("unknown kinds, looks, sizes and fields survive every edit", () => {
  let board = boardOf(reopen(withFuture()), 360);

  assert.equal(get(board.rects, "moon-1"), undefined, "not shown");
  assert.equal(get(board.rects, "center-1").h, 54, "an unknown size is the first one");

  const removed = E.removeCard(board, "note-1");

  board = E.undoEdit(removed.board, removed.undo);
  board = E.stepCard(board, "total-1", -1);
  board = E.resizeCard(board, "pr-1", 1).board;
  board = E.resizeCard(board, "pr-1", 0).board;
  board = E.addCard(board, { kind: "streak", id: "streak-9" }).board;
  board = E.setSnapping(board, false).board;
  board = E.setSnapping(board, true).board;

  const kept = reopen(board.layout);

  assert.deepEqual(get(kept.items, "moon-1"), future);
  assert.deepEqual(kept.theme, { from: "later" });
  assert.equal(get(kept.items, "pr-1").look, "Q");
  assert.equal(get(kept.items, "pr-1").frame, "gold");
  assert.equal(get(kept.items, "center-1").size, "XXL");
  assert.equal(kept.items.length, 8);
});

test("larger text makes the cards that need it taller, and it fits again at the old size", () => {
  assert.equal(W.cardTextScale(0.85), 1);
  assert.equal(W.cardTextScale(2), 1.3);
  assert.equal(W.cardTextScale(undefined), 1);
  assert.equal(W.cardTextScale("1.3"), 1);

  const kinds = ["friends", "steps", "explore", "total", "center"];
  const layoutAt = (text, snap) => {
    let y = 16;
    const list = kinds.map((kind) => {
      const item = { ...W.newItem(kind, { id: `${kind}-1` }), y };

      y += W.boxOf(item, 360, text).h + (snap ? 8 : 21);
      return item;
    });

    return { v: 1, width: 360, text, snap, items: list };
  };

  for (const snap of [true, false]) {
    for (const [from, to] of [[1, 1.3], [1.3, 1], [1.15, 1.3]]) {
      const kept = layoutAt(from, snap);
      const own = K.toRects(reopen(kept), 360, [], from);
      const other = K.toRects(reopen(kept), 360, [], to);

      if (!snap) assert.deepEqual(own.map((rect) => rect.y), kept.items.map((item) => item.y));
      noOverlap(other);
      // The spaces between them are as they were: only the cards grew or shrank.
      const gaps = (rects) => rects.slice(1).map((rect, at) => rect.y - rects[at].y - rects[at].h);

      assert.deepEqual(gaps(other), gaps(own), `${from} to ${to}, snapping ${snap}`);
      assert.equal(get(other, "friends-1").h, W.boxOf({ kind: "friends" }, 360, to).h);

      // Saved there and opened at the first size again.
      const back = K.toRects(reopen(K.withPlaces(kept, other, 360, to)), 360, [], from);

      assert.ok(samePlaces(back, own), `${from} to ${to} and back, snapping ${snap}`);
    }

    // An app that does not know the field keeps it: read as text of size 1.
    const { text: _text, ...older } = layoutAt(1, snap);

    noOverlap(K.toRects(older, 360, [], 1.3));
    assert.ok(samePlaces(K.toRects(older, 360), K.toRects(layoutAt(1, snap), 360)));
  }

  // An edit writes the size it was made at.
  const board = { layout: layoutAt(1, true), rects: K.toRects(layoutAt(1, true), 360, [], 1.3), width: 360, text: 1.3 };

  assert.equal(E.removeCard(board, "total-1").board.layout.text, 1.3);
  assert.equal(E.addCard(E.removeCard(board, "friends-1").board, { kind: "friends", id: "f" }).board.rects.find((rect) => rect.id === "f").h, 158);
});

test("what the cards are given, and which are away", () => {
  const C = loadAppModule("src/Utils/homeCards.js");
  const drawn = ["friends", "steps", "center"];
  const gym = { id: 4, name: "Sample Gym North", shortName: null, imageUrl: null, memberCount: 12 };

  assert.equal(C.centreInitials("sample gym north"), "SG");
  assert.equal(C.centreInitials("  "), "");
  assert.equal(C.centreInitials(null), "");
  assert.equal(C.centreCard({ people: null, gym: null }).state, "loading");
  assert.equal(C.centreCard({ people: null, failed: true, gym: null }).state, "failed", "nobody is asked for a centre they may have");
  assert.equal(C.centreCard({ people: [], gym: null }).state, "empty");

  const centre = C.centreCard({ people: [], gym });

  assert.deepEqual(centre, { state: "ready", data: { gymId: 4, name: "Sample Gym North", photo: null, users: 12 } });
  assert.deepEqual(W.tapTarget({ kind: "center" }, centre.data).params, { gym_id: 4 });

  const away = C.kindsAway({ drawn, hasSteps: true });

  assert.ok(!drawn.some((kind) => away.includes(kind)));
  assert.ok(away.includes("now") && away.includes("days"), "a kind this version cannot draw");
  assert.ok(C.kindsAway({ drawn, hasSteps: false }).includes("steps"));
});

test("the start card and the days card, as drawn", () => {
  const C = loadAppModule("src/Utils/homeCards.js");
  const X = loadAppModule("src/Utils/homeCardTexts.js");
  const { translate } = loadAppModule("src/Localization/i18n.js");
  const t = (key, params) => translate(key, params, "en");
  const now = new Date(2026, 11, 20, 18, 0).getTime();
  const start = (given) => C.startCard(given);
  const never = { days: null, name: "" };
  const params = { workout_id: 3 };

  assert.equal(start({ lastTrained: null }).data.isFirst, false, "not said before it is known");
  assert.deepEqual(X.startTexts(start({ lastTrained: never }).data, t), { title: "Start your first workout", sub: "Strength or a walk" });
  assert.equal(X.startTexts(start({ lastTrained: { days: 2 } }).data, t).title, "Start a workout");
  assert.equal(X.startTexts(start({ lastTrained: never, workout: { isPaused: false, params } }).data, t).title, "Workout in progress");
  assert.equal(X.startTexts(start({ lastTrained: never, workout: { isPaused: true, params } }).data, t).title, "Paused");
  assert.deepEqual(W.tapTarget({ kind: "start" }, { workout: null }), { screen: "NewWorkoutPage" });
  assert.deepEqual(W.tapTarget({ kind: "start" }, { workout: { params } }), { screen: "WorkoutPage", params });

  // The treadmill is named in a build that has it.
  global.__DEV__ = true;
  assert.equal(X.startTexts(start({ lastTrained: never }).data, t).sub, "Strength, walk, treadmill");
  delete global.__DEV__;

  const days = (lastTrained) => X.daysTexts(C.daysCard({ lastTrained }), t, now);

  assert.deepEqual(days(null), { title: "Days since last", sub: "" });
  assert.deepEqual(days(never), { title: "Days since last", sub: "Counts from your first workout" });
  assert.deepEqual(days({ days: 1, name: "Chest and back" }), { title: "day since last", sub: "Chest and back yesterday" });
  assert.equal(days({ days: 0, name: "Legs" }).sub, "Legs today");
  assert.equal(days({ days: 3, name: "" }).title, "days since last");
  assert.equal(X.cardLabel("days", C.daysCard({ lastTrained: never }), t), "Days since last, Counts from your first workout");
});

test("a card that hides itself keeps its place, and is not removed", () => {
  const C = loadAppModule("src/Utils/homeCards.js");

  assert.ok(C.isHidden(C.tipCard({ tip: null })) && !C.isHidden(C.tipCard({ tip: "edit" })));
  assert.ok(!C.isHidden(undefined));

  for (const width of WIDTHS) {
    for (const snap of [true, false]) {
      const layout = { ...K.startLayout(width, "standard"), snap };
      const kept = JSON.stringify(layout);
      const all = K.toRects(layout, width);
      const drawn = K.closeUp(all, ["tip-start"]);

      // Hidden: what is under it stands where it stood, and nothing else moves.
      assert.equal(drawn.length, all.length - 1);
      assert.equal(get(drawn, "days-start").y, get(all, "tip-start").y);
      for (const id of ["friends-start", "start-start", "center-start"]) assert.deepEqual(get(drawn, id), get(all, id));

      // Shown again, then edited and finished without a change: as it was.
      assert.ok(samePlaces(K.closeUp(all, []), all));
      assert.ok(samePlaces(K.toRects(K.withPlaces(layout, all, width), width), all));
      assert.equal(JSON.stringify(layout), kept);

      // Another card removed while it is there: the hidden one is still in the layout.
      const board = E.removeCard({ layout, rects: all, width }, "center-start").board;

      assert.ok(get(board.layout.items, "tip-start"));
      assert.ok(get(K.closeUp(board.rects, ["tip-start"]), "days-start"));

      // Removed is something else: it does not come back when it has something to say.
      const without = E.removeCard({ layout, rects: all, width }, "tip-start").board.layout;

      assert.ok(!without.items.some((item) => item.kind === "tip"));
      assert.ok(!K.toRects(reopen(without), width).some((rect) => rect.id === "tip-start"));
    }
  }

  // "Training now" is as high as its friends need. Whoever comes and goes, the kept
  // places are the same, with snapping and without.
  for (const width of WIDTHS) {
    for (const snap of [true, false]) {
      const layout = reopen({ ...K.startLayout(width, "standard"), snap });
      const at = (h, from = layout) => K.toRects(from, width, [], 1, { now: h });
      const nobody = at(72);

      for (const h of [104, 126]) {
        const some = at(h);

        noOverlap(some);
        assert.equal(get(some, "now-start").h, h);
        assert.equal(get(some, "start-start").y - get(nobody, "start-start").y, h - 72);
        assert.equal(get(some, "days-start").y - get(nobody, "days-start").y, h - 72);
        // Edited while two are training, and opened when nobody is.
        const board = { layout, rects: some, width, heights: { now: h } };
        const edited = E.removeCard(board, "center-start").board;
        const quiet = at(72, reopen(edited.layout));
        const direct = E.removeCard({ layout, rects: nobody, width, heights: { now: 72 } }, "center-start").board;

        assert.equal(edited.heights.now, h, "the next edit knows how high it is");
        assert.ok(samePlaces(quiet, direct.rects), `${width} ${snap} ${h}`);
        // Removed is removed, also when a friend starts training.
        const gone = E.removeCard(board, "now-start").board.layout;

        assert.ok(!at(h, reopen(gone)).some((rect) => rect.id === "now-start"));
        if (snap) assert.equal(get(at(h, reopen(gone)), "start-start").y, get(nobody, "now-start").y);
      }

      assert.ok(samePlaces(at(72, reopen(K.withPlaces(layout, at(104), width))), nobody));
      assert.equal(get(K.closeUp(nobody, ["now-start", "tip-start"]), "start-start").y, get(nobody, "now-start").y);
    }
  }

  // Beside another card there is no place to close, and the last one leaves none.
  const beside = [{ id: "a", x: 16, y: 16, w: 159, h: 104 }, { id: "b", x: 185, y: 16, w: 159, h: 104 }, { id: "c", x: 16, y: 136, w: 328, h: 72 }];

  assert.equal(get(K.closeUp(beside, ["b"]), "c").y, 136);
  assert.equal(K.closeUp(beside, ["c"]).length, 2);
  // Two that hide, one after the other.
  assert.equal(get(K.closeUp([...beside, { id: "d", x: 16, y: 224, w: 328, h: 72 }, { id: "e", x: 16, y: 312, w: 328, h: 72 }], ["c", "d"]), "e").y, 136);
});

test("a card that is away takes no room and is kept", () => {
  const layout = layout360();

  layout.items.splice(1, 0, { id: "now-1", kind: "now", size: "W", col: "full", y: 172 });
  for (const item of layout.items.slice(2)) item.y += 148;

  const shown = K.toRects(layout, 360);
  const away = K.toRects(layout, 360, ["now"]);

  assert.equal(shown.length, 7);
  assert.equal(away.length, 6);
  assert.equal(get(away, "pr-1").y, 172, "the others close up");

  const kept = K.withPlaces(layout, away, 360);

  assert.equal(get(kept.items, "now-1").y, 172);
  noOverlap(K.toRects(kept, 360));
  assert.equal(K.toRects(kept, 360).length, 7);
});

test("the cards are kept in the order they are read", () => {
  const board = boardOf(layout360({ items: items().reverse() }), 360);

  assert.deepEqual(
    K.withPlaces(board.layout, board.rects, 360).items.map((item) => item.id),
    ["friends-1", "pr-1", "pr-2", "total-1", "note-1", "center-1"]
  );
});

/* -------------------------------------------------------------------- edits -- */

for (const snap of [true, false]) {
  const open = (width = 360) => boardOf(layout360({ snap }), width);
  const mode = snap ? "snapping" : "free";

  test(`${mode}: remove and undo at once gives everything back`, () => {
    for (const { id } of items()) {
      const board = open();
      const { board: less, undo } = E.removeCard(board, id);

      assert.equal(get(less.rects, id), undefined);
      assert.equal(get(less.layout.items, id), undefined);
      noOverlap(less.rects);

      const back = E.undoEdit(less, undo);

      assert.ok(samePlaces(back.rects, board.rects), id);
      assert.deepEqual(
        [...back.layout.items].sort((a, b) => (a.id < b.id ? -1 : 1)),
        [...K.withPlaces(board.layout, board.rects, 360).items].sort((a, b) => (a.id < b.id ? -1 : 1))
      );
    }
  });

  test(`${mode}: undo after a move gives the card its old place among the others`, () => {
    const { board: less, undo } = E.removeCard(open(), "note-1");
    const moved = E.stepCard(less, "center-1", -1);
    const back = E.undoEdit(moved, undo);

    assert.equal(back.rects.length, 6);
    noOverlap(back.rects);
    assert.equal(get(back.layout.items, "note-1").lines, 6);
  });

  test(`${mode}: undo does nothing when the card has come back another way`, () => {
    const total = E.removeCard(open(), "total-1");
    const again = E.addCard(total.board, { kind: "total", id: "total-9" });

    assert.equal(E.undoEdit(again.board, total.undo), null);
    assert.equal(E.undoEdit(E.undoEdit(total.board, total.undo), total.undo), null);

    const record = E.removeCard(open(), "pr-1");
    const sameLift = E.addCard(record.board, { kind: "pr", exercise: " bench press", id: "pr-9" });
    const otherLift = E.addCard(record.board, { kind: "pr", exercise: "Deadlift", id: "pr-9" });

    assert.equal(E.undoEdit(sameLift.board, record.undo), null);
    assert.equal(E.undoEdit(otherLift.board, record.undo).rects.length, 7);
  });

  test(`${mode}: the last card can go, and a new one gets a place`, () => {
    let board = open();

    for (const { id } of items()) board = E.removeCard(board, id).board;
    assert.deepEqual(board.rects, []);
    assert.equal(K.readLayout(JSON.stringify(board.layout)).status, "ok");
    board = E.addCard(board, { kind: "followers", id: "f" }).board;
    assert.deepEqual([board.rects[0].x, board.rects[0].y], [16, 16]);
  });

  test(`${mode}: a new card takes the first free place and moves nobody`, () => {
    const board = open();
    const { board: more, id } = E.addCard(board, { kind: "streak", id: "s" });

    assert.deepEqual([get(more.rects, id).x, get(more.rects, id).y], [16, 292], "beside the total");
    for (const rect of board.rects) assert.deepEqual(get(more.rects, rect.id), rect);
    assert.equal(E.addCard(more, { kind: "streak", id: "s2" }), null, "only one of a kind");
    assert.equal(E.addCard(more, { kind: "pr", exercise: "Squat", id: "p" }), null);
  });

  test(`${mode}: wide and narrow again puts everybody back`, () => {
    for (const width of WIDTHS) {
      const board = open(width);
      const lift = { base: board.rects, from: get(board.rects, "pr-2") };
      const wide = E.resizeCard(board, "pr-2", 1, { lift });

      assert.equal(get(wide.board.rects, "pr-2").w, width - 32);
      assert.equal(get(wide.board.layout.items, "pr-2").size, "W");
      noOverlap(wide.board.rects);

      const narrow = E.resizeCard(wide.board, "pr-2", 0, { lift, narrowX: wide.narrowX });

      noOverlap(narrow.board.rects);
      assert.equal(get(narrow.board.rects, "pr-2").x, get(board.rects, "pr-2").x);
      assert.equal(get(narrow.board.layout.items, "pr-2").look, "B");
    }
  });

  test(`${mode}: the note grows a line at a time and stops at its limits`, () => {
    let board = open();

    board = E.resizeCard(board, "note-1", 9).board;
    assert.equal(get(board.rects, "note-1").h, L.noteHeight(9));
    if (snap) assert.equal(get(board.rects, "center-1").y, 622 + 90);
    assert.equal(get(board.rects, "note-1").y, 412, "it grows downwards");
    noOverlap(board.rects);
    assert.equal(get(E.resizeCard(board, "note-1", 99).board.layout.items, "note-1").lines, L.MAX_LINES);
    assert.equal(get(E.resizeCard(board, "note-1", 0).board.layout.items, "note-1").lines, L.MIN_LINES);
    assert.equal(E.resizeCard(board, "total-1", 5), null);
  });

  test(`${mode}: a step up or down passes one card, and the ends stop`, () => {
    for (const width of WIDTHS) {
      for (const { id } of items()) {
        for (const direction of [-1, 1]) {
          let board = open(width);
          let steps = 0;

          for (;;) {
            const order = (list) => list.layout.items.map((item) => item.id).indexOf(id);
            const before = order({ layout: K.withPlaces(board.layout, board.rects, width) });
            const next = E.stepCard(board, id, direction);

            if (!next) {
              assert.equal(before, direction < 0 ? 0 : 5, `${id} stopped at ${before}`);
              break;
            }

            noOverlap(next.rects);
            assert.equal(next.rects.length, 6);
            assert.ok((order(next) - before) * direction > 0, `${id} ${direction} at ${before} (${width})`);
            board = next;
            assert.ok(++steps < 7, "it gets to the end");
          }
        }
      }
    }
  });
}

test("snapping on tidies, and undo turns it off and puts everything back", () => {
  const free = boardOf(layout360({ snap: false }), 360);
  const total = get(free.rects, "total-1");
  const rects = L.settle(free.rects, { ...total, x: 90, y: 1100 }, 360, false);
  const messy = { ...free, rects, layout: K.withPlaces(free.layout, rects, 360) };
  const { board: tidy, undo } = E.setSnapping(messy, true);

  assert.equal(tidy.layout.snap, true);
  assert.ok(samePlaces(L.tidy(tidy.rects, 360), tidy.rects));

  const back = E.undoEdit(tidy, undo);

  assert.equal(back.layout.snap, false);
  assert.ok(samePlaces(back.rects, messy.rects));

  // Something was added meanwhile: only the button goes back.
  const { board: more } = E.addCard(tidy, { kind: "streak", id: "s" });
  const later = E.undoEdit(more, undo);

  assert.equal(later.layout.snap, false);
  assert.ok(samePlaces(later.rects, more.rects));
});

test("snapping off moves nobody and has nothing to undo", () => {
  const board = boardOf(layout360(), 360);
  const { board: off, undo } = E.setSnapping(board, false);

  assert.equal(undo, null);
  assert.equal(off.layout.snap, false);
  assert.deepEqual(off.rects, board.rects);
});

test("a look or an exercise changes one card and nothing else on it", () => {
  const board = boardOf(layout360(), 360);
  const next = E.changeCard(board, "pr-1", { look: "C" });

  assert.deepEqual(get(next.layout.items, "pr-1"), { ...items()[1], look: "C" });
  assert.deepEqual(get(next.layout.items, "pr-2"), items()[2]);
  assert.equal(get(E.changeCard(next, "pr-1", { exercise: "Deadlift" }).layout.items, "pr-1").look, "C");
  assert.deepEqual(next.rects, board.rects);
  assert.equal(E.changeCard(board, "nobody", { look: "C" }), null);
});

console.log("Home layout: kept, read back and edited without losing a card.");
