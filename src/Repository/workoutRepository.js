import { createNextSyncVersion, SQLITE_UUID_SQL } from "../Utils/syncUtils";
import {
  normalizeElapsedDurationSeconds,
  normalizeStoredTimestampSeconds,
} from "../Utils/timeUtils";
import { workoutExerciseCountSql, workoutSetCountSql } from "./programRepository";

function workoutDisplayLabelSql(workoutAlias = "w", workoutTypeAlias = "wt") {
  return `COALESCE(
    NULLIF(${workoutAlias}.label, ${workoutAlias}.workout_type),
    NULLIF(${workoutTypeAlias}.display_name, ''),
    ${workoutAlias}.label,
    ${workoutAlias}.workout_type
  )`;
}

/**
 * The finished workouts of the given types between two days (inclusive), with
 * the time on their clock. The Steps page counts strength workouts as step
 * equivalents from this; a workout with no time comes back with elapsed_time 0.
 * A day's date is "YYYY-MM-DD" or "DD.MM.YYYY" in the table, and comes back as
 * the first.
 */
export async function getFinishedWorkoutsOfTypesBetween(db, { types, fromIso, toIso }) {
  const placeholders = types.map(() => "?").join(", ");

  return db.getAllAsync(
    `SELECT workout_id, workout_type, label, elapsed_time, iso_date AS date
     FROM (
       SELECT
          w.workout_id,
          w.workout_type,
          w.label,
          COALESCE(w.elapsed_time, 0) AS elapsed_time,
          CASE
            WHEN d.date LIKE '__.__.____'
            THEN substr(d.date, 7, 4) || '-' || substr(d.date, 4, 2) || '-' || substr(d.date, 1, 2)
            ELSE d.date
          END AS iso_date
       FROM Workout_Type_Instance w
       JOIN Day d ON d.day_id = w.day_id
       WHERE w.workout_type IN (${placeholders})
         AND w.done = 1
         AND COALESCE(w.deleted_at, '') = ''
         AND COALESCE(d.deleted_at, '') = ''
     )
     WHERE iso_date BETWEEN ? AND ?
     ORDER BY iso_date ASC, workout_id ASC;`,
    [...types, fromIso, toIso]
  );
}

export async function getWorkoutHierarchyIds(db, workoutId) {
  return db.getFirstAsync(
    `SELECT
        d.day_id,
        d.microcycle_id,
        mc.mesocycle_id
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
     WHERE w.workout_id = ?;`,
    [workoutId]
  );
}

export async function getWorkoutPageMetadata(db, workoutId) {
  return db.getFirstAsync(
    `SELECT
        d.program_id,
        d.Weekday AS day,
        w.date,
        w.workout_type,
        w.label AS workout_instance_label,
        ${workoutDisplayLabelSql("w", "wt")} AS workout_label
     FROM Workout_Type_Instance w
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     JOIN Day d ON d.day_id = w.day_id
     WHERE w.workout_id = ?;`,
    [workoutId]
  );
}

export async function getDayHierarchyIds(db, dayId) {
  return db.getFirstAsync(
    `SELECT
        d.day_id,
        d.microcycle_id,
        mc.mesocycle_id
     FROM Day d
     LEFT JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
     WHERE d.day_id = ?;`,
    [dayId]
  );
}

export async function getWorkoutTimerState(db, workoutId) {
  return db.getFirstAsync(
    `SELECT
        done,
        original_start_time,
        timer_start,
        elapsed_time,
        run_focus_type
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

// What the centre match needs to know about a workout, and what it wrote.
export async function getWorkoutGymMatch(db, workoutId) {
  return db.getFirstAsync(
    `SELECT
        workout_id,
        cloud_workout_type_instance_id,
        workout_type,
        date,
        done,
        gym_id,
        start_latitude,
        start_longitude
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function setWorkoutGymMatch(
  db,
  { workoutId, gymId, startLatitude, startLongitude }
) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET gym_id = ?,
         start_latitude = ?,
         start_longitude = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [
      gymId ?? null,
      startLatitude ?? null,
      startLongitude ?? null,
      syncVersion,
      workoutId,
    ]
  );
}

