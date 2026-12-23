import { Vibration } from "react-native";

import { runningRepository } from "../Repository";
import {
  DEFAULT_COOLDOWN,
  DEFAULT_INTERVAL,
  DEFAULT_PAUSE,
  DEFAULT_WARMUP,
  buildTimeline,
  firstOpenStepIndex,
  paceTextFromSpeed,
  segmentSeconds,
} from "../Utils/treadmillPlan";
import * as session from "../Utils/treadmillSession";
import { getCurrentStoredTimestampSeconds } from "../Utils/timeUtils";
import { withTransaction } from "./shared";
import * as workoutService from "./workoutService";

// A treadmill interval workout (Pages/WorkoutPage/WorkoutTypes/Treadmill/).
//
// The plan is rows in `Run`, like a run's segments and a walk's one segment:
// warm-up, the intervals with a rest row before every interval but the first,
// cool-down. Distance in km, pace as "m:ss" per km, time in minutes worked
// out from the two. The workout itself (Workout_Type_Instance) syncs like any
// other; the plan goes to the cloud as one snapshot per workout, marked here
// whenever its rows change (Services/cloudSync/treadmillPlanSync.js).
//
// While it runs, where it is - which step, how long that step has gone, the
// extra rest - is kept here in memory (Utils/treadmillSession.js) and the
// screens follow it, so turning the phone, or leaving the page and coming
// back, does not lose the step. A step that ends is written to its row. A
// rest hands over to the next interval from here too, so the run goes on
// while the runner is elsewhere in the app with the bar at the bottom.

/* ------------------------------------------------------------- the plan -- */

// Every change to a workout's Run rows marks its plan for the cloud, inside
// the same transaction; the next push sends it (Services/cloudSync/
// treadmillPlanSync.js).
const planChanged = (db, workoutId) => runningRepository.markTreadmillPlanForSync(db, workoutId);

const segmentValues = ({ distanceKm, speedKmh }) => ({
  distance: distanceKm,
  pace: paceTextFromSpeed(speedKmh),
  time: segmentSeconds({ distanceKm, speedKmh }) / 60,
});

async function createSegment(db, { workoutId, type, setNumber, isPause = 0, values }) {
  const { distance, pace, time } = segmentValues(values);

  await runningRepository.createRunSet(db, {
    workoutId,
    type,
    setNumber,
    isPause,
    distance,
    pace,
    time,
  });
}

/** The workout's steps in the order they are run (Utils/treadmillPlan.js). */
export async function getTimeline(db, workoutId) {
  const rows = await runningRepository.getOrderedRunSetsForWorkout(db, workoutId);

  return buildTimeline(rows);
}

/**
 * A treadmill workout that came from another phone may have its plan only in
 * the cloud. Fetched into the workout when it has no rows here, never over
 * rows it has. Resolves with whether anything came.
 */
export async function fetchPlanFromCloud(db, workoutId) {
  const { pullTreadmillPlan } = await import("./cloudSync/treadmillPlanSync");

  return (await pullTreadmillPlan(db, workoutId)) > 0;
}

/** A new treadmill workout starts as two intervals with a rest between. */
export async function ensureDefaultPlan(db, workoutId) {
  await withTransaction(db, async () => {
    const rows = await runningRepository.getOrderedRunSetsForWorkout(db, workoutId);

    if (rows.length > 0) {
      return;
    }

    await createSegment(db, { workoutId, type: "WORKING_SET", setNumber: 1, values: DEFAULT_INTERVAL });
    await createSegment(db, { workoutId, type: "WORKING_SET", setNumber: 2, isPause: 1, values: DEFAULT_PAUSE });
    await createSegment(db, { workoutId, type: "WORKING_SET", setNumber: 2, values: DEFAULT_INTERVAL });
    await planChanged(db, workoutId);
  });
}

// The intervals are numbered 1, 2, 3 in order, and each rest carries the
// number of the interval after it, which is what sorts it in front of it.
async function renumberIntervals(db, workoutId) {
  const rows = await runningRepository.getRunSets(db, { workoutId, type: "WORKING_SET" });
  const timeline = buildTimeline(rows);
  let next = 1;

  for (const step of timeline) {
    if (step.runId == null) continue;

    await runningRepository.updateRunSetNumber(db, { runId: step.runId, setNumber: next });

    if (step.kind === "interval") {
      next += 1;
    }
  }
}

