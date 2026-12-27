// The workout in progress on Home's start card: read by the bar over the menu, kept by
// App.js, and the card goes back to it instead of offering another
// (src/Utils/runningWorkout.js, src/Contexts/RunningWorkoutContext.js).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");

const { nextRunningWorkout } = loadAppModule("src/Utils/runningWorkout.js");
const { findPausedWorkoutInProgress } = loadAppModule("src/Utils/workoutClock.js");
const { startCard } = loadAppModule("src/Utils/homeCards.js");
const { tapTarget } = loadAppModule("src/Utils/homeWidgets.js");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8").replace(/\r/g, "");

const row = {
  workout_id: 7,
  label: "Sample workout",
  workout_type: "Resistance",
  day: "Monday",
  date: "01.01.2026",
  program_id: null,
  timer_start: 1767225600,
  elapsed_time: 0,
  original_start_time: 1767225600,
};
const paused = { ...row, timer_start: null, elapsed_time: 300 };
const opens = (workout) =>
  tapTarget({ kind: "start" }, startCard({ lastTrained: { days: 2 }, workout }).data);

// Nothing in progress, or finished, or cancelled: the bar reads none.
assert.equal(nextRunningWorkout(null, null), null);
assert.equal(opens(null).screen, "NewWorkoutPage");

const running = nextRunningWorkout(null, row);

assert.equal(running.isPaused, false);
assert.deepEqual(opens(running), {
  screen: "WorkoutPage",
  params: {
    workout_id: 7,
    workout_label: "Sample workout",
    workout_type: "Resistance",
    day: "Monday",
    date: "01.01.2026",
    program_id: null,
  },
});

// Read again every second, and the same as long as nothing has happened.
assert.equal(nextRunningWorkout(running, { ...row, elapsed_time: 0 }), running);

// Paused, resumed, another one, and over.
const stopped = nextRunningWorkout(running, paused);

assert.equal(stopped.isPaused, true);
assert.equal(opens(stopped).screen, "WorkoutPage", "a paused one is still the one to go back to");
assert.equal(nextRunningWorkout(stopped, row).isPaused, false);
assert.equal(nextRunningWorkout(running, { ...row, workout_id: 8 }).params.workout_id, 8);
assert.equal(nextRunningWorkout(stopped, null), null);

// Opened again in the middle of one: what the phone has is enough. One paused long ago is
// left behind by the bar, and so by the card.
const at = (hours) => findPausedWorkoutInProgress([paused], row.original_start_time + hours * 3600);

assert.equal(nextRunningWorkout(null, at(1)).isPaused, true);
assert.equal(nextRunningWorkout(null, at(30)), null);

// One reader: the bar says what it found each time it reads, and App.js keeps it.
const bar = read("src/Resources/ThemedComponents/ThemedBottomNavigation.js");
const app = read("App.js");

assert.ok(bar.includes("setActiveWorkoutTimer(workout ?? null);\n        onWorkoutInProgress?.(workout ?? null);"));
assert.equal(bar.split("onWorkoutInProgress?.(").length, 2, "a read that failed says nothing");
assert.ok(app.includes("onWorkoutInProgress={keepRunningWorkout}"));
assert.ok(app.includes("<RunningWorkoutContext.Provider value={runningWorkout}>"));

// The bar's own tap opens it with the same.
const own = bar.slice(bar.indexOf("const handleOpenWorkoutInProgress"));

for (const key of Object.keys(running.params)) {
  assert.ok(own.slice(0, 600).includes(`${key}:`), key);
}

console.log("Home running workout: the start card goes back to it, running or paused, and offers one when it is over.");