export async function updateWorkoutRunFocusType(
  db,
  { workoutId, runFocusType }
) {
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET run_focus_type = ?
     WHERE workout_id = ?;`,
    [runFocusType ?? null, workoutId]
  );
}

export async function getWorkoutStartNotificationDetails(db, workoutId) {
  return db.getFirstAsync(
    `SELECT
        workout_id,
        cloud_id,
        cloud_workout_type_instance_id,
        sync_id,
        workout_type,
        label,
        date,
        done,
        is_active,
        original_start_time,
        timer_start,
        elapsed_time
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function getActiveWorkoutTimer(db) {
  return db.getFirstAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.label,
        w.date,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        d.program_id,
        d.Weekday AS day
     FROM Workout_Type_Instance w
     LEFT JOIN Day d ON d.day_id = w.day_id
     WHERE w.done = 0
       AND w.is_active = 1
       AND w.timer_start IS NOT NULL
       AND w.deleted_at IS NULL
     ORDER BY w.timer_start DESC, w.workout_id DESC
     LIMIT 1;`
  );
}

// The started, unfinished workouts whose clock is stopped - paused, the time
// they ran banked in elapsed_time - newest start first, in the shape
// getActiveWorkoutTimer has. Not by is_active: a pause clears it together
// with timer_start (persistWorkoutTimerState). How old one may be is decided
// in the service, since a start can still be in milliseconds on an old install.
export async function getPausedWorkouts(db, { limit = 5 } = {}) {
  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.label,
        w.date,
        w.done,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        d.program_id,
        d.Weekday AS day
     FROM Workout_Type_Instance w
     LEFT JOIN Day d ON d.day_id = w.day_id
     WHERE w.done = 0
       AND w.timer_start IS NULL
       AND w.original_start_time IS NOT NULL
       AND w.deleted_at IS NULL
     ORDER BY w.original_start_time DESC, w.workout_id DESC
     LIMIT ?;`,
    [limit]
  );
}

// The started, unfinished workouts of the given types, newest start first -
// running or paused. The lock-screen card picks the one it shows from these;
// how old a paused one may be is decided in the service, because a start time
// can still be stored in milliseconds on an old install. Not by is_active: a
// pause clears it along with timer_start, and a paused workout went missing
// here the same way it went missing from the square in the bottom navigation.
export async function getOpenStartedWorkoutsOfTypes(db, { types, limit = 5 }) {
  const typeList = [...(types ?? [])];

  if (!typeList.length) {
    return [];
  }

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.label,
        w.date,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time
     FROM Workout_Type_Instance w
     WHERE w.done = 0
       AND w.original_start_time IS NOT NULL
       AND w.deleted_at IS NULL
       AND w.workout_type IN (${typeList.map(() => "?").join(", ")})
     ORDER BY w.original_start_time DESC, w.workout_id DESC
     LIMIT ?;`,
    [...typeList, limit]
  );
}

// A workout for the given day that exists but has not been started yet, so the
// nav button can offer to start it instead of creating a new one.
export async function getStartableWorkout(db, { date }) {
  return db.getFirstAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.label,
        w.date,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        d.program_id,
        d.Weekday AS day
     FROM Workout_Type_Instance w
     LEFT JOIN Day d ON d.day_id = w.day_id
     WHERE w.done = 0
       AND w.is_active = 1
       AND w.timer_start IS NULL
       AND w.deleted_at IS NULL
       AND w.date = ?
     ORDER BY w.workout_id DESC
     LIMIT 1;`,
    [date]
  );
}

export async function updateWorkoutLabel(db, { workoutId, label }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET label = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [label, syncVersion, workoutId]
  );
}

/**
 * One workout that is not deleted, by its sync id or its local number: what
 * says which workout it is, or null.
 */
export async function getWorkoutIdentity(db, { workoutId = null, syncId = null }) {
  const row = await db.getFirstAsync(
    `SELECT workout_id, sync_id, workout_type, original_start_time
     FROM Workout_Type_Instance
     WHERE ${syncId ? "sync_id" : "workout_id"} = ?
       AND COALESCE(deleted_at, '') = ''
     LIMIT 1;`,
    [syncId ?? workoutId]
  );

  return row ?? null;
}

/**
 * The workout's sync_id, giving it one first if it has none - an older row
 * can lack it, and the split pins a workout by it. Giving it one is a change
 * the cloud has to hear, so it is marked for sync like any other write.
 */
export async function ensureWorkoutSyncId(db, workoutId) {
  const existing = await db.getFirstAsync(
    `SELECT sync_id FROM Workout_Type_Instance WHERE workout_id = ?;`,
    [workoutId]
  );

  if (!existing) {
    return null;
  }

  if (existing.sync_id) {
    return existing.sync_id;
  }

  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [createNextSyncVersion(), workoutId]
  );

  const updated = await db.getFirstAsync(
    `SELECT sync_id FROM Workout_Type_Instance WHERE workout_id = ?;`,
    [workoutId]
  );

  return updated?.sync_id ?? null;
}