/** One more interval at the end, copying the last one, with a rest before it. */
export async function addInterval(db, workoutId) {
  await withTransaction(db, async () => {
    const rows = await runningRepository.getRunSets(db, { workoutId, type: "WORKING_SET" });
    const timeline = buildTimeline(rows);
    const intervals = timeline.filter((step) => step.kind === "interval");
    const pauses = timeline.filter((step) => step.kind === "pause");
    const last = intervals[intervals.length - 1];
    const lastPause = pauses[pauses.length - 1];
    const setNumber = intervals.length + 1;

    if (last) {
      await createSegment(db, {
        workoutId,
        type: "WORKING_SET",
        setNumber,
        isPause: 1,
        values: lastPause
          ? { distanceKm: lastPause.distanceKm, speedKmh: lastPause.speedKmh }
          : DEFAULT_PAUSE,
      });
    }

    await createSegment(db, {
      workoutId,
      type: "WORKING_SET",
      setNumber,
      values: last ? { distanceKm: last.distanceKm, speedKmh: last.speedKmh } : DEFAULT_INTERVAL,
    });
    await planChanged(db, workoutId);
  });
}

/** A warm-up or cool-down, when the workout has none yet. */
export async function addSection(db, { workoutId, type }) {
  const section = type === "COOLDOWN" ? "COOLDOWN" : "WARMUP";

  await withTransaction(db, async () => {
    const existing = await runningRepository.getRunSets(db, { workoutId, type: section });

    if (existing.length > 0) {
      return;
    }

    await createSegment(db, {
      workoutId,
      type: section,
      setNumber: 1,
      values: section === "COOLDOWN" ? DEFAULT_COOLDOWN : DEFAULT_WARMUP,
    });
    await planChanged(db, workoutId);
  });
}

/** New distance and speed for one segment; its time follows from them. */
export async function updateSegment(db, { runId, distanceKm, speedKmh }) {
  const { distance, pace, time } = segmentValues({ distanceKm, speedKmh });

  await withTransaction(db, async () => {
    await runningRepository.updateRunSetField(db, { runId, field: "distance", value: distance });
    await runningRepository.updateRunSetField(db, { runId, field: "pace", value: pace });
    await runningRepository.updateRunSetField(db, { runId, field: "time", value: time });
    await planChanged(db, await runningRepository.getRunSetWorkoutId(db, runId));
  });
}

/**
 * Removes a segment. An interval takes its rest with it - the one before it,
 * or for the first interval the one after - so rests stay between intervals.
 */
export async function removeSegment(db, { workoutId, runId }) {
  await withTransaction(db, async () => {
    const rows = await runningRepository.getOrderedRunSetsForWorkout(db, workoutId);
    const timeline = buildTimeline(rows);
    const index = timeline.findIndex((step) => step.runId === runId);
    const step = timeline[index];

    if (!step) {
      return;
    }

    await runningRepository.deleteRunSetById(db, runId);

    if (step.kind === "interval") {
      const before = timeline[index - 1];
      const after = timeline[index + 1];
      const rest = before?.kind === "pause" ? before : after?.kind === "pause" ? after : null;

      if (rest) {
        await runningRepository.deleteRunSetById(db, rest.runId);
      }
    }

    await renumberIntervals(db, workoutId);
    await planChanged(db, workoutId);
  });
}

/* ------------------------------------------------------ while it runs -- */

const sessions = new Map();
const listeners = new Set();

function key(workoutId) {
  return String(workoutId);
}

function emit() {
  listeners.forEach((listener) => {
    try {
      listener();
    } catch (error) {
      console.error("A treadmill listener failed:", error);
    }
  });
}

function setSession(workoutId, next) {
  sessions.set(key(workoutId), next);
  drive(workoutId);
  emit();
}

/** Where a workout is right now, or IDLE when it has not started here. */
export function getSession(workoutId) {
  return sessions.get(key(workoutId)) ?? session.IDLE;
}

/** Calls `listener` whenever any treadmill workout moves on. Returns unsubscribe. */
export function subscribeSessions(listener) {
  listeners.add(listener);

  return () => listeners.delete(listener);
}

const nowMs = () => Date.now();

/* ----------------------------------------- rests that hand over by themselves -- */

// What a running workout needs to move on without its screen: the database
// and the steps it was started with. Set by start, resume and every step.
const contexts = new Map();
const drivers = new Map();
const DRIVE_TICK_MS = 500;

function remember(workoutId, db, timeline) {
  contexts.set(key(workoutId), { db, timeline });
}

function stopDriving(workoutId) {
  clearInterval(drivers.get(key(workoutId)));
  drivers.delete(key(workoutId));
}

