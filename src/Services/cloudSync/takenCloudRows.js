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
import { supabase } from "@database/supaBaseClient";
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
import {
  MAYBE_NOT_KNOWN,
  hasMadeUpSyncId,
  isMadeUpAndUntouched,
  saysWhatItSaid,
} from "./madeUpSyncIds";
import { loadQueuedDeletes } from "./ownDeletes";

// What says which one of its kind a record is, by the table's name in the cloud.
// `fixedKey` is what nothing in the app changes once the row is made.
const IDENTITY = {
  Program: { entity: "Program", keys: ["start_date"] },
  Mesocycle: { entity: "Mesocycle", keys: ["mesocycle_number"], parentKey: "cloud_program_id" },
  Microcycle: { entity: "Microcycle", keys: ["microcycle_number"], parentKey: "cloud_mesocycle_id" },
  Day: { entity: "Day", keys: ["weekday", "date"], fixedKey: "date" },
  workout_type_instance: { entity: "WorkoutTypeInstance", keys: ["workout_type", "date"], fixedKey: "date" },
  exercise_instance: {
    entity: "ExerciseInstance",
    keys: ["exercise_name"],
    fixedKey: "exercise_name",
    parentKey: "cloud_workout_type_instance_id",
  },
  set: { entity: "Set", keys: ["set_number"], parentKey: "cloud_exercise_instance_id" },
};

/**
 * Whether a phone's row and the cloud row it points at are the same record.
 * `parentCloudId` is the cloud row the phone's row lies under.
 *
 * A made-up sync id says nothing, so for a row that has one it is decided by
 * what the two are: the same date, name or number, in the same place. Without
 * that, a row from before sync ids would be doubled as soon as another phone
 * had edited it. But two workouts can have the same date and type. So when this
 * phone's row is edited, the cloud must still say what it said before that:
 * taken for the other's, one of the two would be written over.
 */
export function isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId = null }) {
  if (syncIdsAllowSameRecord(localRow?.sync_id, cloudRow?.sync_id)) {
    return true;
  }

  if (!hasMadeUpSyncId(tableName, localRow)) {
    return false;
  }

  const { entity, keys, parentKey } = IDENTITY[tableName];
  const mine = buildSnapshot(entity, localRow);
  const theirs = buildSnapshot(entity, cloudRow);
  // What a request did not ask for, or a row does not have, is not known: that
  // never makes the two different.
  const differs = (first, second) => first !== null && second !== null && first !== second;
  const theirParent = parentKey ? normalizeOptionalInteger(cloudRow?.[parentKey], null) : null;

  const isAlike = isMadeUpAndUntouched(localRow)
    ? !keys.some((key) => differs(mine[key] ?? null, theirs[key] ?? null))
    : saysWhatItSaid(tableName, localRow, cloudRow);

  return (
    isAlike &&
    // A parent without a cloud row is known: theirs is another.
    (theirParent === null || normalizeOptionalInteger(parentCloudId, null) === theirParent)
  );
}

/** isSameCloudRecord for a row matched by its cloud id: the row, or null. */
export function acceptCloudIdMatch(localRow, cloudRow, { tableName, parentCloudId = null }) {
  return localRow && isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId })
    ? localRow
    : null;
}

/**
 * The row a pull found by its number on a phone, or null. The number is only how
 * a phone once counted, and every phone counts from one. So it may only find a
 * row that nothing else is known about: no cloud row and no sync id, or the
 * same one. An old cloud row can lack the sync id that would tell it from a new
 * row here with the same number.
 */
export function acceptNumberMatch(localRow, cloudRow, tableName) {
  const { cloudId } = cloudRowRepository.readCloudLink(tableName, localRow);
  const linkedId = normalizeOptionalInteger(cloudId, null) || null;
  const syncId = normalizeSyncId(localRow?.sync_id);

  if (!localRow || (linkedId !== null && linkedId !== normalizeOptionalInteger(cloudRow?.id, null))) {
    return null;
  }

  return !syncId || syncId === normalizeSyncId(cloudRow?.sync_id) ? localRow : null;
}

