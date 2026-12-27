import { createNextSyncVersion, SQLITE_UUID_SQL } from "../Utils/syncUtils";
import { normalizeIsoDateString } from "../Utils/dateUtils";
import {
  CURRENT_WEIGHT_MODES_SQL,
  convertWeightSql,
  currentWeightModeSql,
  totalLoadSql,
} from "@utils/weightMode";

function normalizeSqliteParam(value) {
  if (value === undefined) {
    return null;
  }

  if (typeof value === "number" && !Number.isFinite(value)) {
    return null;
  }

  return value;
}

function sqliteParams(values) {
  return values.map(normalizeSqliteParam);
}

function workoutDisplayLabelSql(workoutAlias = "w", workoutTypeAlias = "wt") {
  return `COALESCE(
    NULLIF(${workoutAlias}.label, ${workoutAlias}.workout_type),
    NULLIF(${workoutTypeAlias}.display_name, ''),
    ${workoutAlias}.label,
    ${workoutAlias}.workout_type
  )`;
}

function localDateToIsoSql(dateExpression) {
  return `CASE
    WHEN ${dateExpression} LIKE '__.__.____'
    THEN substr(${dateExpression}, 7, 4) || '-' ||
         substr(${dateExpression}, 4, 2) || '-' ||
         substr(${dateExpression}, 1, 2)
    ELSE ${dateExpression}
  END`;
}

function localDateToIsoValue(value) {
  return normalizeIsoDateString(value) ?? value;
}

// Sickness is an absence, not a completed day. For progress displays only,
// workouts on a sick day count once that calendar day has passed. Keeping this
// as a derived value preserves Day.done and avoids syncing a false completion.
function completedWorkoutForProgressSql(dayAlias = "d", workoutAlias = "w") {
  const dayDateSql = localDateToIsoSql(`${dayAlias}.date`);

  return `CASE
    WHEN COALESCE(${workoutAlias}.done, 0) = 1
      OR (
        COALESCE(${dayAlias}.is_sick, 0) = 1
        AND date(${dayDateSql}) < date('now', 'localtime')
      )
    THEN 1
    ELSE 0
  END`;
}

function workoutHasPersonalRecordSql(workoutAlias = "w") {
  return `EXISTS (
    SELECT 1
    FROM Exercise_Instance pr_e
    JOIN "Set" pr_s ON pr_s.exercise_instance_id = pr_e.exercise_instance_id
    WHERE pr_e.workout_type_instance_id = ${workoutAlias}.workout_id
      AND COALESCE(pr_s.personal_record, 0) = 1
      AND COALESCE(pr_s.done, 0) = 1
      AND COALESCE(pr_s.failed, 0) = 0
      AND COALESCE(pr_e.deleted_at, '') = ''
      AND COALESCE(pr_s.deleted_at, '') = ''
  )`;
}

export async function createProgram(db, { programName, startDate, status }) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Program (
      program_name,
      start_date,
      status,
      sync_id,
      sync_version
    )
     VALUES (?, ?, ?, ${SQLITE_UUID_SQL}, ?);`,
    [programName, startDate, status, syncVersion]
  );
}

export async function getAppMetadataValue(db, metadataKey) {
  const row = await db.getFirstAsync(
    `SELECT metadata_value
     FROM App_Metadata
     WHERE metadata_key = ?;`,
    [metadataKey]
  );

  return row?.metadata_value ?? null;
}

export async function setAppMetadataValue(db, metadataKey, metadataValue) {
  return db.runAsync(
    `INSERT INTO App_Metadata (metadata_key, metadata_value)
     VALUES (?, ?)
     ON CONFLICT(metadata_key)
     DO UPDATE SET metadata_value = excluded.metadata_value;`,
    [metadataKey, metadataValue]
  );
}

/**
 * @param dirtyOnly Only the rows waiting to be uploaded. The upload path used
 *   to read the whole table across the bridge and drop the clean rows in JS,
 *   which on a full history is every row to find the handful that changed.
 *   Reconcile still wants them all - it matches cloud rows against local ones.
 */
export async function getProgramsForCloudSync(db, { dirtyOnly = false } = {}) {
  return db.getAllAsync(
    `SELECT
        program_id,
        cloud_id,
        cloud_program_id,
        remote_local_program_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        program_name,
        start_date,
        status,
        needs_sync
     FROM Program
     ${dirtyOnly ? "WHERE needs_sync = 1" : ""}
     ORDER BY program_id ASC;`
  );
}

export async function createProgramFromCloud(
  db,
  {
    cloudProgramId,
    remoteLocalProgramId,
    syncId,
    syncVersion,
    deletedAt,
    programName,
    startDate,
    status,
  }
) {
  return db.runAsync(
    `INSERT INTO Program (
      cloud_program_id,
      remote_local_program_id,
      sync_id,
      sync_version,
      deleted_at,
      program_name,
      start_date,
      status,
      needs_sync
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0);`,
    [
      cloudProgramId,
      remoteLocalProgramId,
      syncId,
      syncVersion,
      deletedAt,
      programName,
      startDate,
      status,
    ]
  );
}

// Writes only while the row is still at `expectedSyncVersion`, and says whether
// it did. See updateWorkoutFromCloud below, which this mirrors.
export async function updateProgramFromCloud(
  db,
  {
    programId,
    expectedSyncVersion,
    cloudProgramId,
    remoteLocalProgramId,
    syncId,
    syncVersion,
    deletedAt,
    programName,
    startDate,
    status,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("updateProgramFromCloud needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Program
     SET cloud_program_id = ?,
         remote_local_program_id = ?,
         sync_id = ?,
         sync_version = ?,
         deleted_at = ?,
         program_name = ?,
         start_date = ?,
         status = ?,
         needs_sync = 0
     WHERE program_id = ?
       AND sync_version IS ?;`,
    [
      cloudProgramId,
      remoteLocalProgramId,
      syncId,
      syncVersion,
      deletedAt,
      programName,
      startDate,
      status,
      programId,
      expectedSyncVersion,
    ]
  );

  return result.changes > 0;
}

