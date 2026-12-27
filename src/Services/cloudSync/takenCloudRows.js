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
import {
  isInheritedCloudDelete,
  normalizeDeletedAt,
  normalizeSyncId,
  normalizeSyncVersion,
  syncIdsAllowSameRecord,
} from "@utils/syncUtils";
import { buildSnapshot, normalizeOptionalInteger } from "./cloudSyncFields";
import { findGoneCloudIds } from "./goneCloudRows";
import { loadQueuedDeletes } from "./ownDeletes";

// What says which one of its kind a record is, by the table's name in the cloud.
const IDENTITY = {
  Program: { entity: "Program", keys: ["start_date"] },
  Mesocycle: { entity: "Mesocycle", keys: ["mesocycle_number"], parentKey: "cloud_program_id" },
  Microcycle: { entity: "Microcycle", keys: ["microcycle_number"], parentKey: "cloud_mesocycle_id" },
  Day: { entity: "Day", keys: ["weekday", "date"], hasFixedDate: true },
  workout_type_instance: { entity: "WorkoutTypeInstance", keys: ["workout_type", "date"], hasFixedDate: true },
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
 * Whether two rows with the same sync id are two records all the same. An older
 * build gave a new row the sync id of the old one it took over, so an equal id
 * does not settle it. A day or a workout outside the programs never changes its
 * date, so with two dates they are two. (Moving a program does move its days.)
 */
async function sharesSyncIdOnly(db, { tableName, localRow, cloudRow }) {
  const { entity, hasFixedDate } = IDENTITY[tableName];

  if (!hasFixedDate) {
    return false;
  }

  const mine = buildSnapshot(entity, localRow).date;
  const theirs = buildSnapshot(entity, cloudRow).date;

  if (!mine || !theirs || mine === theirs) {
    return false;
  }

  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  return cloudRowRepository.isOutsidePrograms(db, tableName, localId);
}

/**
 * Before an upload uses the cloud row a phone's row points at, or one with its
 * sync id. -> { keeps, syncId }. When it may not be used, the phone's row has
 * let go of it, and `syncId` is what the row is called now.
 */
export async function keepsCloudRow(db, { tableName, localRow, cloudRow }) {
  const syncId = normalizeSyncId(localRow?.sync_id);
  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);

  if (syncIdsAllowSameRecord(syncId, cloudRow?.sync_id)) {
    if (!(await sharesSyncIdOnly(db, { tableName, localRow, cloudRow }))) {
      return { keeps: true, syncId };
    }

    const newSyncId = await cloudRowRepository.letGoOfCloudRow(db, tableName, localId, {
      newSyncId: true,
    });
    return { keeps: false, syncId: newSyncId };
  }

  const parentCloudId = hasMadeUpSyncId(localRow)
    ? await cloudRowRepository.getParentCloudId(db, tableName, localId)
    : null;

  if (isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId })) {
    return { keeps: true, syncId };
  }

  await cloudRowRepository.letGoOfCloudRow(db, tableName, localId);
  return { keeps: false, syncId };
}

/** A row whose cloud row turned out to be another than the one it points at. */
export async function letGoOfStaleLink(db, { tableName, localRow }) {
  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  await cloudRowRepository.letGoOfCloudRow(db, tableName, localId);
}

/** Whether a phone's row and a cloud row say the same, wherever they lie. */
function saysTheSame({ tableName, localRow, cloudRow }) {
  const { entity } = IDENTITY[tableName];
  const mine = buildSnapshot(entity, localRow);
  const theirs = buildSnapshot(entity, cloudRow);

  return Object.keys(mine).every(
    (key) => /^(cloud|local)_/.test(key) || mine[key] === theirs[key]
  );
}

/**
 * Two rows on one phone are two records, also when they share a cloud row or a
 * sync id. The one that says what the cloud row says keeps it, or else the
 * newest. The others get a sync id of their own and go up as new. Done at every
 * sync, so that the two are apart before another phone has a say.
 */
async function splitRowsThatShare(db, { tableName, localRows, cloudRow = null }) {
  const [, ...others] = [...localRows].sort(
    (a, b) =>
      (cloudRow
        ? Number(saysTheSame({ tableName, localRow: b, cloudRow })) -
          Number(saysTheSame({ tableName, localRow: a, cloudRow }))
        : 0) || normalizeSyncVersion(b.sync_version, 0) - normalizeSyncVersion(a.sync_version, 0)
  );

  for (const localRow of others) {
    const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
    await cloudRowRepository.letGoOfCloudRow(db, tableName, localId, { newSyncId: true });
  }
}

/**
 * Rows here whose cloud row is gone let go of it (goneCloudRows.js). Not while a
 * delete of that row is waiting: it could find the new one by its sync id.
 * -> whether any did.
 */
async function letGoOfGoneRows(db, { tableName, userId, cloudRows, localRows }) {
  if (!localRows.length) {
    return false;
  }

  const queuedDeletes = await loadQueuedDeletes(db);
  const candidates = new Map();

  for (const localRow of localRows) {
    const { localId, cloudId } = cloudRowRepository.readCloudLink(tableName, localRow);
    const id = normalizeOptionalInteger(cloudId, null);

    if (
      id !== null &&
      !normalizeDeletedAt(localRow.deleted_at) &&
      !queuedDeletes.find(tableName, { id, sync_id: localRow.sync_id })
    ) {
      candidates.set(localId, id);
    }
  }

  const gone = await findGoneCloudIds(db, {
    tableName,
    userId,
    cloudIds: [...candidates.values()],
    witnessId: normalizeOptionalInteger(cloudRows?.[0]?.id, null),
  });

  for (const [localId, id] of candidates) {
    if (gone.has(id)) {
      await cloudRowRepository.letGoOfCloudRow(db, tableName, localId);
    }
  }

  return gone.size > 0;
}

