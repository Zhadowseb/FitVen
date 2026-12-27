// A cloud row that another record has taken over.
//
// Builds before the local-id guard could let a new workout, or anything else
// synced, take over the cloud row of an old one. A phone that still has the old
// record whole points at that row by its cloud id, and the row now says it is
// somebody else. Followed blindly, the phone's own record is written over - or,
// if it was edited here, it is written over the newer one.
//
// One rule, for every synced table and both directions. Both sync ids known and
// different: another record, whatever else matches. The phone's record then
// keeps its sync id and all it holds, lets go of the cloud row, and goes up as a
// row of its own with what lies under it. The newer one is not touched.
//
// A record that was deleted on another phone, after its cloud row had been taken
// over, comes back this way: the cloud no longer knows it was deleted. Chosen on
// purpose - one delete too many to do again, rather than a workout lost.
import { cloudRowRepository } from "@repository";
import { normalizeSyncId, normalizeSyncVersion, syncIdsAllowSameRecord } from "@utils/syncUtils";
import { buildSnapshot, normalizeOptionalInteger } from "./cloudSyncFields";

// What says which one of its kind a record is, by the table's name in the cloud.
const IDENTITY = {
  Program: { entity: "Program", keys: ["start_date"] },
  Mesocycle: { entity: "Mesocycle", keys: ["mesocycle_number"], parentKey: "cloud_program_id" },
  Microcycle: { entity: "Microcycle", keys: ["microcycle_number"], parentKey: "cloud_mesocycle_id" },
  Day: { entity: "Day", keys: ["weekday", "date"] },
  workout_type_instance: { entity: "WorkoutTypeInstance", keys: ["workout_type", "date"] },
  exercise_instance: {
    entity: "ExerciseInstance",
    keys: ["exercise_name"],
    parentKey: "cloud_workout_type_instance_id",
  },
  set: { entity: "Set", keys: ["set_number"], parentKey: "cloud_exercise_instance_id" },
};

// A version is the time of the edit in seconds. Start-up gives a row without
// one a 1 (backfillSyncStateColumns in Database/db.js); a sync may count on
// from there, and never gets near a time.
const FIRST_REAL_VERSION = 1_000_000;

/**
 * Whether this row's sync id was made up on this phone. Start-up gives a row
 * without one a random id too, and every phone makes up its own for the same
 * record. A row that was created or edited in the app has a real version.
 */
function hasMadeUpSyncId(localRow) {
  return normalizeSyncVersion(localRow?.sync_version, 0) < FIRST_REAL_VERSION;
}

/**
 * Whether a phone's row and the cloud row it points at are the same record.
 * `parentCloudId` is the cloud row the phone's row lies under.
 *
 * A made-up sync id says nothing, so for a row that has one it is decided by
 * what the two are: the same date, name or number, in the same place. Without
 * that, a row from before sync ids would be doubled as soon as another phone
 * had edited it.
 */
export function isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId = null }) {
  if (syncIdsAllowSameRecord(localRow?.sync_id, cloudRow?.sync_id)) {
    return true;
  }

  if (!hasMadeUpSyncId(localRow)) {
    return false;
  }

  const { entity, keys, parentKey } = IDENTITY[tableName];
  const mine = buildSnapshot(entity, localRow);
  const theirs = buildSnapshot(entity, cloudRow);

  return (
    keys.every((key) => mine[key] !== null && mine[key] === theirs[key]) &&
    (!parentKey ||
      (parentCloudId !== null &&
        normalizeOptionalInteger(parentCloudId, null) ===
          normalizeOptionalInteger(cloudRow?.[parentKey], null)))
  );
}

/** isSameCloudRecord for a row matched by its cloud id: the row, or null. */
export function acceptCloudIdMatch(localRow, cloudRow, { tableName, parentCloudId = null }) {
  return localRow && isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId })
    ? localRow
    : null;
}

/**
 * Before an upload uses the cloud row a phone's row points at. -> whether it may.
 * When it may not, the phone's row has let go of it.
 */
export async function keepsCloudRow(db, { tableName, localRow, cloudRow }) {
  if (syncIdsAllowSameRecord(localRow?.sync_id, cloudRow?.sync_id)) {
    return true;
  }

  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  const parentCloudId = hasMadeUpSyncId(localRow)
    ? await cloudRowRepository.getParentCloudId(db, tableName, localId)
    : null;

  if (isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId })) {
    return true;
  }

  await cloudRowRepository.letGoOfCloudRow(db, tableName, localId);
  return false;
}

/**
 * The phone's rows, for a pull to match against `cloudRows`: read with `load`,
 * after those whose cloud row belongs to another record have let go of it.
 * Matching by cloud id is safe on what this returns.
 */
export async function loadRowsToMatch(db, { tableName, cloudRows, load }) {
  const localRows = await load();
  const cloudRowsById = new Map(
    (cloudRows ?? []).map((row) => [normalizeOptionalInteger(row.id, null), row])
  );
  let letGo = false;

  for (const localRow of localRows) {
    const { cloudId } = cloudRowRepository.readCloudLink(tableName, localRow);
    const cloudRow = cloudRowsById.get(normalizeOptionalInteger(cloudId, null));

    if (cloudRow && !(await keepsCloudRow(db, { tableName, localRow, cloudRow }))) {
      letGo = true;
    }
  }

  return letGo ? load() : localRows;
}

/**
 * Where a row that is on the phone and in the cloud belongs, when the two do
 * not say the same parent. Nothing in the app moves a workout to another day,
 * or a set to another exercise, so one of them is wrong: the newer copy is
 * right, and the phone's when they are as old. -> { parent, localRow }, with
 * the phone's row as it is now.
 *
 * `ownParent` is the parent the row has here, `cloudParent` the one here that
 * the cloud's copy points at.
 */
export async function settleParent(
  db,
  { tableName, parentTableName, localRow, cloudRow, ownParent, cloudParent, isCloudNewer }
) {
  if (!localRow || !ownParent || ownParent === cloudParent) {
    return { parent: cloudParent, localRow };
  }

  const { cloudId: ownParentCloudId } = cloudRowRepository.readCloudLink(parentTableName, ownParent);
  const { localId, cloudParentId } = cloudRowRepository.readCloudLink(tableName, localRow, cloudRow);
  const sameRow =
    ownParentCloudId !== null &&
    normalizeOptionalInteger(ownParentCloudId, null) === normalizeOptionalInteger(cloudParentId, null);

  // Two parents here can point at the same cloud row; then it stays in its own.
  // And a row waiting to go up is waiting to say where it lies.
  if (sameRow || Number(localRow.needs_sync) === 1) {
    return { parent: ownParent, localRow };
  }

  if (isCloudNewer) {
    const moved = await cloudRowRepository.moveRow(db, tableName, localId, {
      parentTableName,
      parent: cloudParent,
    });
    return { parent: cloudParent, localRow: { ...localRow, ...moved } };
  }

  await cloudRowRepository.markPlaceForUpload(db, tableName, localId);
  return {
    parent: ownParent,
    localRow: {
      ...localRow,
      needs_sync: 1,
      sync_version: normalizeSyncVersion(localRow.sync_version, 0) + 1,
      last_updated: null,
    },
  };
}

/**
 * After the cloud's newer copy was written into a row that keeps its own parent:
 * the row still has to go up, to say where it lies.
 */
export async function sendPlaceAgain(db, { tableName, localRow, parent, cloudParent }) {
  if (parent !== cloudParent) {
    const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
    await cloudRowRepository.markPlaceForUpload(db, tableName, localId);
  }
}
