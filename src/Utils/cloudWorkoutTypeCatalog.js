// A workout whose type the cloud's catalog does not have yet.
//
// public.workout_type_instance.workout_type is a foreign key to
// public.workout_type(type) (supabase/migrations/20260429131030_workout-types.sql),
// so a workout of a type the catalog lacks is refused on upload. That happens
// to a new type between the app learning it and its migration being run - the
// treadmill, while 20261220090000_a-treadmill-workout-type.sql waits.
//
// The upload skips that one workout instead of stopping: every workout after
// it, and the exercises and sets that wait for them, still go up. The skipped
// one stays marked for upload, and goes the first time the type is there.

const FOREIGN_KEY_VIOLATION = "23503";
const CONSTRAINT = "workout_type_instance_workout_type_fkey";

/** True for the cloud refusing a workout because its type is not in the catalog. */
export function isWorkoutTypeMissingFromCloudError(error) {
  if (!error || String(error.code ?? "") !== FOREIGN_KEY_VIOLATION) {
    return false;
  }

  const text = `${error.message ?? ""} ${error.details ?? ""}`;

  return text.includes(CONSTRAINT);
}
