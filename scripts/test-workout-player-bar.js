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

console.log(
  "Workout player bar: the set, the interval and the rest under the name, nothing before a start, and the pause through each workout's own clock passed."
);