export async function clearActiveWorkoutFlags(db) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET is_active = 0,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE is_active != 0;`
    ,
    [syncVersion]
  );
}

export async function normalizeActiveWorkoutFlags(db) {
  const resetSyncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET is_active = 0,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE is_active = 1
       AND (timer_start IS NULL OR done = 1);`,
    [resetSyncVersion]
  );

  const activeWorkouts = await db.getAllAsync(
    `SELECT workout_id
     FROM Workout_Type_Instance
     WHERE is_active = 1
       AND timer_start IS NOT NULL
       AND done = 0
     ORDER BY timer_start DESC, workout_id DESC;`
  );

  if (activeWorkouts.length <= 1) {
    return;
  }

  const [workoutToKeep, ...staleWorkouts] = activeWorkouts;

  for (const staleWorkout of staleWorkouts) {
    const syncVersion = createNextSyncVersion();
    await db.runAsync(
      `UPDATE Workout_Type_Instance
       SET is_active = 0,
           sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
           sync_version = ?,
           deleted_at = NULL,
           needs_sync = 1
       WHERE workout_id = ?;`,
      [syncVersion, staleWorkout.workout_id]
    );
  }
}

export async function setWorkoutActiveFlag(db, { workoutId, isActive }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET is_active = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [isActive ? 1 : 0, syncVersion, workoutId]
  );
}

export async function getActiveWorkoutForTracking(db) {
  return db.getFirstAsync(
    `SELECT workout_id
     FROM Workout_Type_Instance
     WHERE is_active = 1
       AND timer_start IS NOT NULL
       AND done = 0
     LIMIT 1;`
  );
}

export async function persistWorkoutTimerState(
  db,
  { workoutId, timerStart, elapsedTime }
) {
  const normalizedTimerStart = normalizeStoredTimestampSeconds(timerStart);
  const normalizedElapsedTime = normalizeElapsedDurationSeconds(elapsedTime, 0);
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET timer_start = ?,
         elapsed_time = ?,
         is_active = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [
      normalizedTimerStart,
      normalizedElapsedTime,
      normalizedTimerStart === null ? 0 : 1,
      syncVersion,
      workoutId,
    ]
  );
}

export async function updateWorkoutElapsedTime(db, { workoutId, elapsedTime }) {
  const normalizedElapsedTime = normalizeElapsedDurationSeconds(elapsedTime, 0);
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET elapsed_time = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [normalizedElapsedTime, syncVersion, workoutId]
  );
}

export async function getWorkoutOriginalStartTime(db, workoutId) {
  return db.getFirstAsync(
    `SELECT original_start_time
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function setWorkoutOriginalStartTime(db, { workoutId, startTime }) {
  const normalizedStartTime = normalizeStoredTimestampSeconds(startTime);
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET original_start_time = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [normalizedStartTime, syncVersion, workoutId]
  );
}

export async function getWorkoutStartTimestamp(db, workoutId) {
  return db.getFirstAsync(
    `SELECT start_ts
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function setWorkoutStartTimestamp(db, { workoutId, startTs }) {
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET start_ts = ?
     WHERE workout_id = ?;`,
    [startTs, workoutId]
  );
}

export async function stopWorkoutStopwatch(
  db,
  { workoutId, durationSeconds }
) {
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET start_ts = NULL,
         duration_seconds = ?
     WHERE workout_id = ?;`,
    [durationSeconds, workoutId]
  );
}

export async function updateWorkoutDone(db, { workoutId, done }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET done = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [done ? 1 : 0, syncVersion, workoutId]
  );
}

export async function resetWorkoutStateFields(db, workoutId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET done = 0,
         is_active = 0,
         original_start_time = NULL,
         timer_start = NULL,
         elapsed_time = 0,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [syncVersion, workoutId]
  );
}

export async function updateDayDoneFromWorkouts(db, dayId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Day
     SET done = (
       NOT EXISTS (
         SELECT 1
         FROM Workout_Type_Instance
         WHERE Workout_Type_Instance.day_id = Day.day_id
           AND Workout_Type_Instance.done = 0
       )
     ),
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE day_id = ?;`,
    [syncVersion, dayId]
  );
}

export async function updateMicrocycleDoneFromWorkouts(db, microcycleId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Microcycle
     SET done = (
       NOT EXISTS (
         SELECT 1
         FROM Workout_Type_Instance
         JOIN Day ON Day.day_id = Workout_Type_Instance.day_id
         WHERE Day.microcycle_id = Microcycle.microcycle_id
           AND Workout_Type_Instance.done = 0
       )
     ),
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE microcycle_id = ?;`,
    [syncVersion, microcycleId]
  );
}

