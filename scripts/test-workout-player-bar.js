// The bar above the tabs while a workout is in progress
// (src/Resources/Components/WorkoutPlayerBar): the line under the workout's
// name - "Bench press · set 3 of 4", "Interval 3 of 6" - and the pause that
// goes to whoever keeps that workout's clock.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

const bar = loadAppModule("src/Utils/workoutPlayerBar.js");
const live = loadAppModule("src/Utils/liveWorkout.js");
const plan = loadAppModule("src/Utils/treadmillPlan.js");

/* ------------------------------------------------------------ strength -- */

const row = (exercise, name, setId, setNumber, done) => ({
  exercise_instance_id: exercise,
  exercise_name: name,
  sets_id: setId,
  set_number: setNumber,
  done,
  set_type: "working",
});

const exercises = live.groupLiveWorkoutRows([
  row(1, "Bench press", 11, 1, 1),
  row(1, "Bench press", 12, 2, 1),
  row(1, "Bench press", 13, 3, 0),
  row(1, "Bench press", 14, 4, 0),
  row(2, "Row", 21, 1, 0),
]);

assert.deepStrictEqual(bar.strengthPosition(exercises), {
  kind: "set",
  exercise: "Bench press",
  number: 3,
  count: 4,
});

const benchDone = live.groupLiveWorkoutRows([
  row(1, "Bench press", 11, 1, 1),
  row(2, "Row", 21, 1, 1),
  row(2, "Row", 22, 2, 0),
]);
assert.deepStrictEqual(
  bar.strengthPosition(benchDone),
  { kind: "set", exercise: "Row", number: 2, count: 2 },
  "a finished exercise hands over to the next one with a set to do"
);

assert.deepStrictEqual(
  bar.strengthPosition(live.groupLiveWorkoutRows([row(1, "Bench press", 11, 1, 1)])),
  { kind: "allDone", count: 1 }
);
assert.strictEqual(bar.strengthPosition([]), null, "no sets, no line");

/* ----------------------------------------------------------- treadmill -- */

const timeline = plan.buildTimeline([
  { Run_id: 1, type: "WARMUP", set_number: 1, is_pause: 0, distance: 1, pace: "6:40" },
  { Run_id: 2, type: "WORKING_SET", set_number: 1, is_pause: 0, distance: 0.4, pace: "4:31" },
  { Run_id: 3, type: "WORKING_SET", set_number: 2, is_pause: 1, distance: 0.2, pace: "6:58" },
  { Run_id: 4, type: "WORKING_SET", set_number: 2, is_pause: 0, distance: 0.4, pace: "4:31" },
]);

assert.deepStrictEqual(bar.treadmillPosition({ stepIndex: 0 }, timeline), { kind: "warmup" });
assert.deepStrictEqual(bar.treadmillPosition({ stepIndex: 1 }, timeline), {
  kind: "interval",
  number: 1,
  count: 2,
});
assert.deepStrictEqual(bar.treadmillPosition({ stepIndex: 2 }, timeline), { kind: "rest" });
assert.strictEqual(bar.treadmillPosition({ stepIndex: -1 }, timeline), null, "not started");

/* -------------------------------------------------------------- wiring -- */

const service = read("src/Services/workoutPlayerService.js");