/** Whether an exercise here has sets, and the cloud's has every one of them, saying the same. */
async function haveTheSameSets(db, { tableName, localRow, cloudRow }) {
  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  const localSets = await cloudRowRepository.getChildren(db, tableName, localId);

  if (!localSets.length) {
    return false;
  }

  const { data, error } = await supabase
    .from("set")
    .select("*")
    .eq("cloud_exercise_instance_id", cloudRow.id);

  if (error) {
    throw error;
  }

  const cloudSets = new Map((data ?? []).map((set) => [normalizeSyncId(set.sync_id), set]));

  return localSets.every((localSet) => {
    const cloudSet = cloudSets.get(normalizeSyncId(localSet.sync_id));
    return cloudSet && saysTheSame({ tableName: "set", localRow: localSet, cloudRow: cloudSet });
  });
}

/**
 * Whether two rows with the same sync id are two records all the same. An older
 * build gave a new row the sync id of the old one it took over, so an equal id
 * does not settle it. A day or a workout outside the programs never changes its
 * date, and an exercise never its name, so with two of those they are two. (Moving
 * a program does move its days. A name corrected in the catalogue reaches the
 * cloud's rows without a new version, so then it is the sets that tell.)
 */
async function sharesSyncIdOnly(db, { tableName, localRow, cloudRow }) {
  const { entity, fixedKey } = IDENTITY[tableName];

  if (!fixedKey) {
    return false;
  }

  const mine = buildSnapshot(entity, localRow)[fixedKey];
  const theirs = buildSnapshot(entity, cloudRow)[fixedKey];

  if (!mine || !theirs || String(mine).toLowerCase() === String(theirs).toLowerCase()) {
    return false;
  }

  if (fixedKey !== "date") {
    return (
      normalizeSyncVersion(localRow.sync_version, 0) !==
        normalizeSyncVersion(cloudRow.sync_version, 0) ||
      !(await haveTheSameSets(db, { tableName, localRow, cloudRow }))
    );
  }

  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  return cloudRowRepository.isOutsidePrograms(db, tableName, localId);
}

/** Whether a phone's row and a cloud row say the same, wherever they lie. */
function saysTheSame({ tableName, localRow, cloudRow }) {
  const { entity } = IDENTITY[tableName];
  const mine = buildSnapshot(entity, localRow);
  const theirs = buildSnapshot(entity, cloudRow);

  return Object.keys(mine).every(
    (key) =>
      /^(cloud|local)_/.test(key) ||
      cloudRow[key] === undefined ||
      JSON.stringify(mine[key]) === JSON.stringify(theirs[key]) ||
      (MAYBE_NOT_KNOWN.has(key) && (cloudRow[key] ?? null) === null)
  );
}

/**
 * Two rows on one phone are two records, also when they share a cloud row or a
 * sync id. -> the one that keeps it: the one that says what the cloud row says,
 * or has its date or name, or else the newest. The others get a sync id of their own
 * and go up as new, so that they are apart before another phone has a say.
 */
function chooseKeeper({ tableName, sharing, cloudRow = null }) {
  const rank = (localRow) => {
    const { entity, fixedKey } = IDENTITY[tableName];
    const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
    const isAlike =
      fixedKey &&
      buildSnapshot(entity, localRow)[fixedKey] === buildSnapshot(entity, cloudRow)[fixedKey];

    return [
      cloudRow && saysTheSame({ tableName, localRow, cloudRow }) ? 1 : 0,
      cloudRow && isAlike ? 1 : 0,
      normalizeSyncVersion(localRow.sync_version, 0),
      localId,
    ];
  };
  const isBefore = (first, second) => {
    const at = first.findIndex((value, index) => value !== second[index]);
    return at !== -1 && first[at] > second[at];
  };

  return sharing
    .filter((row) => !cloudRow || syncIdsAllowSameRecord(row.sync_id, cloudRow.sync_id))
    .reduce((best, row) => (best && !isBefore(rank(row), rank(best)) ? best : row), null);
}

