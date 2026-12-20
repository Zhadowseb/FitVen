// Which strength workouts came down from the cloud without their exercises,
// and which exercises without their sets.
//
// The workout rows are pulled on every launch, but nothing mounted pulls the
// exercises and sets under them: those used to come only when the workout was
// opened, or as a side effect of a write on this phone. A phone that only
// looks - a second phone, a new install - then held finished workouts with
// nothing in them, and every screen that reads the database instead of opening
// the workout (Home, statistics, records) showed them empty.
//
// Pure, so scripts/test-strength-backfill.js can run it on plain rows.

import { LIVE_STRENGTH_WORKOUT_TYPES } from "./liveWorkout";

// PostgREST cuts a response at its row limit without saying so. Fifty parents
// a request keeps even a workout of many exercises, or an exercise of many
// sets, far under it.
export const STRENGTH_BACKFILL_CHUNK_SIZE = 50;

function toId(value) {
  const number = Number(value);

  return Number.isInteger(number) && number > 0 ? number : null;
}

// The side-by-side cloud id: cloud_id first, the named column as fallback,
// the same order as resolveSideBySideCloudId.
function cloudIdOf(row, legacyColumn) {
  return toId(row?.cloud_id ?? row?.[legacyColumn]);
}

function isDeleted(row) {
  return row?.deleted_at !== null && row?.deleted_at !== undefined && row?.deleted_at !== "";
}

// An empty type is a strength workout, as the repository counts it.
function isStrengthWorkout(workout) {
  const type = String(workout?.workout_type ?? "").trim();

  return type === "" || LIVE_STRENGTH_WORKOUT_TYPES.has(type);
}

/** The key a workout or exercise is remembered by once it has been asked about. */
export function strengthBackfillKey(kind, cloudId, syncVersion) {
  return `${kind}:${cloudId}:${Number(syncVersion) || 0}`;
}

/**
 * The strength workouts with a cloud row and not one exercise row on this
 * phone, deleted ones included. `asked` holds the keys already asked about in
 * this app session: a workout that is empty in the cloud too is asked once per
 * version, not at every launch.
 */
export function findWorkoutsMissingExercises({
  workouts = [],
  exercises = [],
  asked = new Set(),
} = {}) {
  const workoutsWithExercises = new Set(
    exercises
      .map((exercise) => toId(exercise?.workout_type_instance_id))
      .filter((workoutId) => workoutId !== null)
  );
  const seen = new Set();
  const missing = [];

  for (const workout of workouts) {
    const cloudId = cloudIdOf(workout, "cloud_workout_type_instance_id");
    const workoutId = toId(workout?.workout_id);

    if (
      cloudId === null ||
      workoutId === null ||
      seen.has(cloudId) ||
      isDeleted(workout) ||
      !isStrengthWorkout(workout) ||
      workoutsWithExercises.has(workoutId)
    ) {
      continue;
    }

    const key = strengthBackfillKey("workout", cloudId, workout.sync_version);

    if (asked.has(key)) {
      continue;
    }

    seen.add(cloudId);
    missing.push({ cloudId, key });
  }

  return missing;
}

/**
 * The exercises with a cloud row and not one set row on this phone.
 * `exerciseIdsWithSets` holds the local exercise ids that have any.
 *
 * Their planned count is not asked: opening a workout runs
 * refreshExerciseDerivedFieldsFromSets over every exercise on the phone, which
 * writes `sets = 0` on each one whose sets have not come down yet. An exercise
 * that is empty in the cloud too is asked about once, like an empty workout.
 */
export function findExercisesMissingSets({
  exercises = [],
  exerciseIdsWithSets = new Set(),
  asked = new Set(),
} = {}) {
  const withSets = new Set(
    [...exerciseIdsWithSets].map(toId).filter((exerciseId) => exerciseId !== null)
  );
  const seen = new Set();
  const missing = [];

  for (const exercise of exercises) {
    const cloudId = cloudIdOf(exercise, "cloud_exercise_instance_id");
    const exerciseId = toId(exercise?.exercise_instance_id);

    if (
      cloudId === null ||
      exerciseId === null ||
      seen.has(cloudId) ||
      isDeleted(exercise) ||
      withSets.has(exerciseId)
    ) {
      continue;
    }

    const key = strengthBackfillKey("exercise", cloudId, exercise.sync_version);

    if (asked.has(key)) {
      continue;
    }

    seen.add(cloudId);
    missing.push({ cloudId, key });
  }

  return missing;
}

/** `ids` in runs of at most `size`, in order. */
export function chunkIds(ids, size = STRENGTH_BACKFILL_CHUNK_SIZE) {
  const step = Math.max(1, Math.trunc(Number(size)) || STRENGTH_BACKFILL_CHUNK_SIZE);
  const chunks = [];

  for (let start = 0; start < ids.length; start += step) {
    chunks.push(ids.slice(start, start + step));
  }

  return chunks;
}