// The pause goes to whoever keeps the clock: the treadmill's and the walk's
// own services, and the row for a strength workout.
assert.match(service, /treadmillService\.pauseWorkout\(/);
assert.match(service, /walkTrackerService\.pauseWalk\(/);
assert.match(service, /restCountUpService\.finishRestCountUp\(/, "a strength pause from the bar leaves a rest counting up");
assert.match(service, /persistWorkoutTimerState\(/);

// A strength screen still open under another one holds the running clock
// and writes it back when the app goes to the background - it has to read
// the clock again when the bar writes it.
const resistance = read("src/Pages/WorkoutPage/WorkoutTypes/Resistance/Resistance.js");
assert.match(
  resistance,
  /subscribeWorkoutDataChanges\(\(scope\) => \{\s*if \(scope === "workouts"\) \{\s*readStoredTimer\(\)/,
  "the strength screen does not hear its clock paused from the bar"
);
assert.match(resistance, /timerStartRef\.current = resolvedTimerStart;/);

// Where you are is read when something moves, not on the 1 s clock tick.
const hook = read("src/Resources/Components/WorkoutPlayerBar/useWorkoutPosition.js");
assert.match(hook, /subscribeWorkoutDataChanges\(/);
assert.match(hook, /treadmillService\.subscribeSessions\(/);

/* ------------------------------------------------------------ floating -- */

// The bar lies over the page, with nothing drawn behind it, and only the bar
// itself takes a touch.
const barStyle = read("src/Resources/Components/WorkoutPlayerBar/WorkoutPlayerBarStyle.js");
const barSource = read("src/Resources/Components/WorkoutPlayerBar/WorkoutPlayerBar.js");
const wrapStyle = barStyle.match(/wrap: \{([^}]*)\}/)[1];

assert.match(wrapStyle, /position: "absolute"/, "the bar takes up a strip of its own again");
assert.doesNotMatch(barSource.match(/style=\{\[styles\.wrap[^\n]*/)[0], /background/i);
assert.match(barSource, /pointerEvents="box-none"\s+onLayout/);
assert.doesNotMatch(
  barSource.match(/styles\.bar,\s*\{([^}]*)\}/)[1],
  /opacity/,
  "a disabled bar would let the page show through it"
);

assert.deepStrictEqual(
  bar.withRoomForBar({ paddingHorizontal: 20, paddingBottom: 24 }, 72),
  { paddingHorizontal: 20, paddingBottom: 96 },
  "the room comes on top of the space the page already has"
);
assert.strictEqual(bar.withRoomForBar({ paddingVertical: 10 }, 72).paddingBottom, 82);
assert.strictEqual(bar.withRoomForBar({ padding: 12 }, 72).paddingBottom, 84);
assert.strictEqual(bar.withRoomForBar(undefined, 72).paddingBottom, 72, "a page with no style of its own");

// Every page's own vertical scroller ends clear of the bar. A plain one would
// leave its last item behind it for good.
const { parse } = require("@babel/parser");
const SCROLLERS = new Set(["ScrollView", "FlatList", "SectionList", "KeyboardAwareScrollView"]);
const NOT_UNDER_THE_BAR = new Set([
  // Ask has its own input bar at the bottom, and neither the tabs nor this bar.
  "src/Pages/AskPage/AskPage.js",
  "src/Pages/AskPage/Components/ConsentScreen.js",
  // Ends at the page's own pinned button, and that is what clears the bar.
  "src/Pages/SicknessPage/SicknessPage.js",
  // The body of SplitEditorSheet.
  "src/Pages/ExerciseLibraryPage/Components/SplitCard/SplitWorkoutPicker.js",
]);

function pageFiles(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? pageFiles(`${dir}/${entry.name}`)
      : entry.name.endsWith(".js")
        ? [`${dir}/${entry.name}`]
        : []
  );
}

const plainScrollers = [];
let pageScrollers = 0;

for (const file of [
  ...pageFiles("src/Pages"),
  "src/Resources/Components/ExploreEmptyPage/ExploreEmptyPage.js",
]) {
  const ast = parse(read(file), { sourceType: "module", plugins: ["jsx"] });
  const imported = new Set();

  const walk = (node, inOverlay) => {
    if (!node || typeof node.type !== "string") {
      return;
    }

    let overlay = inOverlay;

    if (node.type === "ImportSpecifier") {
      imported.add(node.local.name);
    }

    if (node.type === "JSXElement") {
      const tag = node.openingElement.name;
      const name = tag.type === "JSXMemberExpression" ? tag.property.name : tag.name;
      const horizontal = node.openingElement.attributes.some(
        (attribute) => attribute.name?.name === "horizontal"
      );

      if (name === "PageScrollView" || name === "PageFlatList") {
        pageScrollers += 1;
        assert.ok(imported.has(name), `${file} draws a ${name} it does not import`);
      } else if (SCROLLERS.has(name) && !horizontal && !inOverlay && !NOT_UNDER_THE_BAR.has(file)) {
        plainScrollers.push(`${file}:${node.loc.start.line} ${name}`);
      }

      // A sheet or a dialog is a window of its own, over the bar.
      overlay = inOverlay || /(Modal|Sheet)$/.test(name ?? "");
    }

    for (const value of Object.values(node)) {
      for (const child of Array.isArray(value) ? value : [value]) {
        if (child && typeof child === "object") {
          walk(child, overlay);
        }
      }
    }
  };

  walk(ast.program, false);
}

assert.deepStrictEqual(
  plainScrollers,
  [],
  "a page's scroller ends behind the workout bar; make it a PageScrollView or a PageFlatList"
);
assert.ok(pageScrollers >= 40, "the scan no longer finds the pages");

console.log(
  "Workout player bar: the set, the interval and the rest under the name, nothing before a start, the pause through each workout's own clock, and floating over pages that all scroll clear of it passed."
);
