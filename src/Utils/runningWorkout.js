// The workout in progress as Home's start card needs it (RunningWorkoutContext). Without
// React, so it can be tested (scripts/test-home-running-workout.js).
import { isWorkoutClockRunning } from "./workoutClock";

/**
 * `workout` is the row from workoutService.getWorkoutInProgress, or none.
 * -> { isPaused, params } or null, and `before` itself when nothing has changed: the bar
 * reads the workout every second, and Home must not be drawn again for each.
 */
export function nextRunningWorkout(before, workout) {
  if (!workout) {
    return null;
  }

  const next = {
    isPaused: !isWorkoutClockRunning(workout),
    // What the bar opens it with.
    params: {
      workout_id: workout.workout_id,
      workout_label: workout.label ?? workout.workout_type,
      workout_type: workout.workout_type ?? workout.label,
      day: workout.day,
      date: workout.date,
      program_id: workout.program_id,
    },
  };

  return JSON.stringify(before) === JSON.stringify(next) ? before : next;
}
