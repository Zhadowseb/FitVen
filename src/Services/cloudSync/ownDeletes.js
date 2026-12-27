// Which cloud rows a delete on this phone may take with it.
//
// A cloud row says whose child it is by its parent's cloud id alone, and that
// is not proof: a newer workout can live in an older one's cloud row, with the
// older one's exercises still under it. What this phone had under the deleted
// row is proof, and it is written to the delete queues before the rows go.
import { programRepository, weightliftingRepository } from "@repository";
import { parseCustomDate } from "@utils/dateUtils";
import { STARTED_FROM, normalizeStartedFrom } from "@utils/startedFrom";
import {
  createNextSyncVersion,
  normalizeSyncId,
  normalizeSyncVersion,
  syncIdsAllowSameRecord,
} from "@utils/syncUtils";
import { normalizeOptionalInteger } from "./cloudSyncFields";

const TABLE_NAMES = {
  mesocycle: "Mesocycle",
  microcycle: "Microcycle",
  day: "Day",
  workout: "workout_type_instance",
  exercise: "exercise_instance",
  set: "set",
};

const QUEUES = {
  mesocycle: {
    read: (db) => programRepository.getQueuedMesocycleDeletes(db),
    remove: (db, id) => programRepository.deleteQueuedMesocycleDelete(db, id),
    queue: (db, { cloudId, ...row }) =>
      programRepository.queueMesocycleDeleteSync(db, { cloudMesocycleId: cloudId, ...row }),
    queueId: "mesocycle_sync_delete_id",
    cloudId: "cloud_mesocycle_id",
  },
  microcycle: {
    read: (db) => programRepository.getQueuedMicrocycleDeletes(db),
    remove: (db, id) => programRepository.deleteQueuedMicrocycleDelete(db, id),
    queue: (db, { cloudId, ...row }) =>
      programRepository.queueMicrocycleDeleteSync(db, { cloudMicrocycleId: cloudId, ...row }),
    queueId: "microcycle_sync_delete_id",
    cloudId: "cloud_microcycle_id",
  },
  day: {
    read: (db) => programRepository.getQueuedDayDeletes(db),
    remove: (db, id) => programRepository.deleteQueuedDayDelete(db, id),
    queue: (db, { cloudId, ...row }) =>
      programRepository.queueDayDeleteSync(db, { cloudDayId: cloudId, ...row }),
    queueId: "day_sync_delete_id",
    cloudId: "cloud_day_id",
  },
  workout: {
    read: (db) => programRepository.getQueuedWorkoutTypeInstanceDeletes(db),
    remove: (db, id) => programRepository.deleteQueuedWorkoutTypeInstanceDelete(db, id),
    queue: (db, { cloudId, remoteLocalId, ...row }) =>
      programRepository.queueWorkoutTypeInstanceDeleteSync(db, {
        cloudWorkoutTypeInstanceId: cloudId,
        remoteLocalWorkoutTypeInstanceId: remoteLocalId,
        ...row,
      }),
    queueId: "workout_type_instance_sync_delete_id",
    cloudId: "cloud_workout_type_instance_id",
  },
  exercise: {
    read: (db) => weightliftingRepository.getQueuedExerciseInstanceDeletes(db),
    remove: (db, id) => weightliftingRepository.deleteQueuedExerciseInstanceDelete(db, id),
    queue: (db, { cloudId, remoteLocalId, ...row }) =>
      weightliftingRepository.queueExerciseInstanceDeleteSync(db, {
        cloudExerciseInstanceId: cloudId,
        remoteLocalExerciseInstanceId: remoteLocalId,
        ...row,
      }),
    queueId: "exercise_instance_sync_delete_id",
    cloudId: "cloud_exercise_instance_id",
  },
  set: {
    read: (db) => weightliftingRepository.getQueuedSetDeletes(db),
    remove: (db, id) => weightliftingRepository.deleteQueuedSetDelete(db, id),
    queue: (db, { cloudId, remoteLocalId, ...row }) =>
      weightliftingRepository.queueSetDeleteSync(db, {
        cloudSetId: cloudId,
        remoteLocalSetId: remoteLocalId,
        ...row,
      }),
    queueId: "set_sync_delete_id",
    cloudId: "cloud_set_id",
  },
};

const STARTED_THE_SAME_DAY = [STARTED_FROM.RECENT, STARTED_FROM.EMPTY];

/**
 * Whether an exercise or set seems to be another workout's, although it lies
 * in this one: an older build could move an old workout's into a newer one.
 *
 * It was last changed before the day of the workout it lies in, and that is
 * not a plan made ahead: the workout was started the same day, or it was made
 * on this phone and the row was not. In doubt the row is not deleted in the
 * cloud, where it then lies out of sight under the deleted workout.
 */
