// The sums behind a treadmill interval workout (src/Utils/treadmillPlan.js):
// speed and pace both ways, the time a segment takes, the order the rows are
// run in, the summary card's totals and where a step stands while it runs.

const assert = require("assert");
const loadAppModule = require("./lib/loadAppModule");

const plan = loadAppModule("src/Utils/treadmillPlan.js");

/* ------------------------------------------------------ speed and pace -- */

assert.strictEqual(plan.paceTextFromSpeed(13.3), "4:31");
assert.strictEqual(plan.paceTextFromSpeed(12), "5:00");
assert.strictEqual(plan.paceTextFromSpeed(0), null);
assert.strictEqual(plan.paceTextFromSpeed("x"), null);
assert.strictEqual(plan.speedFromPaceMinutes(plan.paceMinutesFromText("4:31")), 13.3, "13.3 survives the round trip");
assert.strictEqual(plan.speedFromPaceMinutes(plan.paceMinutesFromText("5:00")), 12);
assert.strictEqual(plan.speedFromPaceMinutes(plan.paceMinutesFromText("8,6")), 7);
assert.strictEqual(plan.paceMinutesFromText(""), null);
assert.strictEqual(plan.speedOfRow({ pace: null }), null);

/* ---------------------------------------------------------- the clock -- */

assert.strictEqual(plan.segmentSeconds({ distanceKm: 0.4, speedKmh: 13.3 }), 108, "0.4 km at 13.3 km/h is 1:48");
assert.strictEqual(plan.segmentSeconds({ distanceKm: 0.4, speedKmh: 0 }), 0);
assert.strictEqual(plan.formatClock(108), "1:48");
assert.strictEqual(plan.formatClock(0), "0:00");
assert.strictEqual(plan.formatClock(-4), "0:00");
assert.strictEqual(plan.formatClock(3750), "1:02:30");
assert.strictEqual(plan.formatKm(0.4), "0,4");
assert.strictEqual(plan.formatKm(0.4, "."), "0.4");
assert.strictEqual(plan.formatKm(0.05), "0,05");
assert.strictEqual(plan.formatSpeed(13.3), "13,3");
assert.strictEqual(plan.formatSpeed(null), "–");

/* -------------------------------------------------------- the timeline -- */

const rows = [
  { Run_id: 5, type: "COOLDOWN", set_number: 1, is_pause: 0, distance: 1, pace: "7:30" },
  { Run_id: 3, type: "WORKING_SET", set_number: 2, is_pause: 1, distance: 0.2, pace: "6:58" },
  { Run_id: 2, type: "WORKING_SET", set_number: 1, is_pause: 0, distance: 0.4, pace: "4:31", done: 1 },
  { Run_id: 4, type: "WORKING_SET", set_number: 2, is_pause: 0, distance: 0.4, pace: "4:31" },
  { Run_id: 1, type: "WARMUP", set_number: 1, is_pause: 0, distance: 1, pace: "6:40" },
];

const timeline = plan.buildTimeline(rows);

assert.deepStrictEqual(
  timeline.map((step) => `${step.kind}${step.number ?? ""}`),
  ["warmup", "interval1", "pause", "interval2", "cooldown"],
  "warm-up, intervals with the pause before the second, cool-down"
);
assert.strictEqual(timeline[1].speedKmh, 13.3);
assert.strictEqual(timeline[1].plannedSeconds, 108);
assert.strictEqual(timeline[1].done, true);
assert.strictEqual(plan.firstOpenStepIndex(timeline), 0);
assert.strictEqual(plan.firstOpenStepIndex(timeline.map((step) => ({ ...step, done: true }))), -1);

const totals = plan.planTotals(timeline);
assert.strictEqual(totals.intervals, 2);
assert.strictEqual(Math.round(totals.distanceKm * 10) / 10, 3);
assert.strictEqual(totals.seconds, timeline.reduce((sum, step) => sum + step.plannedSeconds, 0));

/* ------------------------------------------------------- while it runs -- */

const interval = timeline[1];
let progress = plan.stepProgress(interval, 91);
assert.strictEqual(progress.remainingSeconds, 17, "0:17 left of 1:48");
assert.strictEqual(progress.isOver, false);
assert.strictEqual(Math.round(progress.estimatedKm * 1000), 336, "about 340 m run");

progress = plan.stepProgress(interval, 116);
assert.strictEqual(progress.isOver, true);
assert.strictEqual(progress.overSeconds, 8, "+0:08 over the worked-out time");
assert.strictEqual(progress.ratio, 1, "the bar stops at full");

progress = plan.stepProgress(timeline[2], 40, { extraSeconds: plan.EXTRA_PAUSE_SECONDS });
assert.strictEqual(progress.remainingSeconds, timeline[2].plannedSeconds + 30 - 40, "+30 sek pause lengthens the pause");

/* ---------------------------------------------------- in the statistics -- */

// A finished treadmill run counts as a run, not as a strength session, and its
// done intervals add their distance to the runs.
const insights = loadAppModule("src/Utils/statisticsInsights.js");
assert.strictEqual(insights.workoutKind("Treadmill"), "run");
const runs = insights.normalizeRunSegments([
  { workout_id: 9, workout_type: "Treadmill", performed_date: "2026-12-20", actual_distance: 0.4, actual_duration_seconds: 110 },
  { workout_id: 9, workout_type: "Treadmill", performed_date: "2026-12-20", actual_distance: 0.4, actual_duration_seconds: 106 },
]);
assert.strictEqual(runs.length, 1);
assert.strictEqual(runs[0].kind, "run");
assert.strictEqual(Math.round(runs[0].km * 10) / 10, 0.8);

// A copy of a treadmill workout takes its plan (Run rows, cloneWorkoutContents)
// as it is on the phone, and does not first pull every strength workout down
// looking for sets it never had.
{
  const fs = require("fs");
  const path = require("path");
  const program = fs.readFileSync(path.join(__dirname, "..", "src/Services/programService.js"), "utf8");

  assert.match(
    program,
    /!LOCATION_WORKOUT_TYPES\.has\(sourceMetadata\.workout_type\) &&\s*sourceMetadata\.workout_type !== TREADMILL_WORKOUT_TYPE/,
    "copying a treadmill workout fetches strength sets from the cloud first"
  );
  assert.match(program, /runningRepository\.createRunSet\(db, \{/, "a copy no longer takes the Run rows");
}

console.log("treadmill plan: ok");