// Clears needs_sync only while the row is still at `expectedSyncVersion`. See
// markWorkoutSynced below, which this mirrors.
export async function markProgramSynced(
  db,
  {
    programId,
    expectedSyncVersion,
    cloudProgramId,
    remoteLocalProgramId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("markProgramSynced needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Program
     SET cloud_program_id = ?,
         remote_local_program_id = COALESCE(?, remote_local_program_id, program_id),
         sync_id = COALESCE(?, sync_id),
         sync_version = COALESCE(?, sync_version),
         deleted_at = ?,
         needs_sync = 0
     WHERE program_id = ?
       AND sync_version IS ?;`,
    sqliteParams([
      cloudProgramId,
      remoteLocalProgramId,
      syncId,
      syncVersion,
      deletedAt,
      programId,
      expectedSyncVersion,
    ])
  );

  if (result.changes > 0) {
    return;
  }

  await updateProgramCloudIdentity(db, {
    programId,
    cloudProgramId,
    remoteLocalProgramId,
    syncId,
  });
}

// Records which cloud row this is. The cloud's sync_version and deleted_at are
// taken only by a row with nothing to upload: a row with needs_sync = 1 keeps
// its own, because they belong to its edit, and its upload compares its
// version with the cloud's to decide which of the two wins. A child's upload
// looks its parent up through here (ensureProgramCloudIdentity and the six
// like it), so without this a parent the cloud had just beaten took the
// cloud's version and went up over the newer edit on the next pass, and a
// parent edited mid-pass was set back to the version before its edit.
// Every update*CloudIdentity in this file and in weightliftingRepository
// follows the same rule.
export async function updateProgramCloudIdentity(
  db,
  {
    programId,
    cloudProgramId,
    remoteLocalProgramId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  await db.runAsync(
    `UPDATE Program
     SET cloud_program_id = ?,
         remote_local_program_id = COALESCE(?, remote_local_program_id, program_id),
         sync_id = COALESCE(?, sync_id),
         sync_version = CASE WHEN needs_sync = 1 THEN sync_version ELSE COALESCE(?, sync_version) END,
         deleted_at = CASE WHEN needs_sync = 1 THEN deleted_at ELSE COALESCE(?, deleted_at) END
     WHERE program_id = ?;`,
    sqliteParams([
      cloudProgramId,
      remoteLocalProgramId,
      syncId,
      syncVersion,
      deletedAt,
      programId,
    ])
  );
}

export async function markProgramForCloudResync(db, { programId }) {
  await db.runAsync(
    `UPDATE Program
     SET cloud_id = NULL,
         cloud_program_id = NULL,
         needs_sync = 1
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function getProgramSyncMetadata(db, programId) {
  return db.getFirstAsync(
    `SELECT
        program_id,
        cloud_id,
        cloud_program_id,
        remote_local_program_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        needs_sync
     FROM Program
     WHERE program_id = ?;`,
    [programId]
  );
}

/**
 * @param dirtyOnly Only the rows waiting to be uploaded. The upload path used
 *   to read the whole table across the bridge and drop the clean rows in JS,
 *   which on a full history is every row to find the handful that changed.
 *   Reconcile still wants them all - it matches cloud rows against local ones.
 */
export async function getMesocyclesForCloudSync(db, { dirtyOnly = false } = {}) {
  return db.getAllAsync(
    `SELECT
        mesocycle_id,
        cloud_id,
        cloud_mesocycle_id,
        remote_local_mesocycle_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        program_id,
        mesocycle_number,
        weeks,
        focus,
        done,
        needs_sync
     FROM Mesocycle
     ${dirtyOnly ? "WHERE needs_sync = 1" : ""}
     ORDER BY mesocycle_id ASC;`
  );
}

/**
 * A mesocycle or microcycle from the cloud keeps the cloud's local number as
 * its own id, as it always has - but only a number that is a phone's (1 up)
 * and that no row here already has. Otherwise the insert would fail the whole
 * pull: a phone whose database started over already uses the old phone's
 * numbers, and a spare number (cloudSyncShared, spareLocalNumber) is negative.
 */
export async function isMesocycleIdFree(db, mesocycleId) {
  if (!Number.isInteger(mesocycleId) || mesocycleId < 1) {
    return false;
  }

  return !(await db.getFirstAsync(
    `SELECT 1 AS taken FROM Mesocycle WHERE mesocycle_id = ?;`,
    [mesocycleId]
  ));
}

export async function isMicrocycleIdFree(db, microcycleId) {
  if (!Number.isInteger(microcycleId) || microcycleId < 1) {
    return false;
  }

  return !(await db.getFirstAsync(
    `SELECT 1 AS taken FROM Microcycle WHERE microcycle_id = ?;`,
    [microcycleId]
  ));
}

export async function createMesocycleFromCloud(
  db,
  {
    localMesocycleId,
    cloudMesocycleId,
    remoteLocalMesocycleId,
    syncId,
    syncVersion,
    deletedAt,
    programId,
    mesocycleNumber,
    weeks,
    focus,
    done,
  }
) {
  return db.runAsync(
    `INSERT INTO Mesocycle (
      mesocycle_id,
      cloud_mesocycle_id,
      remote_local_mesocycle_id,
      sync_id,
      sync_version,
      deleted_at,
      program_id,
      mesocycle_number,
      weeks,
      focus,
      done,
      needs_sync
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0);`,
    [
      localMesocycleId,
      cloudMesocycleId,
      remoteLocalMesocycleId,
      syncId,
      syncVersion,
      deletedAt,
      programId,
      mesocycleNumber,
      weeks,
      focus,
      done ? 1 : 0,
    ]
  );
}

// Writes only while the row is still at `expectedSyncVersion`, and says whether
// it did. See updateWorkoutFromCloud below, which this mirrors.
export async function updateMesocycleFromCloud(
  db,
  {
    mesocycleId,
    expectedSyncVersion,
    cloudMesocycleId,
    remoteLocalMesocycleId,
    syncId,
    syncVersion,
    deletedAt,
    programId,
    mesocycleNumber,
    weeks,
    focus,
    done,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("updateMesocycleFromCloud needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Mesocycle
     SET cloud_mesocycle_id = ?,
         remote_local_mesocycle_id = ?,
         sync_id = ?,
         sync_version = ?,
         deleted_at = ?,
         program_id = ?,
         mesocycle_number = ?,
         weeks = ?,
         focus = ?,
         done = ?,
         needs_sync = 0
     WHERE mesocycle_id = ?
       AND sync_version IS ?;`,
    [
      cloudMesocycleId,
      remoteLocalMesocycleId,
      syncId,
      syncVersion,
      deletedAt,
      programId,
      mesocycleNumber,
      weeks,
      focus,
      done ? 1 : 0,
      mesocycleId,
      expectedSyncVersion,
    ]
  );

  return result.changes > 0;
}

// Clears needs_sync only while the row is still at `expectedSyncVersion`. See
// markWorkoutSynced below, which this mirrors.
export async function markMesocycleSynced(
  db,
  {
    mesocycleId,
    expectedSyncVersion,
    cloudMesocycleId,
    remoteLocalMesocycleId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("markMesocycleSynced needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Mesocycle
     SET cloud_mesocycle_id = ?,
         remote_local_mesocycle_id = COALESCE(?, remote_local_mesocycle_id, mesocycle_id),
         sync_id = COALESCE(?, sync_id),
         sync_version = COALESCE(?, sync_version),
         deleted_at = ?,
         needs_sync = 0
     WHERE mesocycle_id = ?
       AND sync_version IS ?;`,
    sqliteParams([
      cloudMesocycleId,
      remoteLocalMesocycleId,
      syncId,
      syncVersion,
      deletedAt,
      mesocycleId,
      expectedSyncVersion,
    ])
  );

  if (result.changes > 0) {
    return;
  }

  await updateMesocycleCloudIdentity(db, {
    mesocycleId,
    cloudMesocycleId,
    remoteLocalMesocycleId,
    syncId,
  });
}

// A row waiting to upload keeps its own version. See updateProgramCloudIdentity.
export async function updateMesocycleCloudIdentity(
  db,
  {
    mesocycleId,
    cloudMesocycleId,
    remoteLocalMesocycleId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  await db.runAsync(
    `UPDATE Mesocycle
     SET cloud_mesocycle_id = ?,
         remote_local_mesocycle_id = COALESCE(?, remote_local_mesocycle_id, mesocycle_id),
         sync_id = COALESCE(?, sync_id),
         sync_version = CASE WHEN needs_sync = 1 THEN sync_version ELSE COALESCE(?, sync_version) END,
         deleted_at = CASE WHEN needs_sync = 1 THEN deleted_at ELSE COALESCE(?, deleted_at) END
     WHERE mesocycle_id = ?;`,
    sqliteParams([
      cloudMesocycleId,
      remoteLocalMesocycleId,
      syncId,
      syncVersion,
      deletedAt,
      mesocycleId,
    ])
  );
}

export async function markMesocycleForCloudResync(db, { mesocycleId }) {
  await db.runAsync(
    `UPDATE Mesocycle
     SET cloud_id = NULL,
         cloud_mesocycle_id = NULL,
         needs_sync = 1
     WHERE mesocycle_id = ?;`,
    [mesocycleId]
  );
}

export async function getMesocycleSyncMetadata(db, mesocycleId) {
  return db.getFirstAsync(
    `SELECT
        mesocycle_id,
        cloud_id,
        cloud_mesocycle_id,
        remote_local_mesocycle_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        needs_sync
     FROM Mesocycle
     WHERE mesocycle_id = ?;`,
    [mesocycleId]
  );
}

/**
 * @param dirtyOnly Only the rows waiting to be uploaded. The upload path used
 *   to read the whole table across the bridge and drop the clean rows in JS,
 *   which on a full history is every row to find the handful that changed.
 *   Reconcile still wants them all - it matches cloud rows against local ones.
 */
export async function getMicrocyclesForCloudSync(db, { dirtyOnly = false } = {}) {
  return db.getAllAsync(
    `SELECT
        microcycle_id,
        cloud_id,
        cloud_microcycle_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        mesocycle_id,
        microcycle_number,
        focus,
        done,
        needs_sync
     FROM Microcycle
     ${dirtyOnly ? "WHERE needs_sync = 1" : ""}
     ORDER BY microcycle_id ASC;`
  );
}

export async function createMicrocycleFromCloud(
  db,
  {
    localMicrocycleId,
    cloudMicrocycleId,
    syncId,
    syncVersion,
    deletedAt,
    mesocycleId,
    microcycleNumber,
    focus,
    done,
  }
) {
  return db.runAsync(
    `INSERT INTO Microcycle (
      microcycle_id,
      cloud_microcycle_id,
      sync_id,
      sync_version,
      deleted_at,
      mesocycle_id,
      microcycle_number,
      focus,
      done,
      needs_sync
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0);`,
    [
      localMicrocycleId,
      cloudMicrocycleId,
      syncId,
      syncVersion,
      deletedAt,
      mesocycleId,
      microcycleNumber,
      focus,
      done ? 1 : 0,
    ]
  );
}

// Writes only while the row is still at `expectedSyncVersion`, and says whether
// it did. See updateWorkoutFromCloud below, which this mirrors.
export async function updateMicrocycleFromCloud(
  db,
  {
    microcycleId,
    expectedSyncVersion,
    cloudMicrocycleId,
    syncId,
    syncVersion,
    deletedAt,
    mesocycleId,
    microcycleNumber,
    focus,
    done,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("updateMicrocycleFromCloud needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Microcycle
     SET cloud_microcycle_id = ?,
         sync_id = ?,
         sync_version = ?,
         deleted_at = ?,
         mesocycle_id = ?,
         microcycle_number = ?,
         focus = ?,
         done = ?,
         needs_sync = 0
     WHERE microcycle_id = ?
       AND sync_version IS ?;`,
    [
      cloudMicrocycleId,
      syncId,
      syncVersion,
      deletedAt,
      mesocycleId,
      microcycleNumber,
      focus,
      done ? 1 : 0,
      microcycleId,
      expectedSyncVersion,
    ]
  );

  return result.changes > 0;
}

// Clears needs_sync only while the row is still at `expectedSyncVersion`. See
// markWorkoutSynced below, which this mirrors.
export async function markMicrocycleSynced(
  db,
  {
    microcycleId,
    expectedSyncVersion,
    cloudMicrocycleId,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("markMicrocycleSynced needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Microcycle
     SET cloud_microcycle_id = ?,
         sync_id = COALESCE(?, sync_id),
         sync_version = COALESCE(?, sync_version),
         deleted_at = ?,
         needs_sync = 0
     WHERE microcycle_id = ?
       AND sync_version IS ?;`,
    sqliteParams([
      cloudMicrocycleId,
      syncId,
      syncVersion,
      deletedAt,
      microcycleId,
      expectedSyncVersion,
    ])
  );

  if (result.changes > 0) {
    return;
  }

  await updateMicrocycleCloudIdentity(db, {
    microcycleId,
    cloudMicrocycleId,
    syncId,
  });
}

// A row waiting to upload keeps its own version. See updateProgramCloudIdentity.
export async function updateMicrocycleCloudIdentity(
  db,
  { microcycleId, cloudMicrocycleId, syncId = null, syncVersion = null, deletedAt = null }
) {
  await db.runAsync(
    `UPDATE Microcycle
     SET cloud_microcycle_id = ?,
         sync_id = COALESCE(?, sync_id),
         sync_version = CASE WHEN needs_sync = 1 THEN sync_version ELSE COALESCE(?, sync_version) END,
         deleted_at = CASE WHEN needs_sync = 1 THEN deleted_at ELSE COALESCE(?, deleted_at) END
     WHERE microcycle_id = ?;`,
    sqliteParams([cloudMicrocycleId, syncId, syncVersion, deletedAt, microcycleId])
  );
}

export async function markMicrocycleForCloudResync(db, { microcycleId }) {
  await db.runAsync(
    `UPDATE Microcycle
     SET cloud_id = NULL,
         cloud_microcycle_id = NULL,
         needs_sync = 1
     WHERE microcycle_id = ?;`,
    [microcycleId]
  );
}

export async function getMicrocycleSyncMetadata(db, microcycleId) {
  return db.getFirstAsync(
    `SELECT
        microcycle_id,
        cloud_id,
        cloud_microcycle_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        needs_sync
     FROM Microcycle
     WHERE microcycle_id = ?;`,
    [microcycleId]
  );
}

export async function getQueuedMicrocycleDeletes(db) {
  return db.getAllAsync(
    `SELECT
        microcycle_sync_delete_id,
        cloud_microcycle_id,
        sync_id,
        sync_version,
        deleted_at
     FROM Microcycle_Sync_Delete
     ORDER BY microcycle_sync_delete_id ASC;`
  );
}

export async function queueMicrocycleDeleteSync(
  db,
  { cloudMicrocycleId, syncId = null, syncVersion = 0, deletedAt }
) {
  await db.runAsync(
    `INSERT OR IGNORE INTO Microcycle_Sync_Delete (
      cloud_microcycle_id,
      sync_id,
      sync_version,
      deleted_at
    ) VALUES (?, ?, ?, ?);`,
    [cloudMicrocycleId, syncId, syncVersion, deletedAt]
  );
}

export async function deleteQueuedMicrocycleDelete(db, queueId) {
  await db.runAsync(
    `DELETE FROM Microcycle_Sync_Delete
     WHERE microcycle_sync_delete_id = ?;`,
    [queueId]
  );
}

export async function getQueuedDayDeletes(db) {
  return db.getAllAsync(
    `SELECT
        day_sync_delete_id,
        cloud_day_id,
        sync_id,
        sync_version,
        deleted_at
     FROM Day_Sync_Delete
     ORDER BY day_sync_delete_id ASC;`
  );
}

export async function queueDayDeleteSync(
  db,
  { cloudDayId, syncId = null, syncVersion = 0, deletedAt }
) {
  await db.runAsync(
    `INSERT INTO Day_Sync_Delete (cloud_day_id, sync_id, sync_version, deleted_at)
     SELECT ?, ?, ?, ?
     WHERE NOT EXISTS (
       SELECT 1 FROM Day_Sync_Delete WHERE cloud_day_id IS ? AND sync_id IS ?
     );`,
    [cloudDayId, syncId, syncVersion, deletedAt, cloudDayId, syncId]
  );
}

export async function deleteQueuedDayDelete(db, queueId) {
  await db.runAsync(
    `DELETE FROM Day_Sync_Delete
     WHERE day_sync_delete_id = ?;`,
    [queueId]
  );
}

// The levels under a program, lowest first, each with how the one below joins it.
const HIERARCHY_LEVELS = [
  { level: "set", table: '"Set" s', id: "s.sets_id", cloudId: "s.cloud_set_id", localId: "s.remote_local_set_id" },
  { level: "exercise", table: "Exercise_Instance e", join: "e.exercise_instance_id = s.exercise_instance_id", id: "e.exercise_instance_id", cloudId: "e.cloud_exercise_instance_id", localId: "e.remote_local_exercise_instance_id" },
  { level: "workout", table: "Workout_Type_Instance w", join: "w.workout_id = e.workout_type_instance_id", id: "w.workout_id", cloudId: "w.cloud_workout_type_instance_id", localId: "w.remote_local_workout_type_instance_id" },
  { level: "day", table: "Day d", join: "d.day_id = w.day_id", id: "d.day_id", cloudId: "d.cloud_day_id", localId: "d.remote_local_day_id" },
  { level: "microcycle", table: "Microcycle mc", join: "mc.microcycle_id = d.microcycle_id", id: "mc.microcycle_id", cloudId: "mc.cloud_microcycle_id", localId: "NULL" },
  { level: "mesocycle", table: "Mesocycle m", join: "m.mesocycle_id = mc.mesocycle_id", id: "m.mesocycle_id", cloudId: "m.cloud_mesocycle_id", localId: "m.remote_local_mesocycle_id" },
  { level: "program", table: "Program p", join: "p.program_id = m.program_id", id: "p.program_id" },
];
const WORKOUT_LEVEL = 2;

/**
 * Everything on this phone under one row, as the cloud sync knows it. `level`
 * is the row's own ("program" down to "exercise"); it is not in the answer.
 * Exercises and sets come with the workout they lie in.
 */
export async function getSyncIdentitiesUnder(db, level, id) {
  const top = HIERARCHY_LEVELS.findIndex((entry) => entry.level === level);
  const identities = [];

  for (let index = 0; index < top; index += 1) {
    const row = HIERARCHY_LEVELS[index];
    const alias = row.id.split(".")[0];
    const isInWorkout = index < WORKOUT_LEVEL;
    const last = isInWorkout ? Math.max(top, WORKOUT_LEVEL) : top;
    const joins = HIERARCHY_LEVELS.slice(index + 1, last + 1)
      .map((entry) => `LEFT JOIN ${entry.table} ON ${entry.join}`)
      .join(" ");
    const rows = await db.getAllAsync(
      `SELECT
          ${row.id} AS id,
          COALESCE(${alias}.cloud_id, ${row.cloudId}) AS cloud_id,
          ${row.localId} AS remote_local_id,
          ${alias}.sync_id,
          ${alias}.sync_version
          ${isInWorkout
            ? `, w.workout_id,
               w.remote_local_workout_type_instance_id AS workout_remote_local_id,
               w.date AS workout_date,
               w.started_from AS workout_started_from`
            : ""}
       FROM ${row.table} ${joins}
       WHERE ${HIERARCHY_LEVELS[top].id} = ?
       ORDER BY ${row.id} ASC;`,
      [id]
    );

    identities.push(...rows.map((found) => ({ level: row.level, ...found })));
  }

  return identities;
}

// By the level's name: the table in the cloud.
const NOTED_TABLES = { set: "set", exercise: "exercise_instance", workout: "workout_type_instance", day: "Day" };
const DAY_LEVEL = 3;

/**
 * Writes down what a row said and where it lay, before it is deleted here. The
 * delete queues only hold its ids, and those can be another record's in the
 * cloud (cloudSync/ownDeletes.js). Kept in Sync_Outbox, which every version has.
 */
export async function noteDeletedRow(db, level, id) {
  const index = HIERARCHY_LEVELS.findIndex((entry) => entry.level === level);
  const row = HIERARCHY_LEVELS[index];
  const alias = row.id.split(".")[0];
  const joins = HIERARCHY_LEVELS.slice(index + 1, DAY_LEVEL + 1)
    .map((entry) => `LEFT JOIN ${entry.table} ON ${entry.join}`)
    .join(" ");
  const said = await db.getFirstAsync(
    `SELECT
        COALESCE(${alias}.cloud_id, ${row.cloudId}) AS cloud_id,
        ${alias}.sync_id,
        ${alias}.sync_version,
        ${index <= 1 ? "e.exercise_name" : "NULL"} AS exercise_name,
        ${index < DAY_LEVEL ? "w.date" : "d.date"} AS date,
        d.program_id,
        d.microcycle_id
     FROM ${row.table} ${joins}
     WHERE ${row.id} = ?;`,
    [id]
  );

  if (!said) {
    return;
  }

  await db.runAsync(
    `INSERT INTO Sync_Outbox (entity_table, entity_local_id, entity_cloud_id, operation, payload_json)
     VALUES (?, ?, ?, 'delete', ?);`,
    [NOTED_TABLES[level], id, said.cloud_id, JSON.stringify(said)]
  );
}

/** What the deleted rows said, the oldest first. */
export async function getDeletedRowNotes(db) {
  return db.getAllAsync(
    `SELECT sync_outbox_id, entity_table, entity_cloud_id, payload_json
     FROM Sync_Outbox
     WHERE operation = 'delete'
     ORDER BY sync_outbox_id ASC;`
  );
}

export async function removeDeletedRowNote(db, noteId) {
  await db.runAsync("DELETE FROM Sync_Outbox WHERE sync_outbox_id = ?;", [noteId]);
}

export async function getQueuedMesocycleDeletes(db) {
  return db.getAllAsync(
    `SELECT
        mesocycle_sync_delete_id,
        cloud_mesocycle_id,
        sync_id,
        sync_version,
        deleted_at
     FROM Mesocycle_Sync_Delete
     ORDER BY mesocycle_sync_delete_id ASC;`
  );
}

export async function queueMesocycleDeleteSync(
  db,
  { cloudMesocycleId, syncId = null, syncVersion = 0, deletedAt }
) {
  await db.runAsync(
    `INSERT OR IGNORE INTO Mesocycle_Sync_Delete (
      cloud_mesocycle_id,
      sync_id,
      sync_version,
      deleted_at
    ) VALUES (?, ?, ?, ?);`,
    [cloudMesocycleId, syncId, syncVersion, deletedAt]
  );
}

export async function deleteQueuedMesocycleDelete(db, queueId) {
  await db.runAsync(
    `DELETE FROM Mesocycle_Sync_Delete
     WHERE mesocycle_sync_delete_id = ?;`,
    [queueId]
  );
}

export async function getQueuedProgramDeletes(db) {
  return db.getAllAsync(
    `SELECT
        program_sync_delete_id,
        cloud_program_id,
        sync_id,
        sync_version,
        deleted_at
     FROM Program_Sync_Delete
     ORDER BY program_sync_delete_id ASC;`
  );
}

export async function queueProgramDeleteSync(
  db,
  { cloudProgramId, syncId = null, syncVersion = 0, deletedAt }
) {
  await db.runAsync(
    `INSERT OR IGNORE INTO Program_Sync_Delete (
      cloud_program_id,
      sync_id,
      sync_version,
      deleted_at
    ) VALUES (?, ?, ?, ?);`,
    [cloudProgramId, syncId, syncVersion, deletedAt]
  );
}

export async function deleteQueuedProgramDelete(db, queueId) {
  await db.runAsync(
    `DELETE FROM Program_Sync_Delete
     WHERE program_sync_delete_id = ?;`,
    [queueId]
  );
}

export async function getProgramsOverview(db) {
  return db.getAllAsync(
    `SELECT
        p.program_id,
        p.program_name,
        p.start_date,
        p.status,
        COALESCE(mesocycles.mesocycle_count, 0) AS mesocycle_count,
        COALESCE(microcycles.week_count, 0) AS week_count,
        COALESCE(days.day_count, 0) AS day_count,
        COALESCE(workouts.workout_count, 0) AS workout_count,
        COALESCE(workouts.completed_workout_count, 0) AS completed_workout_count,
        workouts.workout_types
     FROM Program p
     LEFT JOIN (
        SELECT
          program_id,
          COUNT(*) AS mesocycle_count
        FROM Mesocycle
        GROUP BY program_id
     ) mesocycles
       ON mesocycles.program_id = p.program_id
     LEFT JOIN (
        SELECT
          m.program_id,
          COUNT(*) AS week_count
        FROM Microcycle mc
        JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
        GROUP BY m.program_id
     ) microcycles
       ON microcycles.program_id = p.program_id
     LEFT JOIN (
        SELECT
          program_id,
          COUNT(*) AS day_count
        FROM Day
        GROUP BY program_id
     ) days
       ON days.program_id = p.program_id
     LEFT JOIN (
        SELECT
          d.program_id,
          COUNT(w.workout_id) AS workout_count,
          SUM(${completedWorkoutForProgressSql("d", "w")}) AS completed_workout_count,
          GROUP_CONCAT(DISTINCT w.workout_type) AS workout_types
        FROM Day d
        LEFT JOIN Workout_Type_Instance w
          ON w.day_id = d.day_id
        GROUP BY d.program_id
     ) workouts
       ON workouts.program_id = p.program_id
     ORDER BY p.start_date DESC, p.program_id DESC;`
  );
}

export async function getProgramOptions(db) {
  const startIsoDateSql = localDateToIsoSql("p.start_date");

  return db.getAllAsync(
    `SELECT
        p.program_id,
        p.program_name,
        p.start_date,
        p.status
     FROM Program p
     WHERE COALESCE(p.deleted_at, '') = ''
     ORDER BY date(${startIsoDateSql}) DESC, p.program_id DESC;`
  );
}

export async function getActiveProgram(db) {
  const startIsoDateSql = localDateToIsoSql("start_date");

  return db.getFirstAsync(
    `SELECT program_id, program_name, start_date
     FROM Program
     WHERE status = 'ACTIVE'
       AND deleted_at IS NULL
     ORDER BY date(${startIsoDateSql}) DESC, program_id DESC
     LIMIT 1;`
  );
}

export async function getProgramStatus(db, programId) {
  return db.getFirstAsync(
    `SELECT status
     FROM Program
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function getProgramName(db, programId) {
  return db.getFirstAsync(
    `SELECT program_name
     FROM Program
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function getProgramBestExerciseSelections(db, programId) {
  return db.getAllAsync(
    `SELECT exercise_name, is_selected
     FROM Program_Best_Exercise
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function insertProgramBestExerciseSelection(
  db,
  { programId, exerciseName, isSelected = true }
) {
  await db.runAsync(
    `INSERT OR IGNORE INTO Program_Best_Exercise (
      program_id,
      exercise_name,
      is_selected
    ) VALUES (?, ?, ?);`,
    [programId, exerciseName, isSelected ? 1 : 0]
  );
}

export async function upsertProgramBestExerciseSelection(
  db,
  { programId, exerciseName, isSelected }
) {
  await db.runAsync(
    `INSERT INTO Program_Best_Exercise (
      program_id,
      exercise_name,
      is_selected
    ) VALUES (?, ?, ?)
     ON CONFLICT(program_id, exercise_name)
     DO UPDATE SET is_selected = excluded.is_selected;`,
    [programId, exerciseName, isSelected ? 1 : 0]
  );
}

export async function updateProgramStatus(db, { programId, status }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Program
     SET status = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE program_id = ?;`,
    [status, syncVersion, programId]
  );
}

export async function updateProgramStartAndStatus(
  db,
  { programId, startDate, status }
) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Program
     SET start_date = ?,
         status = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE program_id = ?;`,
    [startDate, status, syncVersion, programId]
  );
}

export async function updateProgramName(db, { programId, programName }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Program
     SET program_name = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE program_id = ?;`,
    [programName, syncVersion, programId]
  );
}

export async function getProgramDayCount(db, programId) {
  return db.getFirstAsync(
    `SELECT COUNT(*) AS total_days
     FROM Day
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function getProgramDaysForScheduleShift(db, programId) {
  return db.getAllAsync(
    `SELECT day_id, date
     FROM Day
     WHERE program_id = ?
     ORDER BY date ASC, day_id ASC;`,
    [programId]
  );
}

export async function updateProgramDayDate(db, { dayId, date }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Day
     SET date = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE day_id = ?;`,
    [date, syncVersion, dayId]
  );
}

export async function alignProgramWorkoutDates(db, programId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET date = (
           SELECT d.date
           FROM Day d
           WHERE d.day_id = Workout_Type_Instance.day_id
         ),
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE day_id IN (
       SELECT day_id
       FROM Day
       WHERE program_id = ?
     );`,
    [syncVersion, programId]
  );
}

export async function getDayByProgramAndDate(db, { programId, date }) {
  return db.getFirstAsync(
    `SELECT day_id, Weekday
     FROM Day
     WHERE program_id = ?
       AND date = ?;`,
    [programId, date]
  );
}

export async function getStandaloneDayByDate(db, { date }) {
  return db.getFirstAsync(
    `SELECT day_id, Weekday
     FROM Day
     WHERE program_id IS NULL
       AND microcycle_id IS NULL
       AND date = ?
       AND deleted_at IS NULL;`,
    [date]
  );
}

export async function getWorkoutsByDayId(db, dayId) {
  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.done,
        w.day_id,
        w.is_active,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        w.gym_id,
        ${workoutHasPersonalRecordSql("w")} AS has_personal_record
     FROM Workout_Type_Instance w
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.day_id = ?;`,
    [dayId]
  );
}

export async function getWorkoutOptions(db, programId) {
  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.date
     FROM Workout_Type_Instance w
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     JOIN Day d ON d.day_id = w.day_id
     WHERE d.program_id = ?
     ORDER BY w.date;`,
    [programId]
  );
}

/**
 * The first workout in the range that is not finished yet.
 *
 * Home shows one 'up next' card, and used to get it by fetching every
 * workout between tomorrow and 180 days out and taking the first unfinished
 * one - up to 180 rows, each running the personal-record subquery, to fill in
 * a weekday, a date and a title. The card reads none of the rest.
 */
export async function getNextUnfinishedWorkoutBetweenDates(
  db,
  { startIsoDate, endIsoDate }
) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");

  return db.getFirstAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.date,
        ${workoutIsoDateSql} AS date_iso,
        w.done,
        w.day_id,
        d.Weekday AS weekday,
        d.program_id,
        p.program_name
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND COALESCE(w.done, 0) != 1
       AND (
         p.program_id IS NULL OR (
           p.deleted_at IS NULL
           AND p.status != 'NOT_STARTED'
         )
       )
       AND date(${workoutIsoDateSql}) BETWEEN date(?) AND date(?)
      ORDER BY date_iso ASC, COALESCE(p.program_name, '') COLLATE NOCASE ASC, w.workout_id ASC
      LIMIT 1;`,
    [startIsoDate, endIsoDate]
  );
}

// The types that are strength training - the set weightliftingService
// classifies by and workoutService guesses a split from. A run or a walk has no
// sets to replace; a workout with no type is a resistance workout.
const STRENGTH_WORKOUT_TYPES = ["Resistance", "StrengthTraining", "Upperbody", "Legs"];

/**
 * The strength workouts still to do, from a day on, nearest first: what Ask
 * FitVen picks the "next Push A" from. Planned means not done and not begun -
 * a workout with a set already ticked off is being done, not planned, and its
 * sets are not the AI's to replace.
 *
 * Same filters as getNextUnfinishedWorkoutBetweenDates (deleted rows, a program
 * that has not started) and the same order. The label is the one the person
 * sees; matching it is left to the caller, which compares names without regard
 * to case or accents.
 */
export async function getPlannedStrengthWorkoutsFrom(
  db,
  { fromIsoDate, limit = 400 }
) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.date,
        ${workoutIsoDateSql} AS date_iso,
        w.day_id,
        d.program_id
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND COALESCE(w.done, 0) != 1
       AND COALESCE(NULLIF(w.workout_type, ''), 'Resistance') IN (${STRENGTH_WORKOUT_TYPES.map(() => "?").join(", ")})
       AND (
         p.program_id IS NULL OR (
           p.deleted_at IS NULL
           AND p.status != 'NOT_STARTED'
         )
       )
       AND date(${workoutIsoDateSql}) >= date(?)
       AND NOT EXISTS (
         SELECT 1
         FROM Exercise_Instance ei
         JOIN "Set" s ON s.exercise_instance_id = ei.exercise_instance_id
         WHERE ei.workout_type_instance_id = w.workout_id
           AND s.done = 1
           AND COALESCE(s.deleted_at, '') = ''
       )
      ORDER BY date_iso ASC, COALESCE(p.program_name, '') COLLATE NOCASE ASC, w.workout_id ASC
      LIMIT ?;`,
    [...STRENGTH_WORKOUT_TYPES, fromIsoDate, limit]
  );
}

/**
 * The distinct exercises used in the last few workouts.
 *
 * What the quick-access list in the picker is built from. An exercise that
 * appears in all four workouts is one entry, not four - the question being
 * answered is "what have I been training", not "how often".
 *
 * It lives here rather than in the weightlifting repository because the
 * selecting is done on workouts and their dates, which are stored two ways in
 * this schema and normalised by the helper above.
 */
export async function getRecentlyUsedExerciseNames(
  db,
  { workoutLimit = 4, excludeWorkoutId = null } = {}
) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");

  const rows = await db.getAllAsync(
    `WITH recent_workouts AS (
       SELECT w.workout_id
       FROM Workout_Type_Instance w
       WHERE w.deleted_at IS NULL
         AND (? IS NULL OR w.workout_id != ?)
         AND EXISTS (
           SELECT 1
           FROM Exercise_Instance e
           WHERE e.workout_type_instance_id = w.workout_id
             AND COALESCE(e.deleted_at, '') = ''
         )
       ORDER BY date(${workoutIsoDateSql}) DESC, w.workout_id DESC
       LIMIT ?
     )
     SELECT DISTINCT e.exercise_name
     FROM Exercise_Instance e
     JOIN recent_workouts r
       ON r.workout_id = e.workout_type_instance_id
     WHERE COALESCE(e.deleted_at, '') = ''
     ORDER BY e.exercise_name COLLATE NOCASE ASC;`,
    [excludeWorkoutId, excludeWorkoutId, workoutLimit]
  );

  return rows.map((row) => row.exercise_name);
}

export async function getWorkoutsBetweenDates(db, { startIsoDate, endIsoDate }) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.sync_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.date,
        ${workoutIsoDateSql} AS date_iso,
        w.done,
        w.day_id,
        w.is_active,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        w.gym_id,
        d.Weekday AS weekday,
        d.program_id,
        p.program_name,
        ${workoutHasPersonalRecordSql("w")} AS has_personal_record
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND (
         p.program_id IS NULL OR (
           p.deleted_at IS NULL
           AND p.status != 'NOT_STARTED'
         )
       )
       AND date(${workoutIsoDateSql}) BETWEEN date(?) AND date(?)
      ORDER BY date_iso ASC, COALESCE(p.program_name, '') COLLATE NOCASE ASC, w.workout_id ASC;`,
    [startIsoDate, endIsoDate]
  );
}

/**
 * Finished workouts from the last few days that the centre match has not
 * settled: either no centre was found, or lifts may never have been uploaded.
 * The retry decides which is which from the start coordinates.
 */
export async function getRecentFinishedWorkoutsForGymRetry(
  db,
  { sinceIsoDate, limit = 20, skipWorkoutTypes = [] }
) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");

  // A workout with no centre and no coordinates can never be matched, and the
  // types that record a route rather than a place are not matched at all. Both
  // were filtered in JavaScript after the rows had already been read, which
  // meant the limit was spent on rows that were then thrown away.
  const skipTypesSql = skipWorkoutTypes.length
    ? `AND w.workout_type NOT IN (${skipWorkoutTypes.map(() => "?").join(", ")})`
    : "";

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        w.date,
        w.gym_id,
        w.start_latitude,
        w.start_longitude
     FROM Workout_Type_Instance w
     WHERE w.done = 1
       AND w.deleted_at IS NULL
       AND date(${workoutIsoDateSql}) >= date(?)
       ${skipTypesSql}
       AND (
         w.gym_id IS NOT NULL
         OR (w.start_latitude IS NOT NULL AND w.start_longitude IS NOT NULL)
       )
     ORDER BY date(${workoutIsoDateSql}) DESC, w.workout_id DESC
     LIMIT ?;`,
    [sinceIsoDate, ...skipWorkoutTypes, limit]
  );
}

export async function getRecentWorkouts(
  db,
  { maxIsoDate, limit = 2, offset = 0 }
) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");
  const normalizedLimit = Math.max(1, Math.trunc(Number(limit) || 2));
  const normalizedOffset = Math.max(0, Math.trunc(Number(offset) || 0));

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.date,
        ${workoutIsoDateSql} AS date_iso,
        w.done,
        w.day_id,
        w.is_active,
        d.Weekday AS weekday,
        d.program_id,
        p.program_name,
        ${workoutHasPersonalRecordSql("w")} AS has_personal_record
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND (p.program_id IS NULL OR p.deleted_at IS NULL)
       AND COALESCE(w.done, 0) = 1
       AND date(${workoutIsoDateSql}) <= date(?)
     ORDER BY date_iso DESC, w.workout_id DESC
     LIMIT ? OFFSET ?;`,
    [maxIsoDate, normalizedLimit, normalizedOffset]
  );
}