// While a rest runs, a short tick watches for its end: a buzz when it is time
// to speed up, and the next interval started at the moment it was due - not
// when the tick noticed, which after the app was in the background can be
// much later. A tick, not one long timeout, because a timer the phone held
// back is not run again, and a rest can be minutes long.
function drive(workoutId) {
  stopDriving(workoutId);

  const context = contexts.get(key(workoutId));
  const due = context ? session.handOverTimes(getSession(workoutId), context.timeline) : null;

  if (!due) {
    return;
  }

  let buzzedReady = due.readyAt == null || nowMs() >= due.readyAt;

  const interval = setInterval(() => {
    const now = nowMs();

    if (!buzzedReady && now >= due.readyAt) {
      buzzedReady = true;
      Vibration.vibrate([0, 200, 120, 200]);
    }

    if (now < due.handOverAt) {
      return;
    }

    stopDriving(workoutId);
    Vibration.vibrate(400);
    completeCurrentStep(context.db, workoutId, { timeline: context.timeline, at: due.handOverAt }).catch((error) =>
      console.error("Failed to move to the next treadmill step:", error)
    );
  }, DRIVE_TICK_MS);

  drivers.set(key(workoutId), interval);
}

// The workout's own clock, the one the bottom bar shows: running from
// `timer_start` with `elapsed_time` banked before it.
async function startWorkoutClock(db, workoutId) {
  const timer = await workoutService.getWorkoutTimerState(db, workoutId);

  // Already running - the app was closed mid-workout and opened again. The
  // clock kept going and keeps its own start.
  if (Number(timer?.timer_start ?? 0) > 0) {
    return;
  }

  const startTime = getCurrentStoredTimestampSeconds();
  const isFreshStart = timer?.original_start_time == null;

  if (isFreshStart) {
    await workoutService.setWorkoutOriginalStartTime(db, { workoutId, startTime });
  }

  await workoutService.persistWorkoutTimerState(db, {
    workoutId,
    timerStart: startTime,
    elapsedTime: Number(timer?.elapsed_time ?? 0) || 0,
  });

  if (isFreshStart) {
    workoutService.notifyWorkoutStartedInBackground(db, { workoutId, startedAt: startTime });
  }
}

async function bankWorkoutClock(db, workoutId) {
  const timer = await workoutService.getWorkoutTimerState(db, workoutId);
  const banked = Number(timer?.elapsed_time ?? 0) || 0;
  const started = Number(timer?.timer_start ?? 0) || 0;
  const elapsedTime = started > 0 ? banked + Math.max(0, getCurrentStoredTimestampSeconds() - started) : banked;

  await workoutService.persistWorkoutTimerState(db, { workoutId, timerStart: null, elapsedTime });

  return elapsedTime;
}

/** Total seconds on the workout's clock at this moment. */
export async function getWorkoutSeconds(db, workoutId) {
  const timer = await workoutService.getWorkoutTimerState(db, workoutId);
  const banked = Number(timer?.elapsed_time ?? 0) || 0;
  const started = Number(timer?.timer_start ?? 0) || 0;

  return {
    bankedSeconds: banked,
    runningSinceSeconds: started > 0 ? started : null,
    done: Number(timer?.done ?? 0) === 1,
  };
}

/**
 * Starts the workout, or picks it up where it stands: at the first step that
 * is not done. A step that was running when the app was closed starts again
 * from its beginning - where in it the runner was is not known.
 */
export async function startWorkout(db, workoutId) {
  const timeline = await getTimeline(db, workoutId);
  const stepIndex = firstOpenStepIndex(timeline);

  if (stepIndex < 0) {
    return;
  }

  await startWorkoutClock(db, workoutId);
  remember(workoutId, db, timeline);
  setSession(workoutId, session.start(getSession(workoutId), { now: nowMs(), stepIndex }));
}

export async function pauseWorkout(db, workoutId) {
  const current = getSession(workoutId);

  if (current.status !== "running") {
    return;
  }

  setSession(workoutId, session.pause(current, { now: nowMs() }));
  await bankWorkoutClock(db, workoutId);
}

export async function resumeWorkout(db, workoutId) {
  const current = getSession(workoutId);

  if (current.status !== "paused") {
    return;
  }

  if (!contexts.has(key(workoutId))) {
    remember(workoutId, db, await getTimeline(db, workoutId));
  }

  setSession(workoutId, session.resume(current, { now: nowMs() }));
  await startWorkoutClock(db, workoutId);
}

/** "+30 sek pause": the current rest gets longer. */
export function addExtraRest(workoutId) {
  setSession(workoutId, session.addExtraRest(getSession(workoutId)));
}

