// What the bar above the tabs says under the name of the workout in progress
// (Resources/Components/WorkoutPlayerBar): where in it you are. Like the line
// under a song that is playing - "Bench press · set 3 of 4", "Interval 3 of 6".
//
// Pure, so scripts/test-workout-player-bar.js can check it without a phone.
// The component turns these into words.

import { autoFocusExercise } from "./liveWorkout";

/**
 * A strength workout, from its exercises as groupLiveWorkoutRows gives them:
 * the first exercise with a set to do, and which of its sets is next - the
 * lock-screen card's rule, without the set ticked off last, which only the
 * card knows. Every set done says so; no sets at all says nothing.
 */
export function strengthPosition(exercises) {
  const focus = autoFocusExercise(exercises ?? []);

  if (!focus) {
    const count = (exercises ?? []).reduce((sum, exercise) => sum + exercise.sets.length, 0);

    return count > 0 ? { kind: "allDone", count } : null;
  }

  return {
    kind: "set",
    exercise: focus.name,
    number: focus.sets.findIndex((set) => !set.done) + 1,
    count: focus.sets.length,
  };
}

/**
 * A treadmill run, from where its session is (Utils/treadmillSession.js) and
 * its steps (Utils/treadmillPlan.js buildTimeline). Null before it starts.
 */
export function treadmillPosition(state, timeline) {
  const step = timeline?.[state?.stepIndex];

  if (!step) {
    return null;
  }

  if (step.kind === "interval") {
    return {
      kind: "interval",
      number: step.number,
      count: timeline.filter((item) => item.kind === "interval").length,
    };
  }

  return { kind: step.kind === "pause" ? "rest" : step.kind };
}

/**
 * A page's content style with room after its last item for the bar floating
 * over it: `inset` on top of the bottom padding the page already has.
 */
export function withRoomForBar(style, inset) {
  const own = style?.paddingBottom ?? style?.paddingVertical ?? style?.padding ?? 0;

  return { ...style, paddingBottom: (Number(own) || 0) + inset };
}