// Favourites are stored locally only. A separate table keeps the cloud-synced
// Workout_Type_Instance schema untouched.
async function ensureWorkoutFavoriteTable(db) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS Workout_Favorite (
      workout_id INTEGER PRIMARY KEY,
      created_at TEXT NOT NULL
    );
  `);
}

export async function setWorkoutFavorite(db, { workoutId, isFavorite }) {
  await ensureWorkoutFavoriteTable(db);

  if (isFavorite) {
    await db.runAsync(
      `INSERT OR REPLACE INTO Workout_Favorite (workout_id, created_at)
       VALUES (?, ?);`,
      [workoutId, new Date().toISOString()]
    );
    return;
  }

  await db.runAsync(`DELETE FROM Workout_Favorite WHERE workout_id = ?;`, [
    workoutId,
  ]);
}

// How many exercises a workout has, and sets in them: only the exercises
// that are still there, and their sets that are still there. The library,
// the split and Home's planned card (workoutRepository.getOpenWorkoutsForDate)
// all count with these two, so they cannot drift apart. A deleted exercise
// keeps its sets' rows, so counting sets without it would count the sets of
// an exercise that is gone.
export function workoutExerciseCountSql(workoutAlias = "w") {
  return `(SELECT COUNT(*)
           FROM Exercise_Instance ei
          WHERE ei.workout_type_instance_id = ${workoutAlias}.workout_id
            AND ei.deleted_at IS NULL)`;
}

export function workoutSetCountSql(workoutAlias = "w", { doneOnly = false } = {}) {
  return `(SELECT COUNT(*)
           FROM "Set" s
           JOIN Exercise_Instance ei ON ei.exercise_instance_id = s.exercise_instance_id
          WHERE ei.workout_type_instance_id = ${workoutAlias}.workout_id
            AND ei.deleted_at IS NULL
            AND s.deleted_at IS NULL${doneOnly ? `
            AND COALESCE(s.done, 0) = 1` : ""})`;
}

// The workouts the library lists, as `w` with its day, program and type: a
// workout whose day and program are still there. The split's name lookup
// reads the same rows in the same order, so Home and the Train tab resolve a
// split from the same workouts.
const LIBRARY_ROWS_SQL = `
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type`;
const LIBRARY_ROWS_WHERE_SQL = `
     WHERE w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND (p.program_id IS NULL OR p.deleted_at IS NULL)`;
const LIBRARY_ORDER_SQL = "ORDER BY date_iso DESC, w.workout_id DESC";

export async function getWorkoutLibrary(db, { limit = 500, offset = 0 } = {}) {
  await ensureWorkoutFavoriteTable(db);
  const workoutIsoDateSql = localDateToIsoSql("w.date");
  const normalizedLimit = Math.max(1, Math.trunc(Number(limit) || 500));
  const normalizedOffset = Math.max(0, Math.trunc(Number(offset) || 0));

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.date,
        ${workoutIsoDateSql} AS date_iso,
        w.done,
        w.day_id,
        d.Weekday AS weekday,
        d.program_id,
        p.program_name,
        ${workoutHasPersonalRecordSql("w")} AS has_personal_record,
        ${workoutExerciseCountSql("w")} AS exercise_count,
        ${workoutSetCountSql("w")} AS set_count,
        ${workoutSetCountSql("w", { doneOnly: true })} AS completed_set_count,
        CASE WHEN f.workout_id IS NULL THEN 0 ELSE 1 END AS is_favorite
     ${LIBRARY_ROWS_SQL}
     LEFT JOIN Workout_Favorite f ON f.workout_id = w.workout_id
     ${LIBRARY_ROWS_WHERE_SQL}
     ${LIBRARY_ORDER_SQL}
     LIMIT ? OFFSET ?;`,
    [normalizedLimit, normalizedOffset]
  );
}