function keepsAgainstRows({ tableName, localRow, sharing, cloudRow = null }) {
  if (sharing.length < 2) {
    return true;
  }

  const idOf = (row) => cloudRowRepository.readCloudLink(tableName, row).localId;
  const keeper = chooseKeeper({ tableName, sharing, cloudRow });

  return keeper === null || idOf(keeper) === idOf(localRow);
}

/**
 * What lies under a phone's row that turned out to be another record than its
 * cloud row. A child can have the same sync id as the other's child, and then
 * its next upload would write that one over and take it along. So one that is
 * not just as the cloud has it gets a sync id of its own, with what lies under
 * it. Edited here it may really have been the same, and is there twice then.
 */
async function separateChildren(db, { tableName, localRow, cloudRow }) {
  const child = cloudRowRepository.getChildTable(tableName);
  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  const localChildren = child ? await cloudRowRepository.getChildren(db, tableName, localId) : [];

  if (!localChildren.length) {
    return;
  }

  const { data, error } = await supabase
    .from(child.tableName)
    .select("id, sync_id, sync_version")
    .eq(child.parentColumn, cloudRow.id);

  if (error) {
    throw error;
  }

  const cloudChildren = new Map((data ?? []).map((row) => [normalizeSyncId(row.sync_id), row]));

  for (const localChild of localChildren) {
    const syncId = normalizeSyncId(localChild.sync_id);
    const cloudChild = syncId ? cloudChildren.get(syncId) : null;

    if (
      !cloudChild ||
      (Number(localChild.needs_sync) !== 1 &&
        normalizeSyncVersion(localChild.sync_version, 0) ===
          normalizeSyncVersion(cloudChild.sync_version, 0))
    ) {
      continue;
    }

    const link = { tableName: child.tableName, localRow: localChild };
    await separateChildren(db, { ...link, cloudRow: cloudChild });
    await cloudRowRepository.letGoOfCloudRow(
      db,
      child.tableName,
      cloudRowRepository.readCloudLink(child.tableName, localChild).localId,
      { newSyncId: true }
    );
  }
}

/**
 * An exercise is about to go up, or a set in it, and its workout is not: then
 * nothing has looked at whether the workout's cloud row is still its own. If
 * not, the two are taken apart now. -> the exercise as it is after that.
 */
