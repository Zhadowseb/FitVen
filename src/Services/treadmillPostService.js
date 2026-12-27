import { runningRepository, workoutRepository } from "@repository";
import { TREADMILL_WORKOUT_TYPE, buildTimeline } from "@utils/treadmillPlan";
import { buildTreadmillPayload } from "@utils/treadmillPost";

// The payload of a treadmill run's post, made from what the phone has kept of
// the run: its steps in the Run table and the seconds on the workout's clock.
// The rules are in Utils/treadmillPost.js; this only reads the run and hands
// it over.
//
// The steps are read straight from the repository, not through
// treadmillService: that one keeps the run while it goes, and the post only
// needs what was written when it ended.
//
// A phone without the run's steps (one they have not reached, a reinstall)
// has nothing to build a post from, and says so with null: the caller then
// posts nothing, and never overwrites a good post with an empty one.

/**
 * The run as the post needs it - { timeline, elapsedSeconds } - or null when
 * this phone has no steps for it.
 */
export async function readTreadmillForPost(db, workoutId) {
  const [rows, timer] = await Promise.all([
    runningRepository.getOrderedRunSetsForWorkout(db, workoutId),
    workoutRepository.getWorkoutTimerState(db, workoutId),
  ]);

  if (!rows?.length) {
    return null;
  }

  return {
    timeline: buildTimeline(rows),
    // A finished workout's clock is banked: nothing is running any more.
    elapsedSeconds: Number(timer?.elapsed_time) || 0,
  };
}

/**
 * The payload of the run's post, or null when there is nothing to post: the
 * phone does not have the run, or no step of it was done. A "summary only"
 * post leaves the steps out.
 */
export async function buildTreadmillSummaryPayload(db, workoutId, { summaryOnly = false } = {}) {
  const run = await readTreadmillForPost(db, workoutId);

  if (!run) {
    return null;
  }

  return buildTreadmillPayload(run.timeline, { elapsedSeconds: run.elapsedSeconds, summaryOnly });
}

/** What the offer after a run needs: whether there is anything to post. */
export async function getTreadmillPostOffer(db, workoutId) {
  return { canPost: (await buildTreadmillSummaryPayload(db, workoutId)) !== null };
}

/**
 * The title of the post: the run's own name when the person gave it one, and
 * its type otherwise. The type is never empty (the table does not accept a
 * blank title), and the card does not draw a title that is the type.
 */
export function treadmillPostTitle({ label, workout_type: workoutType }) {
  const type = String(workoutType ?? TREADMILL_WORKOUT_TYPE).trim() || TREADMILL_WORKOUT_TYPE;
  const name = String(label ?? "").trim();

  return name && name.toLowerCase() !== type.toLowerCase() ? name : type;
}
