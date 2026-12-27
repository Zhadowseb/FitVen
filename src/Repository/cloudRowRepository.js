import { SQLITE_UUID_SQL } from "@utils/syncUtils";

// Which cloud row a synced row on this phone points at, for every synced table
// at once. The rows themselves are written by the other repositories.
//
// A synced table names its cloud row twice, in cloud_id and in a column of its
// own. A trigger copies the second into the first only while the first is
// empty (createSideBySideSyncMetadataTriggers in Database/db.js), so letting go
// of a cloud row means emptying both.

// By the table's name in the cloud.
const TABLES = {
  Program: { table: "Program", id: "program_id", cloudId: "cloud_program_id", child: "Mesocycle" },
  Mesocycle: {
    table: "Mesocycle",
    id: "mesocycle_id",
    cloudId: "cloud_mesocycle_id",
    parent: "Program",
    parentId: "program_id",
    child: "Microcycle",
  },
  Microcycle: {
    table: "Microcycle",
    id: "microcycle_id",
    cloudId: "cloud_microcycle_id",
    parent: "Mesocycle",
    parentId: "mesocycle_id",
    child: "Day",
  },
  Day: {
    table: "Day",
    id: "day_id",
    cloudId: "cloud_day_id",
    parent: "Microcycle",
    parentId: "microcycle_id",
    child: "workout_type_instance",
  },
  workout_type_instance: {
    table: "Workout_Type_Instance",
    id: "workout_id",
    cloudId: "cloud_workout_type_instance_id",
    parent: "Day",
    parentId: "day_id",
    child: "exercise_instance",
  },
  exercise_instance: {
    table: "Exercise_Instance",
    id: "exercise_instance_id",
    cloudId: "cloud_exercise_instance_id",
    parent: "workout_type_instance",
    parentId: "workout_type_instance_id",
    child: "set",
  },
  set: {
    table: "Set",
    id: "sets_id",
    cloudId: "cloud_set_id",
    parent: "exercise_instance",
    parentId: "exercise_instance_id",
  },
};

/**
 * This phone's id for a row, the cloud row it points at, and the parent that
 * `cloudRow`, its copy in the cloud, points at.
 */
export function readCloudLink(tableName, row, cloudRow = null) {
  const { id, cloudId, parent } = TABLES[tableName];

  return {
    localId: row?.[id] ?? null,
    cloudId: row?.cloud_id ?? row?.[cloudId] ?? null,
    cloudParentId: (parent && cloudRow?.[TABLES[parent].cloudId]) ?? null,
  };
}

/** The rows on this phone that share a row's cloud row or sync id, itself included. */
export async function getRowsSharingLink(db, tableName, localId) {
  const { table, id, cloudId } = TABLES[tableName];

  return db.getAllAsync(
    `SELECT other.*
     FROM "${table}" own
     JOIN "${table}" other
       ON other.${id} = own.${id}
       OR other.sync_id = own.sync_id
       OR COALESCE(other.cloud_id, other.${cloudId}) = COALESCE(own.cloud_id, own.${cloudId})
     WHERE own.${id} = ?;`,
    [localId]
  );
}

export async function getRow(db, tableName, localId) {
  const { table, id } = TABLES[tableName];
  return db.getFirstAsync(`SELECT * FROM "${table}" WHERE ${id} = ?;`, [localId]);
}

/** The table under this one, and the column there that names its cloud row; or null. */
export function getChildTable(tableName) {
  const { child, cloudId } = TABLES[tableName];
  return child ? { tableName: child, parentColumn: cloudId } : null;
}

/** What lies directly under a row on this phone. */
export async function getChildren(db, tableName, localId) {
  const { child } = TABLES[tableName];

  return child
    ? db.getAllAsync(`SELECT * FROM "${TABLES[child].table}" WHERE ${TABLES[child].parentId} = ?;`, [
        localId,
      ])
    : [];
}

/** The cloud row that the row's parent on this phone points at, or null. */
export async function getParentCloudId(db, tableName, localId) {
  const { table, id, parent, parentId } = TABLES[tableName];

  if (!parent) {
    return null;
  }

  const { table: parentTable, id: parentKey, cloudId } = TABLES[parent];
  const found = await db.getFirstAsync(
    `SELECT COALESCE(parent.cloud_id, parent.${cloudId}) AS cloud_id
     FROM "${table}" own
     JOIN "${parentTable}" parent ON parent.${parentKey} = own.${parentId}
     WHERE own.${id} = ?;`,
    [localId]
  );

  return found?.cloud_id ?? null;
}

