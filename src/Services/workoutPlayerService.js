// The bar above the tabs while a workout is in progress
// (Resources/Components/WorkoutPlayerBar): where in the workout you are, and
// its pause button.
//
// Each kind of workout keeps its own clock, so the pause goes to whoever
// keeps it: the treadmill and the walk have theirs in memory, and their
// screens follow them; a strength workout's is its row, which the strength
// screen reads again when it hears the write (Resistance.js). A kind nobody
// here can pause - the outdoor run - says so, and the bar opens the workout
// instead, where its own button is.

import { weightliftingRepository } from "../Repository";
import { groupLiveWorkoutRows, LIVE_STRENGTH_WORKOUT_TYPES } from "../Utils/liveWorkout";
import { clearActiveRestTimer, getActiveRestTimer } from "../Utils/restTimerEvents";
import { getCurrentStoredTimestampSeconds } from "../Utils/timeUtils";
import { TREADMILL_WORKOUT_TYPE } from "../Utils/treadmillPlan";
import { getWorkoutClockSeconds, isWorkoutClockRunning } from "../Utils/workoutClock";
import { strengthPosition, treadmillPosition } from "../Utils/workoutPlayerBar";
import * as restCountUpService from "./restCountUpService";
import * as treadmillService from "./treadmillService";
import * as walkTrackerService from "./walkTrackerService";
import * as workoutService from "./workoutService";

const WALK_TYPE = "Walk";

/**
 * Where in `workout` you are, for the line under its name, or null:
 *   { kind: "set", exercise, number, count } | { kind: "allDone", count }
 *   { kind: "interval", number, count } | { kind: "rest" | "warmup" | "cooldown" }
 *   { kind: "distance", meters }
 */
export async function getWorkoutPosition(db, workout) {
  const workoutId = workout?.workout_id;
  const type = workout?.workout_type;

  if (!workoutId) {
    return null;
  }

  if (type === TREADMILL_WORKOUT_TYPE) {
    const state = treadmillService.getSession(workoutId);

    if (state.status !== "running" && state.status !== "paused") {
      return null;
    }

    return treadmillPosition(state, await treadmillService.getTimeline(db, workoutId));
  }

  if (type === WALK_TYPE) {
    const meters = walkTrackerService.getWalkSnapshot(workoutId)?.distanceMeters;

    return Number(meters) > 0 ? { kind: "distance", meters: Number(meters) } : null;
  }

  if (LIVE_STRENGTH_WORKOUT_TYPES.has(type)) {
    const rows = await weightliftingRepository.getLiveWorkoutSets(db, workoutId);

    return strengthPosition(groupLiveWorkoutRows(rows));
  }

  return null;
}

/**
 * The bar's pause button. Pauses `workout` if its clock runs and resumes it
 * if it stands still. Resolves with true when it did, and false when this
 * kind of workout can only be paused on its own screen.
 */
export async function toggleWorkoutClock(db, workout) {
  const workoutId = workout?.workout_id;
  const type = workout?.workout_type;

  if (!workoutId) {
    return false;
  }

  if (type === TREADMILL_WORKOUT_TYPE) {
    const { status } = treadmillService.getSession(workoutId);

    if (status === "running") {
      await treadmillService.pauseWorkout(db, workoutId);
      return true;
    }

    if (status === "paused") {
      await treadmillService.resumeWorkout(db, workoutId);
      return true;
    }

    // Not picked up since the app was opened: its screen knows the step.
    return false;
  }

  if (type === WALK_TYPE) {
    const status = walkTrackerService.getWalkSnapshot(workoutId)?.status;

    if (status === "running") {
      await walkTrackerService.pauseWalk();
      return true;
    }

    if (status === "paused" || status === "autoPaused") {
      await walkTrackerService.resumeWalk();
      return true;
    }

    return false;
  }

  if (!LIVE_STRENGTH_WORKOUT_TYPES.has(type)) {
    return false;
  }

  const now = getCurrentStoredTimestampSeconds();

  if (isWorkoutClockRunning(workout)) {
    // What the strength screen's own pause does: the rest stops with the
    // clock, and a rest being counted up is written, since the pause is not
    // rest between sets (Utils/restCountUp.js).
    const restTimer = getActiveRestTimer();

    if (restTimer && Number(restTimer.workoutId) === Number(workoutId)) {
      clearActiveRestTimer(restTimer.id);
    }

    await restCountUpService.finishRestCountUp(db, { workoutId });
    await workoutService.persistWorkoutTimerState(db, {
      workoutId,
      timerStart: null,
      elapsedTime: getWorkoutClockSeconds(workout, now),
    });
    return true;
  }

  await workoutService.persistWorkoutTimerState(db, {
    workoutId,
    timerStart: now,
    elapsedTime: getWorkoutClockSeconds(workout, now),
  });
  return true;
}