async function settleWorkoutOf(db, { localRow, cloudRow }) {
  const tableName = "workout_type_instance";
  const { localId } = cloudRowRepository.readCloudLink("exercise_instance", localRow);
  const exercise = await cloudRowRepository.getRow(db, "exercise_instance", localId);
  const workout =
    exercise && (await cloudRowRepository.getRow(db, tableName, exercise.workout_type_instance_id));
  const { cloudId } = cloudRowRepository.readCloudLink(tableName, workout);
  const workoutCloudId = normalizeOptionalInteger(cloudId, null);

  // One that is waiting itself goes up, and is looked at, before its exercises.
  if (
    !workout ||
    Number(workout.needs_sync) === 1 ||
    workoutCloudId === null ||
    workoutCloudId !== normalizeOptionalInteger(cloudRow.cloud_workout_type_instance_id, null)
  ) {
    return exercise;
  }

  const { data, error } = await supabase
    .from(tableName)
    .select("*")
    .eq("id", workoutCloudId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (data) {
    await keepsCloudRow(db, { tableName, localRow: workout, cloudRow: data });
  }

  return cloudRowRepository.getRow(db, "exercise_instance", localId);
}

/**
 * Before an upload uses the cloud row a phone's row points at, or one with its
 * sync id. -> { keeps, syncId }. When it may not be used, the phone's row has
 * let go of it, and `syncId` is what the row is called now. `sharing`: the rows
 * here that share its cloud row or sync id, itself included, if known.
 */
export async function keepsCloudRow(db, { tableName, localRow, cloudRow, sharing = null }) {
  const syncId = normalizeSyncId(localRow?.sync_id);
  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);

  if (syncIdsAllowSameRecord(syncId, cloudRow?.sync_id)) {
    const rows =
      sharing ?? (await cloudRowRepository.getRowsSharingLink(db, tableName, localId));

    // A pull has the workouts settled before it comes to their exercises.
    if (!sharing && tableName === "exercise_instance") {
      const exercise = await settleWorkoutOf(db, { localRow, cloudRow });
      const syncIdNow = normalizeSyncId(exercise?.sync_id);

      if (exercise && syncIdNow !== syncId) {
        return { keeps: false, syncId: syncIdNow };
      }
    }

    const isAnother = await sharesSyncIdOnly(db, { tableName, localRow, cloudRow });

    if (!isAnother && keepsAgainstRows({ tableName, localRow, sharing: rows, cloudRow })) {
      return { keeps: true, syncId };
    }

    if (isAnother) {
      await separateChildren(db, { tableName, localRow, cloudRow });
    }

    const newSyncId = await cloudRowRepository.letGoOfCloudRow(db, tableName, localId, {
      newSyncId: true,
    });
    return { keeps: false, syncId: newSyncId };
  }

  const parentCloudId = hasMadeUpSyncId(tableName, localRow)
    ? await cloudRowRepository.getParentCloudId(db, tableName, localId)
    : null;

  // The id it has in the cloud is the one the other phones know.
  if (isSameCloudRecord({ tableName, localRow, cloudRow, parentCloudId })) {
    return { keeps: true, syncId: normalizeSyncId(cloudRow.sync_id) };
  }

  await separateChildren(db, { tableName, localRow, cloudRow });
  await cloudRowRepository.letGoOfCloudRow(db, tableName, localId);
  return { keeps: false, syncId };
}

/** A row whose cloud row turned out to be another than the one it points at. */
export async function letGoOfStaleLink(db, { tableName, localRow }) {
  const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
  await cloudRowRepository.letGoOfCloudRow(db, tableName, localId);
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
    tables: Object.keys(IDENTITY),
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
  const rowsByLink = new Map();
  const unmatched = [];
  let letGo = false;

  for (const cloudRow of cloudRows ?? []) {
    cloudRowsById.set(normalizeOptionalInteger(cloudRow.id, null), cloudRow);
    cloudRowsBySyncId.set(normalizeSyncId(cloudRow.sync_id), cloudRow);
  }

  const linksOf = (localRow) => {
    const { cloudId } = cloudRowRepository.readCloudLink(tableName, localRow);
    const syncId = normalizeSyncId(localRow.sync_id);
    return [cloudId !== null && `cloud ${cloudId}`, syncId && `sync ${syncId}`].filter(Boolean);
  };

  for (const localRow of localRows) {
    for (const link of linksOf(localRow)) {
      rowsByLink.set(link, [...(rowsByLink.get(link) ?? []), localRow]);
    }
  }

  for (const localRow of localRows) {
    const sharing = [...new Set(linksOf(localRow).flatMap((link) => rowsByLink.get(link)))];
    const { cloudId } = cloudRowRepository.readCloudLink(tableName, localRow);
    const syncId = normalizeSyncId(localRow.sync_id);
    const linkedRow = cloudRowsById.get(normalizeOptionalInteger(cloudId, null));
    const cloudRow = linkedRow ?? (syncId ? cloudRowsBySyncId.get(syncId) : null);

    if (!cloudRow) {
      const namesakes = syncId ? rowsByLink.get(`sync ${syncId}`) : [];

      if (keepsAgainstRows({ tableName, localRow, sharing: namesakes })) {
        unmatched.push(localRow);
      } else {
        const { localId } = cloudRowRepository.readCloudLink(tableName, localRow);
        await cloudRowRepository.letGoOfCloudRow(db, tableName, localId, { newSyncId: true });
        letGo = true;
      }
    } else if ((await keepsCloudRow(db, { tableName, localRow, cloudRow, sharing })).keeps) {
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
