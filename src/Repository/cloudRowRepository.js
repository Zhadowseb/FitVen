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

/** The table right under this one, and the column in it that names the parent's cloud row. */
export function getChildLink(tableName) {
  const { child, cloudId } = TABLES[tableName];
  return child ? { tableName: child, foreignKey: cloudId } : null;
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

// A date is stored as DD.MM.YYYY.
const sortableDate = (column) =>
  `substr(${column}, 7, 4) || substr(${column}, 4, 2) || substr(${column}, 1, 2)`;
const WORKOUT_DATE = sortableDate("COALESCE(w.date, d.date)");

// Every row of a table with the day it belongs to and the program it is in.
const DATED_ROWS = {
  Program: `SELECT program_id AS id, COALESCE(cloud_id, cloud_program_id) AS cloud_id,
      ${sortableDate("start_date")} AS day, NULL AS program_id FROM Program`,
  Mesocycle: `SELECT m.mesocycle_id AS id, COALESCE(m.cloud_id, m.cloud_mesocycle_id) AS cloud_id,
      ${sortableDate("p.start_date")} AS day, NULL AS program_id
    FROM Mesocycle m JOIN Program p ON p.program_id = m.program_id`,
  Microcycle: `SELECT mc.microcycle_id AS id, COALESCE(mc.cloud_id, mc.cloud_microcycle_id) AS cloud_id,
      ${sortableDate("p.start_date")} AS day, NULL AS program_id
    FROM Microcycle mc JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
    JOIN Program p ON p.program_id = m.program_id`,
  Day: `SELECT day_id AS id, COALESCE(cloud_id, cloud_day_id) AS cloud_id,
      ${sortableDate("date")} AS day, program_id FROM Day`,
  workout_type_instance: `SELECT w.workout_id AS id,
      COALESCE(w.cloud_id, w.cloud_workout_type_instance_id) AS cloud_id,
      ${WORKOUT_DATE} AS day, d.program_id
    FROM Workout_Type_Instance w LEFT JOIN Day d ON d.day_id = w.day_id`,
  exercise_instance: `SELECT e.exercise_instance_id AS id,
      COALESCE(e.cloud_id, e.cloud_exercise_instance_id) AS cloud_id,
      ${WORKOUT_DATE} AS day, d.program_id
    FROM Exercise_Instance e
    JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
    LEFT JOIN Day d ON d.day_id = w.day_id`,
  set: `SELECT s.sets_id AS id, COALESCE(s.cloud_id, s.cloud_set_id) AS cloud_id,
      ${WORKOUT_DATE} AS day, d.program_id
    FROM "Set" s
    JOIN Exercise_Instance e ON e.exercise_instance_id = s.exercise_instance_id
    JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id
    LEFT JOIN Day d ON d.day_id = w.day_id`,
};

/**
 * The rows, among `localIds`, whose cloud row seems to have been another's
 * first: the numbers do not fit the dates. The cloud and the phone both count
 * upwards, so a row's cloud id is normally above those of older days, and an
 * older day's rows were on the phone before it. Not so for a row that was put
 * in an old one's place, or that was made before the history came down again.
 */
export async function getRowsInOthersPlace(db, tableName, localIds) {
  if (!localIds.length) {
    return [];
  }

  const rows = await db.getAllAsync(
    `WITH dated AS (${DATED_ROWS[tableName]})
     SELECT own.id
     FROM dated own
     WHERE own.id IN (${localIds.map(() => "?").join(", ")})
       AND EXISTS (
         SELECT 1 FROM dated older
         WHERE older.day < own.day
           AND older.program_id IS own.program_id
           AND older.cloud_id IS NOT NULL
           AND (older.cloud_id > own.cloud_id OR older.id > own.id)
       );`,
    localIds
  );

  return rows.map((row) => row.id);
}