/**
 * The newest workout of each name among the library's newest `limit`
 * workouts, a done one and a not done one apart: what a chosen split
 * resolves its sessions by name from (Utils/splitCard.js), without the rest
 * of the library. Home loads it on every focus.
 *
 * "Name" here is the label as the library shows it, with the workout's type.
 * The split compares names normalised in JS - "Push 2" is Push - which SQL
 * cannot do, but a normalised name is a function of those two, so the newest
 * workout of every normalised name is always one of these rows. The window
 * is the library's own, so a name last used further back resolves to
 * nothing here, as it does on the Train tab.
 */
export async function getNewestWorkoutOfEachName(db, { limit = 500 } = {}) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");
  const normalizedLimit = Math.max(1, Math.trunc(Number(limit) || 500));

  return db.getAllAsync(
    `WITH library AS (
       SELECT
          w.workout_id,
          w.workout_type,
          ${workoutDisplayLabelSql("w", "wt")} AS label,
          ${workoutIsoDateSql} AS date_iso,
          w.done
       ${LIBRARY_ROWS_SQL}
       ${LIBRARY_ROWS_WHERE_SQL}
       ${LIBRARY_ORDER_SQL}
       LIMIT ?
     ),
     ranked AS (
       SELECT
          library.*,
          ROW_NUMBER() OVER (
            PARTITION BY label, workout_type, done
            ORDER BY substr(date_iso, 1, 10) DESC, workout_id DESC
          ) AS name_rank
       FROM library
       -- The split skips a row it cannot date (splitCard's localDayStart);
       -- such a row must not stand in front of an older one it can.
       WHERE date_iso GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]*'
     )
     SELECT
        ranked.workout_id,
        ranked.workout_type,
        ranked.label,
        ranked.date_iso,
        ranked.done,
        ${workoutExerciseCountSql("ranked")} AS exercise_count,
        ${workoutSetCountSql("ranked")} AS set_count
     FROM ranked
     WHERE ranked.name_rank = 1
     ORDER BY ranked.date_iso DESC, ranked.workout_id DESC;`,
    [normalizedLimit]
  );
}

/**
 * The workouts with these sync_ids that are still there - the split's pinned
 * workouts and the copies made from them - with what the split card shows.
 * The same deleted rules as the library: a workout, its day or its program
 * deleted is not returned.
 */