/**
 * The phone's rows, for a pull to match against `cloudRows`: read with `load`,
 * after those whose cloud row is another record's, or is gone, have let go of
 * it. Matching by cloud id and by sync id is safe on what this returns.
 */
export async function loadRowsToMatch(db, { tableName, userId, cloudRows, load }) {
  const localRows = await load();
  const cloudRowsById = new Map();
  const cloudRowsBySyncId = new Map();
  const rowsByCloudRow = new Map();
  const rowsBySyncId = new Map();
  const unmatched = [];
  let letGo = false;

  for (const cloudRow of cloudRows ?? []) {
    cloudRowsById.set(normalizeOptionalInteger(cloudRow.id, null), cloudRow);
    cloudRowsBySyncId.set(normalizeSyncId(cloudRow.sync_id), cloudRow);
  }

  for (const localRow of localRows) {
    const { cloudId } = cloudRowRepository.readCloudLink(tableName, localRow);
    const syncId = normalizeSyncId(localRow.sync_id);
    const linkedRow = cloudRowsById.get(normalizeOptionalInteger(cloudId, null));
    const cloudRow = linkedRow ?? (syncId ? cloudRowsBySyncId.get(syncId) : null);

    if (!cloudRow) {
      unmatched.push(localRow);
      if (syncId) {
        rowsBySyncId.set(syncId, [...(rowsBySyncId.get(syncId) ?? []), localRow]);
      }
    } else if ((await keepsCloudRow(db, { tableName, localRow, cloudRow })).keeps) {
      rowsByCloudRow.set(cloudRow, [...(rowsByCloudRow.get(cloudRow) ?? []), localRow]);
      // Found by its sync id while it still points at another: only one of its
      // two cloud ids would follow (cloudRowRepository.js).
      if (!linkedRow && cloudId !== null) {
        await letGoOfStaleLink(db, { tableName, localRow });
        letGo = true;
      }
    } else {
      letGo = true;
    }
  }

  for (const [cloudRow, sharing] of rowsByCloudRow) {
    if (sharing.length > 1) {
      await splitRowsThatShare(db, { tableName, localRows: sharing, cloudRow });
      letGo = true;
    }
  }

  for (const sharing of rowsBySyncId.values()) {
    if (sharing.length > 1) {
      await splitRowsThatShare(db, { tableName, localRows: sharing });
      letGo = true;
    }
  }

  if (await letGoOfGoneRows(db, { tableName, userId, cloudRows, localRows: unmatched })) {
    letGo = true;
  }

  return letGo ? load() : localRows;
}

// Giving a row back its place counts its version one up (markPlaceForUpload).
// An edit sets the time in seconds, which is far more.
const MOST_PLACE_MOVES = 10;

/** Whether the cloud's newer copy only lies elsewhere, and says the same. */
function isOnlyMoved({ tableName, localRow, cloudRow }) {
  return (
    normalizeSyncVersion(cloudRow.sync_version, 0) -
      normalizeSyncVersion(localRow.sync_version, 0) <=
      MOST_PLACE_MOVES && saysTheSame({ tableName, localRow, cloudRow })
  );
}

/**
 * Where a row that is on the phone and in the cloud belongs, when the two do
 * not say the same parent. -> { parent, localRow }, with the phone's row as it
 * is now, or null when the cloud's copy turned out to be another record.
 *
 * Nothing in the app moves a workout to another day, or a set to another
 * exercise. So when the cloud's copy lies elsewhere it is one of three:
 * - the phone's is as new: it is right, and goes up to say so;
 * - the cloud's only moved: a phone gave it back its place, and this one follows;
 * - the cloud's was changed too: an older build may have put a new row in the
 *   old one's place, under the same sync id. Then nothing says which is which,
 *   and both are kept: the phone's under a sync id of its own.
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

  // Two parents here can point at the same cloud row; then it stays in its own.
  if (
    ownParentCloudId !== null &&
    normalizeOptionalInteger(ownParentCloudId, null) === normalizeOptionalInteger(cloudParentId, null)
  ) {
    return { parent: ownParent, localRow };
  }

  const isWaiting = Number(localRow.needs_sync) === 1;

  if (!isCloudNewer) {
    if (isWaiting) {
      return { parent: ownParent, localRow };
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

  if (!isWaiting && isOnlyMoved({ tableName, localRow, cloudRow })) {
    const moved = await cloudRowRepository.moveRow(db, tableName, localId, {
      parentTableName,
      parent: cloudParent,
    });
    return { parent: cloudParent, localRow: { ...localRow, ...moved } };
  }

  await cloudRowRepository.letGoOfCloudRow(db, tableName, localId, { newSyncId: true });
  return { parent: cloudParent, localRow: null };
}

/**
 * A row kept here although the cloud's is marked as deleted, because it was only
 * marked for what it lay under. Nobody deleted it, and no new phone can see it,
 * so it goes up again and clears the mark.
 */
export async function clearInheritedMark(db, { tableName, localRow, cloudRow }) {
  if (isInheritedCloudDelete(cloudRow) && Number(localRow.needs_sync) !== 1) {
    const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
    await cloudRowRepository.markPlaceForUpload(db, tableName, localId);
  }
}