/**
 * Puts a row under another parent on this phone, because the cloud's newer copy
 * lies there. Not an edit, so it is not marked. -> the columns it wrote.
 */
export async function moveRow(db, tableName, localId, { parentTableName, parent }) {
  const { table, id, parentId } = TABLES[tableName];
  const parentLocalId = parent[TABLES[parentTableName].id];

  await db.runAsync(`UPDATE "${table}" SET ${parentId} = ? WHERE ${id} = ?;`, [
    parentLocalId,
    localId,
  ]);

  // A day also carries the program its week is in.
  if (tableName === "Day") {
    await db.runAsync(
      `UPDATE Day
       SET program_id = (
         SELECT m.program_id
         FROM Microcycle mc
         JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
         WHERE mc.microcycle_id = Day.microcycle_id
       )
       WHERE day_id = ?;`,
      [localId]
    );
  }

  return { [parentId]: parentLocalId };
}

/**
 * Queues a row to be uploaded because it lies elsewhere than the cloud says.
 * One second newer, so that a phone which has it in the wrong place moves it,
 * and still older than any edit made since.
 */
export async function markPlaceForUpload(db, tableName, localId) {
  const { table, id } = TABLES[tableName];

  await db.runAsync(
    `UPDATE "${table}"
     SET needs_sync = 1, sync_version = COALESCE(sync_version, 0) + 1
     WHERE ${id} = ?;`,
    [localId]
  );
}

/**
 * The row no longer points at a cloud row, and goes up as one of its own. What
 * lies directly under it goes up again too: in the cloud it still lies under
 * the old row. The children first, so that a stop in between is caught by the
 * next sync, which finds the row still pointing at the wrong place.
 *
 * `newSyncId` when the other record has this one's sync id too: then the row
 * gets one of its own, or the cloud would take the two for one again.
 * -> the row's sync id.
 */
export async function letGoOfCloudRow(db, tableName, localId, { newSyncId = false } = {}) {
  const { table, id, cloudId, child } = TABLES[tableName];

  if (child) {
    await db.runAsync(
      `UPDATE "${TABLES[child].table}"
       SET needs_sync = 1, sync_version = COALESCE(sync_version, 0) + 1
       WHERE ${TABLES[child].parentId} = ?;`,
      [localId]
    );
  }

  await db.runAsync(
    `UPDATE "${table}"
     SET cloud_id = NULL,
         ${cloudId} = NULL,
         ${newSyncId ? `sync_id = ${SQLITE_UUID_SQL},` : ""}
         needs_sync = 1
     WHERE ${id} = ?;`,
    [localId]
  );

  const row = await db.getFirstAsync(`SELECT sync_id FROM "${table}" WHERE ${id} = ?;`, [localId]);
  return row?.sync_id ?? null;
}

/** Whether a day, or the day a workout is on, lies outside every program. */
export async function isOutsidePrograms(db, tableName, localId) {
  const row = await db.getFirstAsync(
    tableName === "Day"
      ? "SELECT program_id, microcycle_id FROM Day WHERE day_id = ?;"
      : `SELECT d.program_id, d.microcycle_id
         FROM Workout_Type_Instance w
         JOIN Day d ON d.day_id = w.day_id
         WHERE w.workout_id = ?;`,
    [localId]
  );

  return Boolean(row) && row.program_id === null && row.microcycle_id === null;
}

// A version is the time of the edit in seconds. Start-up gives a row without
// one a 1 (backfillSyncStateColumns in Database/db.js); a sync may count on from
// there, and never gets near a time.
export const FIRST_REAL_VERSION = 1_000_000;

/** The uploaded rows whose sync id start-up made up, and that are not edited since. */
export async function getRowsWithMadeUpSyncId(db, tableName) {
  const { table, cloudId } = TABLES[tableName];

  return db.getAllAsync(
    `SELECT * FROM "${table}"
     WHERE sync_id IS NOT NULL
       AND COALESCE(cloud_id, ${cloudId}) IS NOT NULL
       AND COALESCE(sync_version, 0) < ${FIRST_REAL_VERSION};`
  );
}