export async function getWorkoutsBySyncIds(db, syncIds = []) {
  const ids = [...new Set((syncIds ?? []).filter((id) => typeof id === "string" && id))];

  if (ids.length === 0) {
    return [];
  }

  const workoutIsoDateSql = localDateToIsoSql("w.date");

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.sync_id,
        w.workout_type,
        w.date,
        ${workoutIsoDateSql} AS date_iso,
        w.done,
        ${workoutExerciseCountSql("w")} AS exercise_count,
        ${workoutSetCountSql("w")} AS set_count
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     WHERE w.sync_id IN (${ids.map(() => "?").join(", ")})
       AND w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND (p.program_id IS NULL OR p.deleted_at IS NULL);`,
    ids
  );
}

export async function getWorkoutLibraryCounts(db) {
  const row = await db.getFirstAsync(
    `SELECT
        COUNT(*) AS total_count,
        SUM(CASE WHEN COALESCE(w.done, 0) = 1 THEN 1 ELSE 0 END) AS completed_count
     FROM Workout_Type_Instance w
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN Program p ON p.program_id = d.program_id
     WHERE w.deleted_at IS NULL
       AND d.deleted_at IS NULL
       AND (p.program_id IS NULL OR p.deleted_at IS NULL);`
  );

  return {
    totalCount: Number(row?.total_count) || 0,
    completedCount: Number(row?.completed_count) || 0,
  };
}

export async function getCompletedWorkoutExerciseHistory(
  db,
  { maxIsoDate, limit = 120 }
) {
  const workoutIsoDateSql = localDateToIsoSql("w.date");
  const normalizedLimit = Math.max(1, Math.trunc(Number(limit) || 120));

  return db.getAllAsync(
    `WITH recent_workouts AS (
       SELECT
          w.workout_id,
          w.workout_type,
          ${workoutDisplayLabelSql("w", "wt")} AS label,
          w.date,
          ${workoutIsoDateSql} AS date_iso,
          w.done,
          w.day_id,
          w.is_active,
          d.Weekday AS weekday,
          d.program_id,
          p.program_name,
          ${workoutHasPersonalRecordSql("w")} AS has_personal_record
       FROM Workout_Type_Instance w
       JOIN Day d ON d.day_id = w.day_id
       LEFT JOIN Program p ON p.program_id = d.program_id
       LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
       WHERE w.deleted_at IS NULL
         AND d.deleted_at IS NULL
         AND (p.program_id IS NULL OR p.deleted_at IS NULL)
         AND COALESCE(w.done, 0) = 1
         AND date(${workoutIsoDateSql}) <= date(?)
       ORDER BY date_iso DESC, w.workout_id DESC
       LIMIT ?
     )
     SELECT
        rw.*,
        e.exercise_name,
        e.exercise_order
     FROM recent_workouts rw
     JOIN Exercise_Instance e
       ON e.workout_type_instance_id = rw.workout_id
     WHERE COALESCE(e.deleted_at, '') = ''
       AND TRIM(COALESCE(e.exercise_name, '')) <> ''
     ORDER BY
       rw.date_iso DESC,
       rw.workout_id DESC,
       e.exercise_order ASC,
       e.exercise_instance_id ASC;`,
    [maxIsoDate, normalizedLimit]
  );
}

export async function getProgramDaysBetweenDates(db, { startIsoDate, endIsoDate }) {
  const dayIsoDateSql = localDateToIsoSql("d.date");

  return db.getAllAsync(
    `SELECT
        d.day_id,
        d.date,
        ${dayIsoDateSql} AS date_iso,
        d.is_sick,
        d.Weekday AS weekday,
        d.program_id,
        p.program_name,
        p.start_date,
        p.status,
        mc.microcycle_number,
        m.mesocycle_number
     FROM Day d
     JOIN Program p ON p.program_id = d.program_id
     JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
     JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
     WHERE d.deleted_at IS NULL
       AND p.deleted_at IS NULL
       AND p.status != 'NOT_STARTED'
       AND mc.deleted_at IS NULL
       AND m.deleted_at IS NULL
       AND date(${dayIsoDateSql}) BETWEEN date(?) AND date(?)
     ORDER BY date_iso ASC, p.program_name COLLATE NOCASE ASC, d.day_id ASC;`,
    [startIsoDate, endIsoDate]
  );
}

export async function getActiveProgramDaysByIsoDate(db, { isoDate }) {
  const dayIsoDateSql = localDateToIsoSql("d.date");

  return db.getAllAsync(
    `SELECT
        d.day_id,
        d.date,
        ${dayIsoDateSql} AS date_iso,
        d.Weekday AS weekday,
        d.program_id,
        p.program_name,
        p.start_date,
        p.status,
        mc.microcycle_number,
        m.mesocycle_number
     FROM Day d
     JOIN Program p ON p.program_id = d.program_id
     JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
     JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
     WHERE d.deleted_at IS NULL
       AND p.deleted_at IS NULL
       AND p.status != 'NOT_STARTED'
       AND mc.deleted_at IS NULL
       AND m.deleted_at IS NULL
       AND date(${dayIsoDateSql}) = date(?)
     ORDER BY p.program_name COLLATE NOCASE ASC, d.day_id ASC;`,
    [isoDate]
  );
}

export async function getSetDoneStatesByDayId(db, dayId) {
  return db.getAllAsync(
    `SELECT s.done
     FROM "Set" s
     JOIN Exercise_Instance e ON e.exercise_instance_id = s.exercise_instance_id
     JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
     WHERE w.day_id = ?;`,
    [dayId]
  );
}

// `weight` is in the exercise's current mode (4d): a set written per side and
// one written for both sides are converted to one form before the best is
// picked. `weight_mode` is that form.
export async function getCompletedStrengthSetsByProgram(db, programId) {
  const loggedMode = "COALESCE(e.weight_mode, 'total')";
  const currentMode = currentWeightModeSql("current_mode");

  return db.getAllAsync(
    `WITH current_modes AS (${CURRENT_WEIGHT_MODES_SQL})
     SELECT
        e.exercise_name,
        ${convertWeightSql("s.weight", loggedMode, currentMode)} AS weight,
        ${currentMode} AS weight_mode,
        s.reps,
        d.date AS performed_date
     FROM "Set" s
     JOIN Exercise_Instance e ON e.exercise_instance_id = s.exercise_instance_id
     JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
     JOIN Day d ON d.day_id = w.day_id
     LEFT JOIN current_modes current_mode
       ON current_mode.name_key = lower(e.exercise_name)
     WHERE d.program_id = ?
       AND s.done = 1
       AND s.weight IS NOT NULL
       AND s.reps IS NOT NULL
     ORDER BY e.exercise_name COLLATE NOCASE ASC;`,
    [programId]
  );
}

export async function deleteSetsByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM "Set"
     WHERE exercise_instance_id IN (
       SELECT e.exercise_instance_id
       FROM Exercise_Instance e
       JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
       JOIN Day d ON d.day_id = w.day_id
       JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
       JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
       WHERE m.program_id = ?
     );`,
    [programId]
  );
}

export async function deleteExercisesByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Exercise_Instance
     WHERE workout_type_instance_id IN (
       SELECT w.workout_id
       FROM Workout_Type_Instance w
       JOIN Day d ON d.day_id = w.day_id
       JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
       JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
       WHERE m.program_id = ?
     );`,
    [programId]
  );
}

export async function deleteRunsByProgram(db, programId) {
  // A walk's route is a place somebody went, and goes with the walk.
  for (const table of ["LocationLog", "Run"]) {
    await db.runAsync(
      `DELETE FROM ${table}
       WHERE workout_id IN (
         SELECT w.workout_id
         FROM Workout_Type_Instance w
         JOIN Day d ON d.day_id = w.day_id
         JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
         JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
         WHERE m.program_id = ?
       );`,
      [programId]
    );
  }
}

export async function deleteWorkoutsByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Workout_Type_Instance
     WHERE day_id IN (
       SELECT d.day_id
       FROM Day d
       JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
       JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
       WHERE m.program_id = ?
     );`,
    [programId]
  );
}

export async function deleteDaysByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Day
     WHERE microcycle_id IN (
       SELECT mc.microcycle_id
       FROM Microcycle mc
       JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
       WHERE m.program_id = ?
     );`,
    [programId]
  );
}

export async function deleteMicrocyclesByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Microcycle
     WHERE mesocycle_id IN (
       SELECT mesocycle_id
       FROM Mesocycle
       WHERE program_id = ?
     );`,
    [programId]
  );
}

export async function deleteEstimatedSetsByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Estimated_Set
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function deleteProgramBestExercisesByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Program_Best_Exercise
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function deleteMesocyclesByProgram(db, programId) {
  await db.runAsync(
    `DELETE FROM Mesocycle
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function deleteProgramById(db, programId) {
  await db.runAsync(
    `DELETE FROM Program
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function countMesocyclesByProgram(db, programId) {
  return db.getFirstAsync(
    `SELECT COUNT(*) AS count
     FROM Mesocycle
     WHERE program_id = ?;`,
    [programId]
  );
}

export async function countMicrocyclesByProgram(db, programId) {
  return db.getFirstAsync(
    `SELECT COUNT(*) AS count
     FROM Microcycle mc
     JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
     WHERE m.program_id = ?;`,
    [programId]
  );
}

export async function insertMesocycle(
  db,
  { programId, mesocycleNumber, weeks, focus }
) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Mesocycle (
      program_id,
      mesocycle_number,
      weeks,
      focus,
      sync_id,
      sync_version
    )
     VALUES (?, ?, ?, ?, ${SQLITE_UUID_SQL}, ?);`,
    [programId, mesocycleNumber, weeks, focus, syncVersion]
  );
}

export async function insertMicrocycle(
  db,
  { mesocycleId, microcycleNumber }
) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Microcycle (
      mesocycle_id,
      microcycle_number,
      needs_sync,
      sync_id,
      sync_version
    )
     VALUES (?, ?, 1, ${SQLITE_UUID_SQL}, ?);`,
    [mesocycleId, microcycleNumber, syncVersion]
  );
}

export async function insertDay(
  db,
  { microcycleId, programId, weekday, date }
) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Day (
      microcycle_id,
      program_id,
      Weekday,
      date,
      sync_id,
      sync_version
    )
     VALUES (?, ?, ?, ?, ${SQLITE_UUID_SQL}, ?);`,
    [microcycleId, programId, weekday, date, syncVersion]
  );
}

export async function getMesocyclesByProgram(db, programId) {
  return db.getAllAsync(
    `SELECT mesocycle_id, mesocycle_number, weeks, focus, done
     FROM Mesocycle
     WHERE program_id = ?
     ORDER BY mesocycle_number ASC;`,
    [programId]
  );
}

export async function getMesocycleWorkoutCountsByProgram(db, programId) {
  return db.getAllAsync(
    `SELECT
        m.mesocycle_id,
        COUNT(w.workout_id) AS workout_count,
        COALESCE(SUM(${completedWorkoutForProgressSql("d", "w")}), 0) AS completed_workout_count
     FROM Mesocycle m
     LEFT JOIN Microcycle mc ON mc.mesocycle_id = m.mesocycle_id
     LEFT JOIN Day d ON d.microcycle_id = mc.microcycle_id
     LEFT JOIN Workout_Type_Instance w ON w.day_id = d.day_id
     WHERE m.program_id = ?
     GROUP BY m.mesocycle_id
     ORDER BY m.mesocycle_number ASC;`,
    [programId]
  );
}

export async function getProgramOverviewStats(db, programId) {
  return db.getFirstAsync(
    `SELECT
        COUNT(w.workout_id) AS total_workouts,
        COALESCE(SUM(${completedWorkoutForProgressSql("d", "w")}), 0) AS completed_workouts,
        COALESCE(AVG(CASE
          WHEN w.done = 1 AND COALESCE(w.elapsed_time, 0) > 0
          THEN w.elapsed_time
          ELSE NULL
        END), 0) AS avg_session_seconds,
        COALESCE((
          -- What was lifted: a weight written per side counts twice (4d).
          SELECT SUM(COALESCE(${totalLoadSql("s.weight", "e.weight_mode")}, 0) * COALESCE(s.reps, 0))
          FROM "Set" s
          JOIN Exercise_Instance e
            ON e.exercise_instance_id = s.exercise_instance_id
          JOIN Workout_Type_Instance sw
            ON sw.workout_id = e.workout_type_instance_id
          JOIN Day sd
            ON sd.day_id = sw.day_id
          WHERE sd.program_id = ?
            AND s.done = 1
            AND s.weight IS NOT NULL
            AND s.reps IS NOT NULL
        ), 0) AS total_volume,
        COALESCE((
          SELECT COUNT(*)
          FROM "Set" s
          JOIN Exercise_Instance e
            ON e.exercise_instance_id = s.exercise_instance_id
          JOIN Workout_Type_Instance sw
            ON sw.workout_id = e.workout_type_instance_id
          JOIN Day sd
            ON sd.day_id = sw.day_id
          WHERE sd.program_id = ?
            AND s.done = 1
            AND s.weight IS NOT NULL
            AND s.reps IS NOT NULL
        ), 0) AS logged_set_count,
        COALESCE(SUM(CASE
          WHEN w.done = 1 AND COALESCE(w.elapsed_time, 0) > 0
          THEN 1
          ELSE 0
        END), 0) AS timed_workout_count
     FROM Day d
     LEFT JOIN Workout_Type_Instance w
       ON w.day_id = d.day_id
     WHERE d.program_id = ?;`,
    [programId, programId, programId]
  );
}

export async function getProgramWeekCompletionStats(db, programId) {
  return db.getAllAsync(
    `SELECT
        mc.microcycle_id,
        m.mesocycle_number,
        mc.microcycle_number,
        MIN(d.date) AS period_start,
        MAX(d.date) AS period_end,
        COUNT(w.workout_id) AS total_workouts,
        COALESCE(SUM(${completedWorkoutForProgressSql("d", "w")}), 0) AS completed_workouts
     FROM Microcycle mc
     JOIN Mesocycle m
       ON m.mesocycle_id = mc.mesocycle_id
     LEFT JOIN Day d
       ON d.microcycle_id = mc.microcycle_id
     LEFT JOIN Workout_Type_Instance w
       ON w.day_id = d.day_id
     WHERE m.program_id = ?
     GROUP BY mc.microcycle_id
     ORDER BY m.mesocycle_number ASC, mc.microcycle_number ASC;`,
    [programId]
  );
}

export async function updateMesocycleFocus(db, { mesocycleId, focus }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Mesocycle
     SET focus = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE mesocycle_id = ?;`,
    [focus, syncVersion, mesocycleId]
  );
}

