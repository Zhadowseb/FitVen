// A treadmill plan as it is kept in the cloud: one row per workout in
// public.treadmill_plan, with the workout's Run rows as a list in `steps`
// (Services/cloudSync/treadmillPlanSync.js). On the phone the plan is the
// Run rows themselves. These turn one into the other, and are strict about
// what comes back: a row the Run table would refuse is left out rather than
// stopping the whole plan.

export const TREADMILL_PLAN_CLOUD_TABLE = "treadmill_plan";
export const TREADMILL_PLAN_SNAPSHOT_FORMAT = 1;

const RUN_TYPES = new Set(["WARMUP", "WORKING_SET", "COOLDOWN"]);

function numberOrNull(value) {
  if (value == null || value === "") return null;
  const number = Number(value);

  return Number.isFinite(number) ? number : null;
}

function nonNegativeOrNull(value) {
  const number = numberOrNull(value);

  return number == null || number < 0 ? null : number;
}

function runType(value) {
  const type = String(value ?? "WORKING_SET")
    .trim()
    .toUpperCase()
    .replace(/[-\s]/g, "_");

  if (type === "WARM_UP") return "WARMUP";
  if (type === "COOL_DOWN") return "COOLDOWN";

  return RUN_TYPES.has(type) ? type : null;
}

function flag(value) {
  return Number(value) === 1 || value === true ? 1 : 0;
}

/** One step as the cloud keeps it, from a Run row (or a step from the cloud). */
function normalizeStep(row) {
  const type = runType(row?.type);
  const setNumber = Math.trunc(Number(row?.set_number));

  if (!type || !Number.isFinite(setNumber) || setNumber < 1) {
    return null;
  }

  return {
    type,
    set_number: setNumber,
    is_pause: flag(row.is_pause),
    distance: nonNegativeOrNull(row.distance),
    pace: row.pace == null ? null : String(row.pace).slice(0, 16),
    time: nonNegativeOrNull(row.time),
    actual_distance: nonNegativeOrNull(row.actual_distance),
    actual_duration_seconds:
      nonNegativeOrNull(row.actual_duration_seconds) == null
        ? null
        : Math.round(nonNegativeOrNull(row.actual_duration_seconds)),
    actual_pace: nonNegativeOrNull(row.actual_pace),
    done: flag(row.done),
  };
}

/** The steps to send, from a workout's Run rows in the order they are run. */
export function snapshotFromRows(rows) {
  return (Array.isArray(rows) ? rows : []).map(normalizeStep).filter(Boolean);
}

/**
 * The Run rows to write, from what the cloud sent. Anything that is not a
 * list of steps gives none.
 */
export function rowsFromSnapshot(steps) {
  return snapshotFromRows(steps);
}

/** The row upserted into public.treadmill_plan. */
export function buildTreadmillPlanCloudRow({ userId, cloudWorkoutId, rows }) {
  return {
    workout_type_instance_id: cloudWorkoutId,
    user_id: userId,
    format: TREADMILL_PLAN_SNAPSHOT_FORMAT,
    steps: snapshotFromRows(rows),
  };
}

/** The workout's id in the cloud, from its local row, or null. */
export function cloudWorkoutIdOf(workout) {
  const id = Math.trunc(
    Number(workout?.cloud_id ?? workout?.cloud_workout_type_instance_id)
  );

  return Number.isFinite(id) && id > 0 ? id : null;
}

/**
 * Before the migration has run, the table is not there: the plan stays on the
 * phone and is sent once it is. 42P01 is Postgres, PGRST205 is PostgREST's
 * schema cache.
 */
export function isMissingTreadmillPlanTableError(error) {
  const text = `${error?.message ?? ""} ${error?.details ?? ""}`.toLowerCase();

  return (
    error?.code === "42P01" ||
    error?.code === "PGRST205" ||
    (text.includes(TREADMILL_PLAN_CLOUD_TABLE) &&
      (text.includes("does not exist") || text.includes("schema cache")))
  );
}
