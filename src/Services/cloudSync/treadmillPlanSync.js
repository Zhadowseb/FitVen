// A treadmill workout's plan in the cloud: public.treadmill_plan, one row per
// workout with its Run rows as a list (Utils/treadmillPlanSnapshot.js).
//
// Only the treadmill's rows go up. A run's and a walk's Run rows stay on the
// phone, as they always have (src/AGENTS.md); the treadmill's are what a
// second phone, or a copy of the workout, needs to run the same intervals.
//
// Up: treadmillService marks a plan when it changes (Treadmill_Plan_Sync),
// and the hierarchy push (cloudSync/hierarchy.js) sends the marked ones whose
// workout is in the cloud - after the workouts, so the row it points at is
// there. Down: a treadmill workout with no Run rows on this phone asks the
// cloud for its plan when it is opened or copied. What is on the phone is
// never overwritten.
//
// Before the migration has run the table is not there, and nothing happens:
// the marks are kept, and the plans go up once it is.
import { supabase } from "@database/supaBaseClient";
import { runningRepository } from "@repository";

import {
  TREADMILL_PLAN_CLOUD_TABLE,
  buildTreadmillPlanCloudRow,
  cloudWorkoutIdOf,
  isMissingTreadmillPlanTableError,
  rowsFromSnapshot,
} from "../../Utils/treadmillPlanSnapshot";
import { TREADMILL_WORKOUT_TYPE } from "../../Utils/treadmillPlan";
import { withTransaction } from "../shared";
import { getAuthenticatedUserId } from "./cloudSyncShared";

/**
 * Sends the marked plans. Resolves with how many went up. A plan whose
 * workout is not in the cloud yet keeps its mark for the next push.
 */
export async function pushTreadmillPlans(db, userId) {
  if (!userId) {
    return 0;
  }

  const marks = await runningRepository.getTreadmillPlansForSync(db);
  let pushed = 0;

  for (const mark of marks) {
    const marked = { workoutId: mark.workout_id, version: mark.version };

    // The workout is gone, deleted, or is no treadmill run: nothing to send.
    if (mark.workout_type !== TREADMILL_WORKOUT_TYPE || mark.deleted_at) {
      await runningRepository.clearTreadmillPlanSync(db, marked);
      continue;
    }

    const cloudWorkoutId = cloudWorkoutIdOf(mark);

    if (cloudWorkoutId == null) {
      continue;
    }

    const rows = await runningRepository.getOrderedRunSetsForWorkout(db, mark.workout_id);
    const row = buildTreadmillPlanCloudRow({ userId, cloudWorkoutId, rows });

    // A workout that came down from the cloud without its plan has no rows
    // here. Sending that would wipe the plan the other phone sent.
    if (row.steps.length === 0) {
      await runningRepository.clearTreadmillPlanSync(db, marked);
      continue;
    }

    const { error } = await supabase
      .from(TREADMILL_PLAN_CLOUD_TABLE)
      .upsert(row, { onConflict: "workout_type_instance_id" });

    if (error) {
      if (isMissingTreadmillPlanTableError(error)) {
        return pushed;
      }

      console.warn("Treadmill plan cloud push failed:", error);
      continue;
    }

    await runningRepository.clearTreadmillPlanSync(db, marked);
    pushed += 1;
  }

  return pushed;
}

/**
 * Fetches a treadmill workout's plan from the cloud when this phone has none
 * of it. Resolves with how many rows were written; 0 when there was nothing
 * to fetch, nothing came, or the cloud could not be asked - the screen then
 * shows what is on the phone, as before.
 */
export async function pullTreadmillPlan(db, workoutId) {
  try {
    const workout = await runningRepository.getWorkoutCloudIdentity(db, workoutId);
    const cloudWorkoutId = cloudWorkoutIdOf(workout);

    if (workout?.workout_type !== TREADMILL_WORKOUT_TYPE || cloudWorkoutId == null) {
      return 0;
    }

    if ((await runningRepository.countRunSetsForWorkout(db, workoutId)) > 0) {
      return 0;
    }

    const userId = await getAuthenticatedUserId();

    if (!userId) {
      return 0;
    }

    const { data, error } = await supabase
      .from(TREADMILL_PLAN_CLOUD_TABLE)
      .select("steps")
      .eq("workout_type_instance_id", cloudWorkoutId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      if (!isMissingTreadmillPlanTableError(error)) {
        console.warn("Treadmill plan cloud pull failed:", error);
      }

      return 0;
    }

    const rows = rowsFromSnapshot(data?.steps);

    if (rows.length === 0) {
      return 0;
    }

    // Asked again inside the transaction: the plan may have been made on this
    // phone while the cloud was being asked, and then it wins.
    return await withTransaction(db, async () => {
      if ((await runningRepository.countRunSetsForWorkout(db, workoutId)) > 0) {
        return 0;
      }

      for (const row of rows) {
        await runningRepository.insertRunSetFromCloud(db, { workoutId, row });
      }

      return rows.length;
    });
  } catch (error) {
    console.warn("Treadmill plan cloud pull failed:", error);
    return 0;
  }
}