export async function getMicrocyclesByMesocycle(db, mesocycleId) {
  return db.getAllAsync(
    `SELECT
        mc.microcycle_id,
        mc.microcycle_number,
        m.program_id,
        mc.focus,
        mc.done
     FROM Microcycle mc
     JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
     WHERE mc.mesocycle_id = ?;`,
    [mesocycleId]
  );
}

export async function getMicrocyclesByMesocycleForInsert(db, mesocycleId) {
  return db.getAllAsync(
    `SELECT microcycle_id, microcycle_number
     FROM Microcycle
     WHERE mesocycle_id = ?
     ORDER BY microcycle_number ASC, microcycle_id ASC;`,
    [mesocycleId]
  );
}

export async function getLastSundayByMicrocycle(db, microcycleId) {
  return db.getFirstAsync(
    `SELECT date
     FROM Day
     WHERE microcycle_id = ?
       AND Weekday = 'Sunday';`,
    [microcycleId]
  );
}

export async function incrementMesocycleWeeks(db, mesocycleId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Mesocycle
     SET weeks = weeks + 1,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE mesocycle_id = ?;`,
    [syncVersion, mesocycleId]
  );
}

export async function syncMesocycleWeeksFromMicrocycles(db, mesocycleId) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Mesocycle
     SET weeks = (
           SELECT COUNT(*)
           FROM Microcycle
           WHERE mesocycle_id = ?
         ),
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE mesocycle_id = ?;`,
    [mesocycleId, syncVersion, mesocycleId]
  );
}

export async function deleteSetsByMesocycle(db, mesocycleId) {
  await db.runAsync(
    `DELETE FROM "Set"
     WHERE exercise_instance_id IN (
       SELECT e.exercise_instance_id
       FROM Exercise_Instance e
       JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
       JOIN Day d ON d.day_id = w.day_id
       JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
       WHERE mc.mesocycle_id = ?
     );`,
    [mesocycleId]
  );
}

export async function deleteExercisesByMesocycle(db, mesocycleId) {
  await db.runAsync(
    `DELETE FROM Exercise_Instance
     WHERE workout_type_instance_id IN (
       SELECT w.workout_id
       FROM Workout_Type_Instance w
       JOIN Day d ON d.day_id = w.day_id
       JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
       WHERE mc.mesocycle_id = ?
     );`,
    [mesocycleId]
  );
}

export async function deleteRunsByMesocycle(db, mesocycleId) {
  for (const table of ["LocationLog", "Run"]) {
    await db.runAsync(
      `DELETE FROM ${table}
       WHERE workout_id IN (
         SELECT w.workout_id
         FROM Workout_Type_Instance w
         JOIN Day d ON d.day_id = w.day_id
         JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
         WHERE mc.mesocycle_id = ?
       );`,
      [mesocycleId]
    );
  }
}

export async function deleteWorkoutsByMesocycle(db, mesocycleId) {
  await db.runAsync(
    `DELETE FROM Workout_Type_Instance
     WHERE day_id IN (
       SELECT d.day_id
       FROM Day d
       JOIN Microcycle mc ON mc.microcycle_id = d.microcycle_id
       WHERE mc.mesocycle_id = ?
     );`,
    [mesocycleId]
  );
}

export async function deleteDaysByMesocycle(db, mesocycleId) {
  await db.runAsync(
    `DELETE FROM Day
     WHERE microcycle_id IN (
       SELECT microcycle_id
       FROM Microcycle
       WHERE mesocycle_id = ?
     );`,
    [mesocycleId]
  );
}

export async function deleteMicrocyclesByMesocycle(db, mesocycleId) {
  await db.runAsync(
    `DELETE FROM Microcycle
     WHERE mesocycle_id = ?;`,
    [mesocycleId]
  );
}

export async function deleteMesocycleById(db, mesocycleId) {
  await db.runAsync(
    `DELETE FROM Mesocycle
     WHERE mesocycle_id = ?;`,
    [mesocycleId]
  );
}

export async function getMesocycleOptions(db, programId) {
  return db.getAllAsync(
    `SELECT
        mesocycle_id,
        mesocycle_number,
        weeks,
        focus
     FROM Mesocycle
     WHERE program_id = ?
     ORDER BY mesocycle_number;`,
    [programId]
  );
}

export async function getWeeksBeforeMesocycle(
  db,
  { programId, mesocycleNumber }
) {
  return db.getFirstAsync(
    `SELECT COALESCE(SUM(weeks), 0) AS total_weeks
     FROM Mesocycle
     WHERE program_id = ?
       AND mesocycle_number < ?;`,
    [programId, mesocycleNumber]
  );
}

export async function getMicrocycleNumberAndMesocycleNumber(
  db,
  { programId, microcycleId }
) {
  return db.getFirstAsync(
    `SELECT
        mc.microcycle_number,
        m.mesocycle_number
     FROM Microcycle mc
     JOIN Mesocycle m ON mc.mesocycle_id = m.mesocycle_id
     WHERE mc.microcycle_id = ?
       AND m.program_id = ?;`,
    [microcycleId, programId]
  );
}

export async function updateMicrocycleFocus(db, { microcycleId, focus }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Microcycle
     SET focus = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE microcycle_id = ?;`,
    [focus, syncVersion, microcycleId]
  );
}

export async function getTotalWorkoutCountByMicrocycle(db, microcycleId) {
  return db.getFirstAsync(
    `SELECT COUNT(*) AS count
     FROM Workout_Type_Instance w
     JOIN Day d ON w.day_id = d.day_id
     WHERE d.microcycle_id = ?;`,
    [microcycleId]
  );
}

export async function getDoneWorkoutCountByMicrocycle(db, microcycleId) {
  return db.getFirstAsync(
    `SELECT COUNT(*) AS count
     FROM Workout_Type_Instance w
     JOIN Day d ON w.day_id = d.day_id
     WHERE d.microcycle_id = ?
       AND w.done = 1;`,
    [microcycleId]
  );
}

export async function getDayByMicrocycleAndDate(
  db,
  { microcycleId, date }
) {
  return db.getFirstAsync(
    `SELECT day_id, is_sick
     FROM Day
     WHERE microcycle_id = ?
       AND date = ?;`,
    [microcycleId, date]
  );
}

export async function getWorkoutLabelsByDay(db, dayId) {
  return db.getAllAsync(
    `SELECT ${workoutDisplayLabelSql("w", "wt")} AS label
     FROM Workout_Type_Instance w
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.day_id = ?;`,
    [dayId]
  );
}

export async function getSelectableWorkoutTypes(db) {
  return db.getAllAsync(
    `SELECT
        workout_type_id,
        name,
        COALESCE(NULLIF(display_name, ''), name) AS display_name,
        COALESCE(is_active, 0) AS is_active
     FROM Workout_Type
     WHERE COALESCE(is_active, 0) = 1
     ORDER BY workout_type_id ASC, name ASC;`
  );
}

export async function markAllWorkoutTypesInactive(db) {
  await db.runAsync(`
    UPDATE Workout_Type
    SET is_active = 0;
  `);
}

export async function upsertWorkoutType(db, { name, displayName, isActive }) {
  await db.runAsync(
    `INSERT INTO Workout_Type (name, display_name, is_active)
     VALUES (?, ?, ?)
     ON CONFLICT(name)
     DO UPDATE SET
       display_name = excluded.display_name,
       is_active = excluded.is_active;`,
    [name, displayName, isActive ? 1 : 0]
  );
}

export async function getAllMicrocyclesByProgram(db, programId) {
  return db.getAllAsync(
    `SELECT
        mc.microcycle_id,
        mc.microcycle_number,
        mc.mesocycle_id,
        (
          SELECT d.date
          FROM Day d
          WHERE d.microcycle_id = mc.microcycle_id
          ORDER BY d.day_id ASC
          LIMIT 1
        ) AS period_start,
        (
          SELECT d.date
          FROM Day d
          WHERE d.microcycle_id = mc.microcycle_id
          ORDER BY d.day_id DESC
          LIMIT 1
        ) AS period_end,
        (
          SELECT COUNT(*)
          FROM Workout_Type_Instance w
          JOIN Day d ON d.day_id = w.day_id
          WHERE d.microcycle_id = mc.microcycle_id
        ) AS workout_count
     FROM Microcycle mc
     JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
     WHERE m.program_id = ?
     ORDER BY m.mesocycle_number, mc.microcycle_number;`,
    [programId]
  );
}

export async function getDaysByMicrocycle(db, microcycleId) {
  return db.getAllAsync(
    `SELECT day_id, Weekday, date, is_sick
     FROM Day
     WHERE microcycle_id = ?;`,
    [microcycleId]
  );
}

/**
 * @param dirtyOnly Only the rows waiting to be uploaded. The upload path used
 *   to read the whole table across the bridge and drop the clean rows in JS,
 *   which on a full history is every row to find the handful that changed.
 *   Reconcile still wants them all - it matches cloud rows against local ones.
 */
export async function getDaysForCloudSync(db, { dirtyOnly = false } = {}) {
  return db.getAllAsync(
    `SELECT
        day_id,
        cloud_id,
        cloud_day_id,
        remote_local_day_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        microcycle_id,
        program_id,
        Weekday AS weekday,
        date,
        done,
        is_sick,
        needs_sync
     FROM Day
     ${dirtyOnly ? "WHERE needs_sync = 1" : ""}
     ORDER BY day_id ASC;`
  );
}

export async function createDayFromCloud(
  db,
  {
    cloudDayId,
    remoteLocalDayId,
    syncId,
    syncVersion,
    deletedAt,
    microcycleId,
    programId,
    weekday,
    date,
    done,
    isSick = false,
  }
) {
  return db.runAsync(
    `INSERT INTO Day (
      cloud_day_id,
      remote_local_day_id,
      sync_id,
      sync_version,
      deleted_at,
      microcycle_id,
      program_id,
      Weekday,
      date,
      done,
      is_sick,
      needs_sync
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0);`,
    [
      cloudDayId,
      remoteLocalDayId,
      syncId,
      syncVersion,
      deletedAt,
      microcycleId,
      programId,
      weekday,
      date,
      done ? 1 : 0,
      isSick ? 1 : 0,
    ]
  );
}

// Writes only while the row is still at `expectedSyncVersion`, and says whether
// it did. See updateWorkoutFromCloud below, which this mirrors.
export async function updateDayFromCloud(
  db,
  {
    dayId,
    expectedSyncVersion,
    cloudDayId,
    remoteLocalDayId,
    syncId,
    syncVersion,
    deletedAt,
    microcycleId,
    programId,
    weekday,
    date,
    done,
    isSick = false,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("updateDayFromCloud needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Day
     SET cloud_day_id = ?,
         remote_local_day_id = ?,
         sync_id = ?,
         sync_version = ?,
         deleted_at = ?,
         microcycle_id = ?,
         program_id = ?,
         Weekday = ?,
         date = ?,
         done = ?,
         is_sick = ?,
         needs_sync = 0
     WHERE day_id = ?
       AND sync_version IS ?;`,
    [
      cloudDayId,
      remoteLocalDayId,
      syncId,
      syncVersion,
      deletedAt,
      microcycleId,
      programId,
      weekday,
      date,
      done ? 1 : 0,
      isSick ? 1 : 0,
      dayId,
      expectedSyncVersion,
    ]
  );

  return result.changes > 0;
}