export async function updateMesocycleDoneFromMicrocycles(db, mesocycleId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Mesocycle
     SET done = (
       NOT EXISTS (
         SELECT 1
         FROM Microcycle
         WHERE Microcycle.mesocycle_id = Mesocycle.mesocycle_id
           AND Microcycle.done = 0
       )
     ),
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE mesocycle_id = ?;`,
    [syncVersion, mesocycleId]
  );
}

/**
 * The workouts already sitting on a given day and not finished.
 *
 * Home offers these before it offers to start anything new: somebody who
 * planned a session this morning, or left one half-done at lunch, wants that
 * one back, not a second one beside it.
 *
 * Ordered so the first row is the one to open - a running timer first, then
 * one that was started and paused, then the most recently made. The date is
 * matched on its ISO form because the columns hold both spellings, the same
 * way the split guess reads it.
 *
 * The workout's own date decides, and the day's stands in when the workout's
 * is empty: `w.date` is NOT NULL, so a row written without one holds ''.
 * The day, the program and the counts are what Home's planned card draws.
 * A deleted day, and a program that is deleted or not started yet, hide
 * their planned workouts here the way they do in the calendar
 * (programRepository.getWorkoutsBetweenDates) - but not one already started.
 */
export async function getOpenWorkoutsForDate(db, { isoDate, limit = 5 }) {
  const isoDateSql = (column) => `
    CASE
      WHEN ${column} LIKE '__.__.____'
      THEN substr(${column}, 7, 4) || '-' || substr(${column}, 4, 2) || '-' || substr(${column}, 1, 2)
      ELSE ${column}
    END`;

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.label,
        w.date,
        w.timer_start,
        w.elapsed_time,
        w.is_active,
        w.original_start_time,
        d.program_id,
        d.Weekday AS day,
        d.date AS day_date,
        p.program_name,
        ${workoutExerciseCountSql("w")} AS exercise_count,
        ${workoutSetCountSql("w")} AS set_count
     FROM Workout_Type_Instance w
     LEFT JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     WHERE COALESCE(w.done, 0) = 0
       AND COALESCE(w.deleted_at, '') = ''
       AND (
         -- Started - running or paused - it is shown whatever its day and
         -- program say: the bottom bar shows it too, and hiding it would take
         -- the live panel away mid-workout.
         w.original_start_time IS NOT NULL
         OR w.timer_start IS NOT NULL
         OR (
           COALESCE(d.deleted_at, '') = ''
           AND (
             p.program_id IS NULL OR (
               COALESCE(p.deleted_at, '') = ''
               AND p.status != 'NOT_STARTED'
             )
           )
         )
       )
       AND COALESCE(NULLIF(${isoDateSql("w.date")}, ''), ${isoDateSql("d.date")}) = ?
     ORDER BY (w.timer_start IS NOT NULL) DESC,
              (w.original_start_time IS NOT NULL) DESC,
              w.workout_id DESC
     LIMIT ?;`,
    [isoDate, Math.max(1, Math.trunc(Number(limit) || 5))]
  );
}

// The day's date in its ISO form: the column holds both spellings, and the
// statistics sort and bucket on it.
const DAY_ISO_DATE_SQL = `
  CASE
    WHEN d.date LIKE '__.__.____'
    THEN substr(d.date, 7, 4) || '-' || substr(d.date, 4, 2) || '-' || substr(d.date, 1, 2)
    ELSE d.date
  END`;

/**
 * Every finished workout of any kind - strength, run, walk - with its day and
 * how long it took. The statistics count showing up from this, so a run
 * counts as a workout the same way a strength session does.
 */
export async function getCompletedWorkoutsForStatistics(db) {
  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.label,
        w.elapsed_time,
        d.date AS performed_date,
        ${DAY_ISO_DATE_SQL} AS performed_date_sort
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     WHERE w.done = 1
       AND COALESCE(w.deleted_at, '') = ''
       AND COALESCE(d.deleted_at, '') = ''
     ORDER BY performed_date_sort ASC, w.workout_id ASC;`
  );
}