/**
 * The current step is done - the runner pressed Done, or a rest ran out.
 * Writes it, moves on, and finishes the workout after the last step.
 * Returns true when the workout is finished.
 *
 * Without a known timeline the steps are read first; with one, the second
 * call made before the first has written still finds the step already moved.
 * `at` is when it ended, in ms, when that was not now: a rest that ran out
 * while the app was in the background.
 */
export async function completeCurrentStep(db, workoutId, { timeline: knownTimeline = null, at = null } = {}) {
  const current = getSession(workoutId);
  // The screen passes the steps it shows, so the move to the next step happens
  // before anything is awaited and a second tap cannot complete it twice.
  const timeline = knownTimeline ?? (await getTimeline(db, workoutId));
  const step = timeline[current.stepIndex];

  if (!step || current.status === "idle" || current.status === "done") {
    return false;
  }

  const now = at ?? nowMs();
  const nextIndex = timeline.findIndex((candidate, index) => index > current.stepIndex && !candidate.done);
  const { state: next, completed } = session.completeStep(current, { now, nextIndex });

  // Moved on in memory first, so a second tap or a tick that lands while the
  // row is written finds the next step, not this one again.
  remember(workoutId, db, timeline);
  setSession(workoutId, next);

  const seconds = Math.max(1, completed.seconds);

  await runningRepository.completeRunSet(db, {
    runId: step.runId,
    actualDistanceKm: step.distanceKm || null,
    actualDurationSeconds: seconds,
    actualPaceMinutes: step.distanceKm > 0 ? seconds / 60 / step.distanceKm : null,
  });
  await planChanged(db, workoutId);

  // The screen read the steps again when the session moved on above, before
  // this one was written as done. Told once more, it reads it done: the
  // interval just run is green during the rest that follows it.
  emit();

  if (next.status === "done") {
    await finishWorkout(db, workoutId);
    return true;
  }

  return false;
}

/**
 * Ends the workout where it stands. A run step that was going is kept for
 * what was run of it: its time, and the distance the speed gives for that
 * time, never more than the step's own. A rest that was going is not a run,
 * and is left open.
 */
export async function finishWorkout(db, workoutId, { timeline: knownTimeline = null } = {}) {
  const current = getSession(workoutId);

  if (current.status === "running" || current.status === "paused") {
    const timeline = knownTimeline ?? (await getTimeline(db, workoutId));
    const step = timeline[current.stepIndex];
    const seconds = Math.round(session.stepElapsedSeconds(current, nowMs()));

    if (step && step.kind !== "pause" && seconds >= 1) {
      const runKm = step.speedKmh > 0 ? (step.speedKmh * seconds) / 3600 : 0;
      const distanceKm = Math.min(step.distanceKm || runKm, runKm);

      await runningRepository.completeRunSet(db, {
        runId: step.runId,
        actualDistanceKm: distanceKm > 0 ? distanceKm : null,
        actualDurationSeconds: seconds,
        actualPaceMinutes: distanceKm > 0 ? seconds / 60 / distanceKm : null,
      });
    }
  }

  await planChanged(db, workoutId);
  const elapsedTime = await bankWorkoutClock(db, workoutId);

  // Nothing is posted here. The finished screen offers to share the run
  // (TreadmillDone.js), the way a walk does, so the runner decides.
  await workoutService.finishWorkout(db, { workoutId, elapsedTime, createPost: false });
  contexts.delete(key(workoutId));
  setSession(workoutId, { ...session.IDLE, status: "done" });
}

/**
 * Ends a run that was left going (workoutCheckInService), with `elapsedTime`
 * on its clock: where it stood the last time the app was open. The step that
 * was going is left open - how much of it was run is not known, and its
 * clock would hold the hours nobody was there.
 */
export async function endForgottenWorkout(db, workoutId, { elapsedTime }) {
  stopDriving(workoutId);
  await planChanged(db, workoutId);
  await workoutService.finishWorkout(db, { workoutId, elapsedTime, createPost: false });
  contexts.delete(key(workoutId));
  setSession(workoutId, { ...session.IDLE, status: "done" });
}

/** "Restart" in the workout's options: every step open again, clock at 0. */
export async function restartWorkout(db, workoutId) {
  stopDriving(workoutId);
  contexts.delete(key(workoutId));
  sessions.delete(key(workoutId));
  await runningRepository.resetRunSetProgress(db, workoutId);
  await planChanged(db, workoutId);
  await workoutService.resetWorkoutState(db, workoutId);
  emit();
}
