// A treadmill interval workout walked through with a fake clock
// (src/Utils/treadmillSession.js): intervals count down and then over, Pause
// stops the clock, a rest gets "+30 sek" and hands over to the next interval
// after the get-ready seconds, and the last step ends the workout.

const assert = require("assert");
const loadAppModule = require("./lib/loadAppModule");

const plan = loadAppModule("src/Utils/treadmillPlan.js");
const session = loadAppModule("src/Utils/treadmillSession.js");

const timeline = plan.buildTimeline([
  { Run_id: 1, type: "WORKING_SET", set_number: 1, is_pause: 0, distance: 0.4, pace: "4:31" },
  { Run_id: 2, type: "WORKING_SET", set_number: 2, is_pause: 1, distance: 0.2, pace: "6:58" },
  { Run_id: 3, type: "WORKING_SET", set_number: 2, is_pause: 0, distance: 0.4, pace: "4:31" },
]);
const second = 1000;

let state = session.start(session.IDLE, { now: 0, stepIndex: 0 });
assert.strictEqual(state.status, "running");

let shown = session.describe(state, timeline, 91 * second);
assert.strictEqual(shown.phase, "interval");
assert.strictEqual(Math.round(shown.countdown), 17);

shown = session.describe(state, timeline, 116 * second);
assert.strictEqual(Math.round(shown.overSeconds), 8, "past the worked-out time it counts over");

// Pause for a minute: the interval's clock does not move.
state = session.pause(state, { now: 50 * second });
assert.strictEqual(session.stepElapsedSeconds(state, 110 * second), 50);
state = session.resume(state, { now: 110 * second });
assert.strictEqual(session.stepElapsedSeconds(state, 120 * second), 60);

// Done: the interval took 120 s of running (60 before and after the pause).
let result = session.completeStep(state, { now: 170 * second, nextIndex: 1 });
assert.deepStrictEqual(result.completed, { stepIndex: 0, seconds: 110 });
state = result.state;
assert.strictEqual(state.stepIndex, 1);

const rest = timeline[1].plannedSeconds;
shown = session.describe(state, timeline, 170 * second + 10 * second);
assert.strictEqual(shown.phase, "rest");
assert.strictEqual(Math.round(shown.countdown), rest - 10);
assert.strictEqual(shown.next.number, 2, "the rest knows interval 2 is next");

// The service waits for the rest, not the screen: ready when the rest is
// over, the hand-over GET_READY_SECONDS later.
let due = session.handOverTimes(state, timeline);
assert.strictEqual(due.readyAt, 170 * second + rest * second);
assert.strictEqual(due.handOverAt, 170 * second + (rest + plan.GET_READY_SECONDS) * second);
assert.strictEqual(session.handOverTimes(session.pause(state, { now: 175 * second }), timeline), null, "nothing hands over while paused");

// A pause in the middle of the rest moves both by its length.
const pausedRest = session.resume(session.pause(state, { now: 175 * second }), { now: 195 * second });
assert.strictEqual(session.handOverTimes(pausedRest, timeline).handOverAt, due.handOverAt + 20 * second);

state = session.addExtraRest(state);
due = session.handOverTimes(state, timeline);
assert.strictEqual(due.handOverAt, 170 * second + (rest + 30 + plan.GET_READY_SECONDS) * second, "+30 sek moves the hand-over");
shown = session.describe(state, timeline, 170 * second + (rest + 10) * second);
assert.strictEqual(shown.phase, "rest", "+30 sek keeps the rest going");

shown = session.describe(state, timeline, 170 * second + (rest + 32) * second);
assert.strictEqual(shown.phase, "ready", "then a few seconds to speed the belt up");
assert.strictEqual(Math.round(shown.countdown), 3);
assert.strictEqual(shown.handOver, false);

shown = session.describe(state, timeline, 170 * second + (rest + 36) * second);
assert.strictEqual(shown.handOver, true, "and the interval starts by itself");

result = session.completeStep(state, { now: 170 * second + (rest + 36) * second, nextIndex: 2 });
state = result.state;
assert.strictEqual(state.extraSeconds, 0, "the extra rest does not carry over");

result = session.completeStep(state, { now: 999 * second, nextIndex: -1 });
assert.strictEqual(result.state.status, "done", "the last step ends the workout");

// A rest with nothing after it just ends, no get-ready.
const lastRest = plan.buildTimeline([
  { Run_id: 1, type: "WORKING_SET", set_number: 1, is_pause: 1, distance: 0.2, pace: "6:00" },
]);
state = session.start(session.IDLE, { now: 0, stepIndex: 0 });
shown = session.describe(state, lastRest, (lastRest[0].plannedSeconds + 1) * second);
assert.strictEqual(shown.handOver, true);
assert.strictEqual(shown.phase, "rest");

assert.strictEqual(session.start(session.IDLE, { now: 0, stepIndex: -1 }).status, "done");

// A step the runner ends hands over to nobody.
assert.strictEqual(session.handOverTimes(session.start(session.IDLE, { now: 0, stepIndex: 0 }), timeline), null);

console.log("treadmill session: ok");