// Clears needs_sync only while the row is still at `expectedSyncVersion`. See
// markWorkoutSynced below, which this mirrors.
export async function markDaySynced(
  db,
  {
    dayId,
    expectedSyncVersion,
    cloudDayId,
    remoteLocalDayId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("markDaySynced needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Day
     SET cloud_day_id = ?,
         remote_local_day_id = COALESCE(?, remote_local_day_id, day_id),
         sync_id = COALESCE(?, sync_id),
         sync_version = COALESCE(?, sync_version),
         deleted_at = ?,
         needs_sync = 0
     WHERE day_id = ?
       AND sync_version IS ?;`,
    sqliteParams([
      cloudDayId,
      remoteLocalDayId,
      syncId,
      syncVersion,
      deletedAt,
      dayId,
      expectedSyncVersion,
    ])
  );

  if (result.changes > 0) {
    return;
  }

  await updateDayCloudIdentity(db, {
    dayId,
    cloudDayId,
    remoteLocalDayId,
    syncId,
  });
}

// A row waiting to upload keeps its own version. See updateProgramCloudIdentity.
export async function updateDayCloudIdentity(
  db,
  {
    dayId,
    cloudDayId,
    remoteLocalDayId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  await db.runAsync(
    `UPDATE Day
     SET cloud_day_id = ?,
         remote_local_day_id = COALESCE(?, remote_local_day_id, day_id),
         sync_id = COALESCE(?, sync_id),
         sync_version = CASE WHEN needs_sync = 1 THEN sync_version ELSE COALESCE(?, sync_version) END,
         deleted_at = CASE WHEN needs_sync = 1 THEN deleted_at ELSE COALESCE(?, deleted_at) END
     WHERE day_id = ?;`,
    sqliteParams([cloudDayId, remoteLocalDayId, syncId, syncVersion, deletedAt, dayId])
  );
}

export async function markDayForCloudResync(db, { dayId }) {
  await db.runAsync(
    `UPDATE Day
     SET cloud_id = NULL,
         cloud_day_id = NULL,
         needs_sync = 1
     WHERE day_id = ?;`,
    [dayId]
  );
}

export async function updateDaySick(db, { dayId, isSick }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Day
     SET is_sick = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE day_id = ?;`,
    [isSick ? 1 : 0, syncVersion, dayId]
  );
}

export async function updateDaysSickBetweenDates(
  db,
  { startDate, endDate = startDate, isSick }
) {
  const syncVersion = createNextSyncVersion();
  const startIsoDate = localDateToIsoValue(startDate);
  const endIsoDate = endDate ? localDateToIsoValue(endDate) : null;

  await db.runAsync(
    `UPDATE Day
     SET is_sick = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE COALESCE(deleted_at, '') = ''
       AND date(${localDateToIsoSql('"date"')}) >= date(?)
       AND (? IS NULL OR date(${localDateToIsoSql('"date"')}) <= date(?));`,
    [isSick ? 1 : 0, syncVersion, startIsoDate, endIsoDate, endIsoDate]
  );
}

export async function getSicknessPeriodEndingOnDate(db, { date }) {
  return db.getFirstAsync(
    `SELECT
        sickness_id,
        start_date,
        end_date,
        sickness_type,
        note
     FROM Sickness
     WHERE COALESCE(deleted_at, '') = ''
       AND (
         end_date = ?
         OR (end_date IS NULL AND start_date = ?)
       )
     ORDER BY sickness_id DESC
     LIMIT 1;`,
    [date, date]
  );
}

export async function getSicknessPeriodStartingOnDate(db, { date }) {
  return db.getFirstAsync(
    `SELECT
        sickness_id,
        start_date,
        end_date,
        sickness_type,
        note
     FROM Sickness
     WHERE COALESCE(deleted_at, '') = ''
       AND start_date = ?
     ORDER BY sickness_id DESC
     LIMIT 1;`,
    [date]
  );
}

export async function createSicknessPeriod(
  db,
  { startDate, endDate = null, sicknessType = null, note = null }
) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Sickness (
       start_date,
       end_date,
       sickness_type,
       note,
       needs_sync,
       sync_id,
       sync_version,
       deleted_at
     ) VALUES (?, ?, ?, ?, 1, ${SQLITE_UUID_SQL}, ?, NULL);`,
    sqliteParams([startDate, endDate, sicknessType, note, syncVersion])
  );
}

export async function updateSicknessPeriod(
  db,
  { sicknessId, startDate, endDate = null, sicknessType = null, note = null }
) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Sickness
     SET start_date = ?,
         end_date = ?,
         sickness_type = ?,
         note = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE sickness_id = ?;`,
    sqliteParams([
      startDate,
      endDate,
      sicknessType,
      note,
      syncVersion,
      sicknessId,
    ])
  );
}

export async function extendSicknessPeriod(db, { sicknessId, endDate }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Sickness
     SET end_date = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE sickness_id = ?;`,
    [endDate, syncVersion, sicknessId]
  );
}

export async function trimSicknessPeriodEndDate(db, { sicknessId, endDate }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Sickness
     SET end_date = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE sickness_id = ?;`,
    [endDate, syncVersion, sicknessId]
  );
}

export async function updateSicknessPeriodStartDate(db, { sicknessId, startDate }) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Sickness
     SET start_date = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         deleted_at = NULL,
         needs_sync = 1
     WHERE sickness_id = ?;`,
    [startDate, syncVersion, sicknessId]
  );
}

export async function markSicknessPeriodDeleted(
  db,
  { sicknessId, deletedAt }
) {
  const syncVersion = createNextSyncVersion();
  await db.runAsync(
    `UPDATE Sickness
     SET deleted_at = ?,
         sync_id = COALESCE(sync_id, ${SQLITE_UUID_SQL}),
         sync_version = ?,
         needs_sync = 1
     WHERE sickness_id = ?;`,
    [deletedAt, syncVersion, sicknessId]
  );
}

export async function getSicknessPeriodCoveringDate(db, { date }) {
  const isoDate = localDateToIsoValue(date);

  return db.getFirstAsync(
    `SELECT
        sickness_id,
        start_date,
        end_date,
        sickness_type,
        note
     FROM Sickness
     WHERE COALESCE(deleted_at, '') = ''
       AND ${localDateToIsoSql("start_date")} <= ?
       AND (
         end_date IS NULL
         OR ${localDateToIsoSql("end_date")} >= ?
       )
     ORDER BY ${localDateToIsoSql("start_date")} DESC,
              sickness_id DESC
     LIMIT 1;`,
    [isoDate, isoDate]
  );
}

export async function getSicknessPeriodsCoveringDate(db, { date }) {
  const isoDate = localDateToIsoValue(date);

  return db.getAllAsync(
    `SELECT
        sickness_id,
        start_date,
        end_date,
        sickness_type,
        note
     FROM Sickness
     WHERE COALESCE(deleted_at, '') = ''
       AND ${localDateToIsoSql("start_date")} <= ?
       AND (
         end_date IS NULL
         OR ${localDateToIsoSql("end_date")} >= ?
       )
     ORDER BY ${localDateToIsoSql("start_date")} ASC,
              sickness_id ASC;`,
    [isoDate, isoDate]
  );
}

export async function getSicknessPeriods(db) {
  return db.getAllAsync(
    `SELECT
        sickness_id,
        start_date,
        end_date,
        sickness_type,
        note
     FROM Sickness
     WHERE COALESCE(deleted_at, '') = ''
     ORDER BY ${localDateToIsoSql("start_date")} DESC,
              sickness_id DESC;`
  );
}

export async function getDaySyncMetadata(db, dayId) {
  return db.getFirstAsync(
    `SELECT
        day_id,
        cloud_id,
        cloud_day_id,
        remote_local_day_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        needs_sync
     FROM Day
     WHERE day_id = ?;`,
    [dayId]
  );
}

export async function getWorkoutsByDay(db, dayId) {
  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.cloud_workout_type_instance_id,
        w.remote_local_workout_type_instance_id,
        w.sync_id,
        w.sync_version,
        w.deleted_at,
        w.day_id,
        w.workout_type,
        w.date,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.done,
        w.is_active,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        w.needs_sync
     FROM Workout_Type_Instance w
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.day_id = ?;`,
    [dayId]
  );
}

/**
 * @param dirtyOnly Only the rows waiting to be uploaded. The upload path used
 *   to read the whole table across the bridge and drop the clean rows in JS,
 *   which on a full history is every row to find the handful that changed.
 *   Reconcile still wants them all - it matches cloud rows against local ones.
 */
export async function getWorkoutsForCloudSync(db, { dirtyOnly = false } = {}) {
  return db.getAllAsync(
    `SELECT
        workout_id,
        cloud_id,
        cloud_workout_type_instance_id,
        remote_local_workout_type_instance_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        day_id,
        workout_type,
        date,
        label,
        done,
        is_active,
        original_start_time,
        timer_start,
        elapsed_time,
        gym_id,
        start_latitude,
        start_longitude,
        started_from,
        needs_sync
     FROM Workout_Type_Instance
     ${dirtyOnly ? "WHERE needs_sync = 1" : ""}
     ORDER BY workout_id ASC;`
  );
}

export async function createWorkoutFromCloud(
  db,
  {
    cloudWorkoutTypeInstanceId,
    remoteLocalWorkoutTypeInstanceId,
    syncId,
    syncVersion,
    deletedAt,
    dayId,
    workoutType,
    date,
    label,
    done,
    isActive,
    originalStartTime,
    timerStart,
    elapsedTime,
    gymId = null,
    startLatitude = null,
    startLongitude = null,
    startedFrom = null,
  }
) {
  return db.runAsync(
    `INSERT INTO Workout_Type_Instance (
      cloud_workout_type_instance_id,
      remote_local_workout_type_instance_id,
      sync_id,
      sync_version,
      deleted_at,
      day_id,
      workout_type,
      date,
      label,
      done,
      needs_sync,
      is_active,
      original_start_time,
      timer_start,
      elapsed_time,
      gym_id,
      start_latitude,
      start_longitude,
      started_from
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?);`,
    sqliteParams([
      cloudWorkoutTypeInstanceId,
      remoteLocalWorkoutTypeInstanceId,
      syncId,
      syncVersion,
      deletedAt,
      dayId,
      workoutType,
      date,
      label,
      done ? 1 : 0,
      isActive ? 1 : 0,
      originalStartTime,
      timerStart,
      elapsedTime,
      gymId,
      startLatitude,
      startLongitude,
      startedFrom,
    ])
  );
}

// Writes the cloud's row over this one only while it is still at
// `expectedSyncVersion`, the sync_version the reconcile read it at. Reconciles
// read before their transaction, and every await in the loop lets the user
// write, so a row can have moved on since. Such a write keeps its flag and its
// own version, and the next pass sends it. Returns whether the row was written.
export async function updateWorkoutFromCloud(
  db,
  {
    workoutId,
    expectedSyncVersion,
    cloudWorkoutTypeInstanceId,
    remoteLocalWorkoutTypeInstanceId,
    syncId,
    syncVersion,
    deletedAt,
    dayId,
    workoutType,
    date,
    label,
    done,
    isActive,
    originalStartTime,
    timerStart,
    elapsedTime,
    gymId = null,
    startLatitude = null,
    startLongitude = null,
    startedFrom = null,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("updateWorkoutFromCloud needs the expectedSyncVersion it read.");
  }

  // started_from is kept when the cloud's is null: the cloud not knowing where
  // a workout was started from is no reason for this phone to forget it.
  const result = await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET cloud_workout_type_instance_id = ?,
         remote_local_workout_type_instance_id = ?,
         sync_id = ?,
         sync_version = ?,
         deleted_at = ?,
         day_id = ?,
         workout_type = ?,
         date = ?,
         label = ?,
         done = ?,
         is_active = ?,
         original_start_time = ?,
         timer_start = ?,
         elapsed_time = ?,
         gym_id = ?,
         start_latitude = ?,
         start_longitude = ?,
         started_from = COALESCE(?, started_from),
         needs_sync = 0
     WHERE workout_id = ?
       AND sync_version IS ?;`,
    sqliteParams([
      cloudWorkoutTypeInstanceId,
      remoteLocalWorkoutTypeInstanceId,
      syncId,
      syncVersion,
      deletedAt,
      dayId,
      workoutType,
      date,
      label,
      done ? 1 : 0,
      isActive ? 1 : 0,
      originalStartTime,
      timerStart,
      elapsedTime,
      gymId,
      startLatitude,
      startLongitude,
      startedFrom,
      workoutId,
      expectedSyncVersion,
    ])
  );

  return result.changes > 0;
}

// Clears needs_sync only while the row is still at `expectedSyncVersion`, the
// sync_version the caller read it at. A write that landed while the upload was
// out keeps its flag and its own version, so the next pass sends it; the cloud
// identity is recorded either way.
export async function markWorkoutSynced(
  db,
  {
    workoutId,
    expectedSyncVersion,
    cloudWorkoutTypeInstanceId,
    remoteLocalWorkoutTypeInstanceId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  if (expectedSyncVersion === undefined) {
    throw new Error("markWorkoutSynced needs the expectedSyncVersion it read.");
  }

  const result = await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET cloud_workout_type_instance_id = ?,
         remote_local_workout_type_instance_id = COALESCE(
           ?,
           remote_local_workout_type_instance_id,
           workout_id
         ),
         sync_id = COALESCE(?, sync_id),
         sync_version = COALESCE(?, sync_version),
         deleted_at = ?,
         needs_sync = 0
     WHERE workout_id = ?
       AND sync_version IS ?;`,
    sqliteParams([
      cloudWorkoutTypeInstanceId,
      remoteLocalWorkoutTypeInstanceId,
      syncId,
      syncVersion,
      deletedAt,
      workoutId,
      expectedSyncVersion,
    ])
  );

  if (result.changes > 0) {
    return;
  }

  await updateWorkoutCloudIdentity(db, {
    workoutId,
    cloudWorkoutTypeInstanceId,
    remoteLocalWorkoutTypeInstanceId,
    syncId,
  });
}