function seemsFromAnotherWorkout(row) {
  // Only exercises and sets come with a workout.
  const workoutDay = parseCustomDate(row.workout_date ?? "")?.getTime?.();

  if (
    !Number.isFinite(workoutDay) ||
    normalizeSyncVersion(row.sync_version, 0) * 1000 >= workoutDay
  ) {
    return false;
  }

  const workoutNumber = normalizeOptionalInteger(row.workout_remote_local_id, null);
  const rowNumber = normalizeOptionalInteger(row.remote_local_id, null);
  const isWorkoutMadeHere =
    workoutNumber === null || workoutNumber === Number(row.workout_id);
  const isRowFromElsewhere =
    rowNumber !== null && rowNumber > 0 && rowNumber !== Number(row.id);

  return (
    STARTED_THE_SAME_DAY.includes(normalizeStartedFrom(row.workout_started_from)) ||
    (isWorkoutMadeHere && isRowFromElsewhere)
  );
}

/**
 * Queues the cloud delete of everything this phone has under a row that is
 * about to go. `level` is the row's own. Must run before the rows are removed,
 * while their identities can still be read.
 */
export async function queueCloudDeletesUnder(db, level, id) {
  for (const row of await programRepository.getSyncIdentitiesUnder(db, level, id)) {
    const cloudId = normalizeOptionalInteger(row.cloud_id, null);
    const remoteLocalId = normalizeOptionalInteger(row.remote_local_id ?? row.id, null);

    if (
      (cloudId === null && remoteLocalId === null) ||
      seemsFromAnotherWorkout(row)
    ) {
      continue;
    }

    if (["day", "workout", "exercise", "set"].includes(row.level)) {
      await programRepository.noteDeletedRow(db, row.level, row.id);
    }

    await QUEUES[row.level].queue(db, {
      cloudId,
      remoteLocalId,
      syncId: normalizeSyncId(row.sync_id),
      syncVersion: createNextSyncVersion(row.sync_version),
      deletedAt: new Date().toISOString(),
    });
  }
}

// entries: [{ tableName, cloudId, syncId, ... }]
function indexEntries(entries) {
  const keyOf = (tableName, kind, value) => `${tableName}|${kind}|${value}`;
  const byKey = new Map();

  for (const entry of entries) {
    if (entry.syncId) byKey.set(keyOf(entry.tableName, "sync", entry.syncId), entry);
    if (entry.cloudId !== null) byKey.set(keyOf(entry.tableName, "cloud", entry.cloudId), entry);
  }

  return {
    /** The entry that is this cloud row, or null: same sync id, or same cloud id with a sync id missing. */
    find(tableName, cloudRow) {
      const syncId = normalizeSyncId(cloudRow?.sync_id);
      const bySyncId = syncId ? byKey.get(keyOf(tableName, "sync", syncId)) : null;

      if (bySyncId) {
        return bySyncId;
      }

      const byCloudId = byKey.get(
        keyOf(tableName, "cloud", normalizeOptionalInteger(cloudRow?.id, null))
      );

      return byCloudId && syncIdsAllowSameRecord(byCloudId.syncId, syncId) ? byCloudId : null;
    },
  };
}

/**
 * What the deleted rows said (programRepository.noteDeletedRow), by table and id.
 * One that no queue holds a delete for any more is done with, and goes.
 */
async function loadNotes(db) {
  const notes = [];

  for (const note of await programRepository.getDeletedRowNotes(db)) {
    let said = null;

    try {
      said = JSON.parse(note.payload_json);
    } catch {
      // Not readable is the same as not written down.
    }

    notes.push({ id: note.sync_outbox_id, tableName: note.entity_table, said, isUsed: false });
  }

  return {
    find(tableName, { cloudId, syncId }) {
      let found = null;

      for (const note of notes) {
        const isIt =
          note.tableName === tableName &&
          note.said &&
          (syncId || note.said.sync_id
            ? normalizeSyncId(note.said.sync_id) === syncId
            : normalizeOptionalInteger(note.said.cloud_id, null) === cloudId);

        if (isIt) {
          note.isUsed = true;
          found = note.said;
        }
      }

      return found;
    },
    async removeUnused() {
      for (const note of notes.filter((each) => !each.isUsed)) {
        await programRepository.removeDeletedRowNote(db, note.id);
      }
    },
  };
}

/** The deletes this phone has queued, for a delete to know its own children by. */
export async function loadQueuedDeletes(db) {
  const entries = [];
  // Read before the queues: a note is written together with its delete.
  const notes = await loadNotes(db);

  for (const [level, { read, remove, queueId, cloudId }] of Object.entries(QUEUES)) {
    for (const row of await read(db)) {
      const identity = {
        cloudId: normalizeOptionalInteger(row[cloudId], null),
        syncId: normalizeSyncId(row.sync_id),
      };

      entries.push({
        tableName: TABLE_NAMES[level],
        ...identity,
        said: notes.find(TABLE_NAMES[level], identity),
        syncVersion: row.sync_version,
        deletedAt: row.deleted_at,
        done: () => remove(db, row[queueId]),
      });
    }
  }

  await notes.removeUnused();
  return indexEntries(entries);
}

/** What this phone has under a row a pull is about to remove. */
export async function loadRowsUnder(db, level, id) {
  const rows = await programRepository.getSyncIdentitiesUnder(db, level, id);

  return indexEntries(
    rows.filter((row) => !seemsFromAnotherWorkout(row)).map((row) => ({
      tableName: TABLE_NAMES[row.level],
      cloudId: normalizeOptionalInteger(row.cloud_id, null),
      syncId: normalizeSyncId(row.sync_id),
    }))
  );
}