// A row waiting to upload keeps its own version. See updateProgramCloudIdentity.
export async function updateWorkoutCloudIdentity(
  db,
  {
    workoutId,
    cloudWorkoutTypeInstanceId,
    remoteLocalWorkoutTypeInstanceId = null,
    syncId = null,
    syncVersion = null,
    deletedAt = null,
  }
) {
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET cloud_workout_type_instance_id = ?,
         remote_local_workout_type_instance_id = COALESCE(
           ?,
           remote_local_workout_type_instance_id,
           workout_id
         ),
         sync_id = COALESCE(?, sync_id),
         sync_version = CASE WHEN needs_sync = 1 THEN sync_version ELSE COALESCE(?, sync_version) END,
         deleted_at = CASE WHEN needs_sync = 1 THEN deleted_at ELSE COALESCE(?, deleted_at) END
     WHERE workout_id = ?;`,
    sqliteParams([
      cloudWorkoutTypeInstanceId,
      remoteLocalWorkoutTypeInstanceId,
      syncId,
      syncVersion,
      deletedAt,
      workoutId,
    ])
  );
}

export async function markWorkoutForCloudResync(db, { workoutId }) {
  await db.runAsync(
    `UPDATE Workout_Type_Instance
     SET cloud_id = NULL,
         cloud_workout_type_instance_id = NULL,
         needs_sync = 1
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function getWorkoutSyncMetadata(db, workoutId) {
  return db.getFirstAsync(
    `SELECT
        workout_id,
        cloud_id,
        cloud_workout_type_instance_id,
        remote_local_workout_type_instance_id,
        sync_id,
        sync_version,
        last_updated,
        deleted_at,
        needs_sync
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function getQueuedWorkoutTypeInstanceDeletes(db) {
  return db.getAllAsync(
    `SELECT
        workout_type_instance_sync_delete_id,
        cloud_workout_type_instance_id,
        remote_local_workout_type_instance_id,
        sync_id,
        sync_version,
        deleted_at
     FROM Workout_Type_Instance_Sync_Delete
     ORDER BY workout_type_instance_sync_delete_id ASC;`
  );
}

export async function queueWorkoutTypeInstanceDeleteSync(
  db,
  {
    cloudWorkoutTypeInstanceId = null,
    remoteLocalWorkoutTypeInstanceId = null,
    syncId = null,
    syncVersion = 0,
    deletedAt,
  }
) {
  const queued = await db.runAsync(
    `INSERT OR IGNORE INTO Workout_Type_Instance_Sync_Delete (
      cloud_workout_type_instance_id,
      remote_local_workout_type_instance_id,
      sync_id,
      sync_version,
      deleted_at
    ) VALUES (?, ?, ?, ?, ?);`,
    sqliteParams([
      cloudWorkoutTypeInstanceId,
      remoteLocalWorkoutTypeInstanceId,
      syncId,
      syncVersion,
      deletedAt,
    ])
  );

  // Another queued delete holds this cloud id or number: an older build could
  // give two rows here the same. The sync id alone still finds this one.
  if (queued?.changes === 0 && syncId) {
    await db.runAsync(
      `INSERT INTO Workout_Type_Instance_Sync_Delete (sync_id, sync_version, deleted_at)
       SELECT ?, ?, ?
       WHERE NOT EXISTS (SELECT 1 FROM Workout_Type_Instance_Sync_Delete WHERE sync_id = ?);`,
      sqliteParams([syncId, syncVersion, deletedAt, syncId])
    );
  }
}

export async function deleteQueuedWorkoutTypeInstanceDelete(db, queueId) {
  if (queueId === null || queueId === undefined) {
    return;
  }

  await db.runAsync(
    `DELETE FROM Workout_Type_Instance_Sync_Delete
     WHERE workout_type_instance_sync_delete_id = ?;`,
    sqliteParams([queueId])
  );
}

export async function deleteSetsByMicrocycle(db, microcycleId) {
  await db.runAsync(
    `DELETE FROM "Set"
     WHERE exercise_instance_id IN (
       SELECT e.exercise_instance_id
       FROM Exercise_Instance e
       JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
       JOIN Day d ON d.day_id = w.day_id
       WHERE d.microcycle_id = ?
     );`,
    [microcycleId]
  );
}

export async function deleteExercisesByMicrocycle(db, microcycleId) {
  await db.runAsync(
    `DELETE FROM Exercise_Instance
     WHERE workout_type_instance_id IN (
       SELECT w.workout_id
       FROM Workout_Type_Instance w
       JOIN Day d ON d.day_id = w.day_id
       WHERE d.microcycle_id = ?
     );`,
    [microcycleId]
  );
}

export async function deleteRunsByMicrocycle(db, microcycleId) {
  for (const table of ["LocationLog", "Run"]) {
    await db.runAsync(
      `DELETE FROM ${table}
       WHERE workout_id IN (
         SELECT w.workout_id
         FROM Workout_Type_Instance w
         JOIN Day d ON d.day_id = w.day_id
         WHERE d.microcycle_id = ?
       );`,
      [microcycleId]
    );
  }
}

export async function deleteWorkoutsByMicrocycle(db, microcycleId) {
  await db.runAsync(
    `DELETE FROM Workout_Type_Instance
     WHERE day_id IN (
       SELECT day_id
       FROM Day
       WHERE microcycle_id = ?
     );`,
    [microcycleId]
  );
}

export async function deleteDaysByMicrocycle(db, microcycleId) {
  await db.runAsync(
    `DELETE FROM Day
     WHERE microcycle_id = ?;`,
    [microcycleId]
  );
}

export async function deleteDayById(db, dayId) {
  await db.runAsync(
    `DELETE FROM Day
     WHERE day_id = ?;`,
    [dayId]
  );
}

export async function deleteMicrocycleById(db, microcycleId) {
  await db.runAsync(
    `DELETE FROM Microcycle
     WHERE microcycle_id = ?;`,
    [microcycleId]
  );
}

export async function getDayByWeekdayAndMicrocycle(
  db,
  { weekday, microcycleId }
) {
  return db.getFirstAsync(
    `SELECT day_id, date, done, is_sick
     FROM Day
     WHERE Weekday = ?
       AND microcycle_id = ?;`,
    [weekday, microcycleId]
  );
}

// The plural forms of the two above. The microcycle list needs every day of
// every microcycle it shows, and asked one weekday of one microcycle at a
// time - seven questions per week, each pulling its own workouts, each of
// those pulling its own exercises. Roughly 135 round trips to draw one
// screen. Placeholders are built from the id list, which SQLite needs anyway
// and which keeps the values bound rather than pasted into the SQL.
export async function getDaysByMicrocycleIds(db, microcycleIds) {
  if (!microcycleIds.length) {
    return [];
  }

  const placeholders = microcycleIds.map(() => "?").join(", ");

  return db.getAllAsync(
    `SELECT day_id, date, done, is_sick, Weekday AS weekday, microcycle_id
     FROM Day
     WHERE microcycle_id IN (${placeholders});`,
    microcycleIds
  );
}

export async function getWorkoutsByDayIds(db, dayIds) {
  if (!dayIds.length) {
    return [];
  }

  const placeholders = dayIds.map(() => "?").join(", ");

  return db.getAllAsync(
    `SELECT
        w.workout_id,
        w.workout_type,
        ${workoutDisplayLabelSql("w", "wt")} AS label,
        w.done,
        w.day_id,
        w.is_active,
        w.original_start_time,
        w.timer_start,
        w.elapsed_time,
        w.gym_id,
        ${workoutHasPersonalRecordSql("w")} AS has_personal_record
     FROM Workout_Type_Instance w
     LEFT JOIN Workout_Type wt ON wt.name = w.workout_type
     WHERE w.day_id IN (${placeholders})
     ORDER BY w.day_id ASC, w.workout_id ASC;`,
    dayIds
  );
}

/**
 * `startedFrom` is one of STARTED_FROM (@utils/startedFrom), from the caller
 * that knows. Stored as given: every caller passes one of the five, and the
 * upload normalises it again before the cloud's check constraint sees it.
 */
export async function createWorkout(
  db,
  { date, dayId, workoutType = null, label = workoutType, startedFrom = null }
) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Workout_Type_Instance (
      date,
      day_id,
      workout_type,
      label,
      started_from,
      needs_sync,
      sync_id,
      sync_version
    )
     VALUES (?, ?, ?, ?, ?, 1, ${SQLITE_UUID_SQL}, ?);`,
    [
      date,
      dayId,
      workoutType ?? label,
      label ?? workoutType,
      startedFrom,
      syncVersion,
    ]
  );
}

/**
 * The copy is a new workout, so it gets its own `startedFrom` - how it was
 * copied - rather than the one the original was started with.
 */
export async function copyWorkoutIntoDay(
  db,
  { date, dayId, workoutId, startedFrom = null }
) {
  const syncVersion = createNextSyncVersion();
  return db.runAsync(
    `INSERT INTO Workout_Type_Instance (
       date,
       day_id,
       workout_type,
       label,
       started_from,
       needs_sync,
       sync_id,
       sync_version
     )
     SELECT
       ?,
       ?,
       COALESCE(workout_type, label),
       NULLIF(label, workout_type),
       ?,
       1,
       ${SQLITE_UUID_SQL},
       ?
     FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [date, dayId, startedFrom, syncVersion, workoutId]
  );
}

export async function getDayByDate(db, { programId, date }) {
  return db.getFirstAsync(
    `SELECT day_id, is_sick
     FROM Day
     WHERE date = ?
       AND program_id = ?;`,
    [date, programId]
  );
}

export async function deleteWorkoutById(db, workoutId) {
  await db.runAsync(
    `DELETE FROM Workout_Type_Instance
     WHERE workout_id = ?;`,
    [workoutId]
  );
}

export async function getMicrocycleMetadata(db, microcycleId) {
  return db.getFirstAsync(
    `SELECT mesocycle_id, microcycle_number, focus, done
     FROM Microcycle
     WHERE microcycle_id = ?;`,
    [microcycleId]
  );
}

export async function getMesocycleMetadata(
  db,
  { mesocycleId, programId }
) {
  return db.getFirstAsync(
    `SELECT mesocycle_number
     FROM Mesocycle
     WHERE mesocycle_id = ?
       AND program_id = ?;`,
    [mesocycleId, programId]
  );
}

export async function getProgramMetadata(db, programId) {
  return db.getFirstAsync(
    `SELECT start_date, status
     FROM Program
     WHERE program_id = ?;`,
    [programId]
  );
}

/**
 * Every week and day of one program, in order, with how many workouts each
 * day holds and how many of them are done - what the Train tab's program card
 * reads its block, its week, its progress and its seven days from. A week
 * with no days yet still comes back, as one row with no day.
 */
export async function getProgramCardRows(db, { programId }) {
  return db.getAllAsync(
    `SELECT
        m.mesocycle_id,
        m.mesocycle_number,
        m.focus AS mesocycle_focus,
        mc.microcycle_id,
        mc.microcycle_number,
        d.day_id,
        d.date,
        CASE
          WHEN d.date LIKE '__.__.____'
          THEN substr(d.date, 7, 4) || '-' || substr(d.date, 4, 2) || '-' || substr(d.date, 1, 2)
          ELSE d.date
        END AS date_sort,
        d.Weekday AS weekday,
        COALESCE(d.is_sick, 0) AS is_sick,
        COUNT(w.workout_id) AS workout_count,
        COALESCE(SUM(CASE WHEN w.done = 1 THEN 1 ELSE 0 END), 0) AS done_count
     FROM Mesocycle m
     JOIN Microcycle mc
       ON mc.mesocycle_id = m.mesocycle_id
      AND COALESCE(mc.deleted_at, '') = ''
     LEFT JOIN Day d
       ON d.microcycle_id = mc.microcycle_id
      AND COALESCE(d.deleted_at, '') = ''
     LEFT JOIN Workout_Type_Instance w
       ON w.day_id = d.day_id
      AND COALESCE(w.deleted_at, '') = ''
     WHERE m.program_id = ?
       AND COALESCE(m.deleted_at, '') = ''
     GROUP BY m.mesocycle_id, mc.microcycle_id, d.day_id
     ORDER BY m.mesocycle_number ASC, mc.microcycle_number ASC, date_sort ASC;`,
    [programId]
  );
}
