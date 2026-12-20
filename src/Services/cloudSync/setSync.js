// Cloud sync for Set: queued deletes, dirty upload, reconcile, and the
// entry points. It syncs its parent first, so the parent row exists in the
// cloud before a child points at it.
import { supabase } from "@database/supaBaseClient";
import { programRepository, weightliftingRepository } from "@repository";
import { withTransaction } from "@services/shared";
import { startBackgroundSync } from "@services/syncScheduler";
import { notifyWorkoutDataChanged } from "@utils/workoutDataEvents";
import { hasSetDecimals, resolveCloudSetDecimals } from "@utils/setDecimals";
import { withKnownRestCounted } from "@utils/restCountUp";
import {
  chunkIds,
  findExercisesMissingSets,
  findWorkoutsMissingExercises,
} from "@utils/strengthBackfill";
import {
  normalizeDeletedAt,
  normalizeSyncId,
  normalizeSyncVersion,
} from "@utils/syncUtils";
import {
  SET_CLOUD_SYNC_SELECT,
  SET_CLOUD_TABLE,
  ackCloudDeletionCascade,
  applyQueuedCloudDelete,
  areComparableSetsEqual,
  buildCloudSetPayload,
  claimCloudWatchers,
  createPendingDeleteIndex,
  compareEntitySyncVersions,
  createParentCloudIdCache,
  ensureExerciseInstanceCloudIdentity,
  getAuthenticatedUserId,
  getComparableSetSnapshot,
  isCloudSnapshotDeleted,
  normalizeOptionalInteger,
  parseCloudExerciseInstanceId,
  parseCloudSetId,
  probeSetDecimalColumns,
  resolveCloudDeleteRequestedAt,
  resolveSetCloudLocalId,
  resolveSideBySideCloudId,
  restCountedColumn,
  setDecimalColumns,
  shouldKeepLocalEntityForCloudTombstone,
  syncDirtyLocalRowToCloud,
} from "./cloudSyncShared";
import {
  reconcileExerciseInstancesFromCloud,
  syncExerciseInstancesWithCloud,
} from "./exerciseInstanceSync";

export async function processQueuedSetDeletes(db, userId) {
  const queuedDeletes = await weightliftingRepository.getQueuedSetDeletes(db);
  let deletedCount = 0;

  for (const queuedDelete of queuedDeletes) {
    const wasDeletedNow = await applyQueuedCloudDelete({
      tableName: SET_CLOUD_TABLE,
      selectColumns: SET_CLOUD_SYNC_SELECT,
      userId,
      cloudId: parseCloudSetId(queuedDelete.cloud_set_id),
      syncId: normalizeSyncId(queuedDelete.sync_id),
      legacyLocalId: normalizeOptionalInteger(
        queuedDelete.remote_local_set_id,
        null
      ),
      legacyLocalIdColumn: "local_set_id",
      deletedAt: normalizeDeletedAt(queuedDelete.deleted_at),
      syncVersion: normalizeSyncVersion(queuedDelete.sync_version, 0),
    });

    await weightliftingRepository.deleteQueuedSetDelete(
      db,
      queuedDelete.set_sync_delete_id
    );
    deletedCount += wasDeletedNow ? 1 : 0;
  }

  return deletedCount;
}

export async function uploadDirtySets(
  db,
  userId,
  { allowParentRepair = true } = {}
) {
  const [localSets, localExercises] = await Promise.all([
    weightliftingRepository.getSetsForCloudSync(db, { dirtyOnly: true }),
    weightliftingRepository.getExercisesForCloudSync(db),
  ]);
  const localExercisesById = new Map(
    localExercises.map((exercise) => [exercise.exercise_instance_id, exercise])
  );
  const resolveParentExerciseCloudId = createParentCloudIdCache(
    ensureExerciseInstanceCloudIdentity
  );
  let uploadedCount = 0;
  let requiresExerciseRepair = false;

  for (const localSet of localSets) {
    if (Number(localSet.needs_sync) !== 1) {
      continue;
    }

    const parentExercise = localExercisesById.get(localSet.exercise_instance_id);
    const parentExerciseCloudId = await resolveParentExerciseCloudId(
      db,
      userId,
      parentExercise,
      localSet.exercise_instance_id
    );

    if (parentExerciseCloudId === null) {
      requiresExerciseRepair = true;
      continue;
    }

    const payload = buildCloudSetPayload(localSet, userId, parentExerciseCloudId);

    if (payload.local_set_id === null) {
      continue;
    }

    // Built inside the request, so a retry against an integer column (before
    // 20261003090000_a-set-keeps-its-decimals.sql) sends the weight and RPE
    // cut to whole numbers, as every upload did before - and so does every
    // upload after it this session. The phone keeps its own 102.5. The outer
    // handle does the same for a cloud without `rest_counted`; each only
    // answers to its own error (22P02, and 42703/PGRST204 naming the column).
    const syncResult = await restCountedColumn.withFallback(() =>
      setDecimalColumns.withFallback(() =>
        syncDirtyLocalRowToCloud({
          tableName: SET_CLOUD_TABLE,
          selectColumns: restCountedColumn.selectColumns(SET_CLOUD_SYNC_SELECT),
          userId,
          localEntity: localSet,
          payload: restCountedColumn.sendablePayload(
            setDecimalColumns.sendablePayload(payload)
          ),
          cloudId: parseCloudSetId(
            resolveSideBySideCloudId(localSet, "cloud_set_id")
          ),
          syncId: normalizeSyncId(localSet.sync_id),
          legacyLocalId: payload.local_set_id,
          legacyLocalIdColumn: "local_set_id",
        })
      )
    );

    setDecimalColumns.learnFrom([syncResult.cloudRecord]);

    if (!syncResult.uploaded) {
      continue;
    }

    const cloudSetId = parseCloudSetId(syncResult.cloudRecord?.id);

    if (cloudSetId === null) {
      throw new Error("Could not resolve cloud set id after sync.");
    }

    const remoteLocalSetId =
      resolveSetCloudLocalId(syncResult.cloudRecord) ?? payload.local_set_id;

    await weightliftingRepository.markSetSynced(db, {
      setId: localSet.sets_id,
      expectedSyncVersion: localSet.sync_version,
      cloudSetId,
      remoteLocalSetId,
      syncId: normalizeSyncId(syncResult.cloudRecord?.sync_id),
      syncVersion: normalizeSyncVersion(syncResult.cloudRecord?.sync_version, 0),
      deletedAt: normalizeDeletedAt(syncResult.cloudRecord?.deleted_at),
    });
    uploadedCount += 1;
  }

  if (requiresExerciseRepair && allowParentRepair) {
    await syncExerciseInstancesWithCloud(db);
    uploadedCount += await uploadDirtySets(db, userId, {
      allowParentRepair: false,
    });
  }

  return uploadedCount;
}

// Every set of the user, or with `cloudExerciseIds` only the sets of those
// exercises, fifty exercises a request.
async function fetchCloudSets(userId, cloudExerciseIds) {
  return restCountedColumn.withFallback(async () => {
    const chunks = cloudExerciseIds ? chunkIds(cloudExerciseIds) : [null];
    const rows = [];

    for (const chunk of chunks) {
      let query = supabase
        .from(SET_CLOUD_TABLE)
        .select(restCountedColumn.selectColumns(SET_CLOUD_SYNC_SELECT))
        .eq("user_id", userId);

      if (chunk) {
        query = query.in("cloud_exercise_instance_id", chunk);
      }

      const { data, error } = await query
        .order("cloud_exercise_instance_id", { ascending: true })
        .order("id", { ascending: true });

      if (error) {
        throw error;
      }

      rows.push(...(data ?? []));
    }

    return rows;
  });
}

// Exported for scripts/test-set-decimals.js, which runs it against an
// in-memory cloud; the app reaches it through syncSetsWithCloud and
// pullMissingStrengthDataFromCloud. Only the cloud rows it fetched are looked
// at, so a pass over some exercises leaves every other set alone.
export async function reconcileSetsFromCloud(
  db,
  userId,
  { cloudExerciseIds = null } = {}
) {
  const cloudSets = await fetchCloudSets(userId, cloudExerciseIds);

  await claimCloudWatchers({
    userId,
    tableName: SET_CLOUD_TABLE,
    cloudRecords: cloudSets,
  });

  setDecimalColumns.learnFrom(cloudSets);

  const [localSets, localExercises] = await Promise.all([
    weightliftingRepository.getSetsForCloudSync(db),
    weightliftingRepository.getExercisesForCloudSync(db),
  ]);

  // What a cloud 102 against the phone's 102.5 means depends on whether the
  // column can hold 102.5 (resolveCloudSetDecimals). Asked once a session, and
  // only by a phone that has decimals to lose; outside the transaction below,
  // because it is a request.
  if (
    setDecimalColumns.cloudKeepsDecimals() === null &&
    localSets.some(hasSetDecimals)
  ) {
    await setDecimalColumns.resolve(() => probeSetDecimalColumns(userId));
  }

  const localExercisesByCloudId = new Map();
  const localSetsByCloudId = new Map();
  const localSetsBySyncId = new Map();
  const localSetsByRemoteLocalId = new Map();
  const localSetsByLocalId = new Map();

  for (const localExercise of localExercises) {
    const cloudExerciseInstanceId = parseCloudExerciseInstanceId(
      resolveSideBySideCloudId(localExercise, "cloud_exercise_instance_id")
    );

    if (cloudExerciseInstanceId !== null) {
      localExercisesByCloudId.set(cloudExerciseInstanceId, localExercise);
    }
  }

  for (const localSet of localSets) {
    const cloudSetId = parseCloudSetId(
      resolveSideBySideCloudId(localSet, "cloud_set_id")
    );
    const syncId = normalizeSyncId(localSet.sync_id);
    const remoteLocalSetId = resolveSetCloudLocalId(localSet);

    if (cloudSetId !== null) {
      localSetsByCloudId.set(cloudSetId, localSet);
    }

    if (syncId) {
      localSetsBySyncId.set(syncId, localSet);
    }

    if (remoteLocalSetId !== null) {
      localSetsByRemoteLocalId.set(remoteLocalSetId, localSet);
    }

    localSetsByLocalId.set(localSet.sets_id, localSet);
  }

  let downloadedCount = 0;
  const pendingDeletionAcks = [];

  await withTransaction(db, async () => {
    // Read inside the transaction, for the same reason the exercises are:
    // a delete that lands mid-pass must not be undone by a stale snapshot.
    const pendingDeletes = createPendingDeleteIndex(
      await weightliftingRepository.getQueuedSetDeletes(db),
      { cloudIdColumn: "cloud_set_id", localIdColumn: "remote_local_set_id" }
    );

    for (const cloudSet of cloudSets ?? []) {
      const cloudSetId = parseCloudSetId(cloudSet.id);
      const cloudSyncId = normalizeSyncId(cloudSet.sync_id);
      const localSetId = normalizeOptionalInteger(cloudSet.local_set_id, null);
      const cloudExerciseInstanceId = normalizeOptionalInteger(
        cloudSet.cloud_exercise_instance_id,
        null
      );
      const parentExercise = localExercisesByCloudId.get(cloudExerciseInstanceId);
      // Reassigned below for a set the phone already has, when the cloud only
      // holds its weight or RPE cut off.
      let comparableCloudSet = getComparableSetSnapshot(cloudSet);

      if (
        cloudSetId === null ||
        cloudExerciseInstanceId === null ||
        !parentExercise
      ) {
        continue;
      }

      if (
        pendingDeletes.has({
          cloudId: cloudSetId,
          syncId: cloudSyncId,
          localId: localSetId,
        })
      ) {
        continue;
      }

      const localSet =
        localSetsByCloudId.get(cloudSetId) ??
        localSetsBySyncId.get(cloudSyncId) ??
        localSetsByRemoteLocalId.get(localSetId) ??
        localSetsByLocalId.get(localSetId) ??
        null;

      // A cloud row that does not say whether its rest was counted keeps the
      // phone's flag (withKnownRestCounted).
      comparableCloudSet = getComparableSetSnapshot(
        withKnownRestCounted(cloudSet, localSet)
      );

      if (isCloudSnapshotDeleted(cloudSet)) {
        pendingDeletionAcks.push({
          userId,
          tableName: SET_CLOUD_TABLE,
          cloudId: cloudSetId,
          deleteRequestedAt: resolveCloudDeleteRequestedAt(cloudSet),
        });

        if (localSet) {
          if (shouldKeepLocalEntityForCloudTombstone(localSet, cloudSet)) {
            continue;
          }

          await weightliftingRepository.deleteSetById(db, localSet.sets_id);
          downloadedCount += 1;
        }

        continue;
      }

      if (!localSet) {
        const result = await weightliftingRepository.createSetFromCloud(db, {
          cloudSetId,
          remoteLocalSetId: localSetId,
          syncId: cloudSyncId,
          syncVersion: normalizeSyncVersion(cloudSet.sync_version, 0),
          deletedAt: normalizeDeletedAt(cloudSet.deleted_at),
          exerciseId: parentExercise.exercise_instance_id,
          setNumber: comparableCloudSet.set_number,
          personalRecord: comparableCloudSet.personal_record,
          pause: comparableCloudSet.pause,
          rpe: comparableCloudSet.rpe,
          weight: comparableCloudSet.weight,
          rmPercentage: comparableCloudSet.rm_percentage,
          reps: comparableCloudSet.reps,
          done: comparableCloudSet.done,
          failed: comparableCloudSet.failed,
          amrap: comparableCloudSet.amrap,
          setType: comparableCloudSet.set_type,
          amrapTarget: comparableCloudSet.amrap_target,
          note: comparableCloudSet.note,
          restCounted: comparableCloudSet.rest_counted,
        });

        const createdSet = {
          sets_id: result.lastInsertRowId,
          cloud_set_id: cloudSetId,
          remote_local_set_id: localSetId,
          sync_id: cloudSyncId,
          sync_version: normalizeSyncVersion(cloudSet.sync_version, 0),
          deleted_at: normalizeDeletedAt(cloudSet.deleted_at),
          exercise_instance_id: parentExercise.exercise_instance_id,
          ...comparableCloudSet,
          needs_sync: 0,
        };

        localSetsByCloudId.set(cloudSetId, createdSet);
        if (cloudSyncId) {
          localSetsBySyncId.set(cloudSyncId, createdSet);
        }
        localSetsByRemoteLocalId.set(localSetId, createdSet);
        localSetsByLocalId.set(createdSet.sets_id, createdSet);
        downloadedCount += 1;
        continue;
      }

      const comparableLocalSet = getComparableSetSnapshot({
        ...localSet,
        cloud_exercise_instance_id: parseCloudExerciseInstanceId(
          resolveSideBySideCloudId(
            parentExercise,
            "cloud_exercise_instance_id"
          )
        ),
      });
      const versionOrder = compareEntitySyncVersions(localSet, cloudSet);

      // 102 in the cloud against 102.5 here is the integer column's cut, not
      // a change: compared and written with the phone's decimals, or the pull
      // would overwrite 102.5 with 102 on every sync. Once the column keeps
      // decimals, such a set is sent up again (reupload), once.
      const decimals = resolveCloudSetDecimals({
        localSnapshot: comparableLocalSet,
        cloudSnapshot: comparableCloudSet,
        cloudKeepsDecimals: setDecimalColumns.cloudKeepsDecimals(),
        versionOrder,
      });
      comparableCloudSet = decimals.cloudSnapshot;

      if (Number(localSet.needs_sync) === 1) {
        if (versionOrder < 0) {
          const applied = await weightliftingRepository.updateSetFromCloud(db, {
            setId: localSet.sets_id,
            expectedSyncVersion: localSet.sync_version,
            cloudSetId,
            remoteLocalSetId: localSetId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudSet.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudSet.deleted_at),
            exerciseId: parentExercise.exercise_instance_id,
            setNumber: comparableCloudSet.set_number,
            personalRecord: comparableCloudSet.personal_record,
            pause: comparableCloudSet.pause,
            rpe: comparableCloudSet.rpe,
            weight: comparableCloudSet.weight,
            rmPercentage: comparableCloudSet.rm_percentage,
            reps: comparableCloudSet.reps,
            done: comparableCloudSet.done,
            failed: comparableCloudSet.failed,
            amrap: comparableCloudSet.amrap,
            setType: comparableCloudSet.set_type,
            amrapTarget: comparableCloudSet.amrap_target,
            note: comparableCloudSet.note,
            restCounted: comparableCloudSet.rest_counted,
          });
          downloadedCount += applied ? 1 : 0;
        } else if (
          // Not when the two are equal only because the cloud's cut-off copy
          // was read with our decimals: this edit still has to go up.
          !decimals.reupload &&
          areComparableSetsEqual(comparableLocalSet, comparableCloudSet)
        ) {
          await weightliftingRepository.markSetSynced(db, {
            setId: localSet.sets_id,
            expectedSyncVersion: localSet.sync_version,
            cloudSetId,
            remoteLocalSetId: localSetId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudSet.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudSet.deleted_at),
          });
        } else if (
          resolveSideBySideCloudId(localSet, "cloud_set_id") === null ||
          resolveSetCloudLocalId(localSet) !== localSetId ||
          normalizeSyncId(localSet.sync_id) !== cloudSyncId
        ) {
          await weightliftingRepository.updateSetCloudIdentity(db, {
            setId: localSet.sets_id,
            cloudSetId,
            remoteLocalSetId: localSetId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudSet.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudSet.deleted_at),
          });
        }
        continue;
      }

      if (areComparableSetsEqual(comparableLocalSet, comparableCloudSet)) {
        if (
          resolveSideBySideCloudId(localSet, "cloud_set_id") === null ||
          resolveSetCloudLocalId(localSet) !== localSetId ||
          normalizeSyncId(localSet.sync_id) !== cloudSyncId ||
          normalizeSyncVersion(localSet.sync_version, 0) !==
            normalizeSyncVersion(cloudSet.sync_version, 0) ||
          normalizeDeletedAt(localSet.deleted_at) !==
            normalizeDeletedAt(cloudSet.deleted_at)
        ) {
          await weightliftingRepository.markSetSynced(db, {
            setId: localSet.sets_id,
            expectedSyncVersion: localSet.sync_version,
            cloudSetId,
            remoteLocalSetId: localSetId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudSet.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudSet.deleted_at),
          });
        }

        if (decimals.reupload) {
          // The column keeps decimals now, and holds this set cut off from an
          // upload before it did. The same edit goes up again, with them; once
          // it is there the two sides are equal and this does not come back.
          await weightliftingRepository.markSetForUpload(db, {
            setId: localSet.sets_id,
          });
        }
        continue;
      }

      const applied = await weightliftingRepository.updateSetFromCloud(db, {
        setId: localSet.sets_id,
        expectedSyncVersion: localSet.sync_version,
        cloudSetId,
        remoteLocalSetId: localSetId,
        syncId: cloudSyncId,
        syncVersion: normalizeSyncVersion(cloudSet.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudSet.deleted_at),
        exerciseId: parentExercise.exercise_instance_id,
        setNumber: comparableCloudSet.set_number,
        personalRecord: comparableCloudSet.personal_record,
        pause: comparableCloudSet.pause,
        rpe: comparableCloudSet.rpe,
        weight: comparableCloudSet.weight,
        rmPercentage: comparableCloudSet.rm_percentage,
        reps: comparableCloudSet.reps,
        done: comparableCloudSet.done,
        failed: comparableCloudSet.failed,
        amrap: comparableCloudSet.amrap,
        setType: comparableCloudSet.set_type,
        amrapTarget: comparableCloudSet.amrap_target,
        note: comparableCloudSet.note,
        restCounted: comparableCloudSet.rest_counted,
      });

      if (!applied) {
        // The user wrote to it since it was read, and that write goes up.
        continue;
      }

      const updatedSet = {
        ...localSet,
        cloud_set_id: cloudSetId,
        remote_local_set_id: localSetId,
        sync_id: cloudSyncId,
        sync_version: normalizeSyncVersion(cloudSet.sync_version, 0),
        deleted_at: normalizeDeletedAt(cloudSet.deleted_at),
        exercise_instance_id: parentExercise.exercise_instance_id,
        ...comparableCloudSet,
        needs_sync: 0,
      };

      localSetsByCloudId.set(cloudSetId, updatedSet);
      if (cloudSyncId) {
        localSetsBySyncId.set(cloudSyncId, updatedSet);
      }
      localSetsByRemoteLocalId.set(localSetId, updatedSet);
      localSetsByLocalId.set(localSet.sets_id, updatedSet);
      downloadedCount += 1;
    }
  });

  for (const deletionAck of pendingDeletionAcks) {
    await ackCloudDeletionCascade(deletionAck);
  }

  return downloadedCount;
}

async function syncSetsWithCloudInternal(db) {
  try {
    await syncExerciseInstancesWithCloud(db);
  } catch (error) {
    throw new Error(
      `Set sync prerequisite failed while syncing exercises: ${error?.message ?? error}`
    );
  }

  const userId = await getAuthenticatedUserId();

  if (!userId) {
    return {
      changed: false,
      deletedCount: 0,
      downloadedCount: 0,
      uploadedCount: 0,
    };
  }

  let deletedCount = 0;
  let initialDownloadedCount = 0;
  let uploadedCount = 0;
  let finalDownloadedCount = 0;

  try {
    deletedCount = await processQueuedSetDeletes(db, userId);
  } catch (error) {
    throw new Error(
      `Set sync failed while applying queued deletes: ${error?.message ?? error}`
    );
  }

  try {
    initialDownloadedCount = await reconcileSetsFromCloud(db, userId);
  } catch (error) {
    throw new Error(
      `Set sync failed while downloading cloud sets: ${error?.message ?? error}`
    );
  }

  try {
    uploadedCount = await uploadDirtySets(db, userId);
  } catch (error) {
    throw new Error(
      `Set sync failed while uploading local sets: ${error?.message ?? error}`
    );
  }

  try {
    // Only worth a second pass when the first pass had something to push. This
    // download exists to collect the ids the cloud assigned to rows we just
    // sent; with nothing sent, it fetches the entire table to learn nothing -
    // and for sets that is the largest table the user has.
    if (uploadedCount > 0 || deletedCount > 0) {
      finalDownloadedCount = await reconcileSetsFromCloud(db, userId);
    }
  } catch (error) {
    throw new Error(
      `Set sync failed while reconciling cloud sets: ${error?.message ?? error}`
    );
  }
  const downloadedCount = initialDownloadedCount + finalDownloadedCount;

  return {
    changed: deletedCount > 0 || uploadedCount > 0 || downloadedCount > 0,
    deletedCount,
    downloadedCount,
    uploadedCount,
  };
}

export function syncSetsInBackground(db) {
  notifyWorkoutDataChanged("sets");
  startBackgroundSync(
    async () => {
      await syncSetsWithCloud(db);
    },
    "Set cloud sync failed:"
  );
}

export async function syncSetsWithCloud(db) {
  return syncSetsWithCloudInternal(db);
}

// What pullMissingStrengthDataFromCloud has asked the cloud about in this app
// session, by cloud id and version, for each open database. A workout that is
// empty in the cloud as well is asked about once, and again only when its row
// changes or the app starts again.
const askedForStrengthDataByDatabase = new WeakMap();

function askedForStrengthDataIn(db) {
  let asked = askedForStrengthDataByDatabase.get(db);

  if (!asked) {
    asked = new Set();
    askedForStrengthDataByDatabase.set(db, asked);
  }

  return asked;
}

/**
 * The exercises and sets of the strength workouts that came down without
 * them. WorkoutTypeInstanceSync runs it after every workout pull.
 *
 * The workout pull brings the rows down on every launch, and nothing mounted
 * pulls what is under them: the exercises came only when the workout was
 * opened, or as a side effect of a write on this phone. So a phone that only
 * looks - a second phone, a new install - held finished workouts with nothing
 * in them, and Home, statistics and records read them as empty.
 *
 * Asks only for those workouts, and then only for the exercises still missing
 * their sets, through the same reconciles the full sync runs. It uploads no
 * row of the phone's: the only writes are the reconciles' own bookkeeping
 * (watchers, deletion acks).
 */
export async function pullMissingStrengthDataFromCloud(db) {
  const userId = await getAuthenticatedUserId();

  if (!userId) {
    return { downloadedCount: 0 };
  }

  const asked = askedForStrengthDataIn(db);
  let downloadedCount = 0;
  const [workouts, exercises] = await Promise.all([
    programRepository.getWorkoutsForCloudSync(db),
    weightliftingRepository.getExercisesForCloudSync(db),
  ]);
  const emptyWorkouts = findWorkoutsMissingExercises({
    workouts,
    exercises,
    asked,
  });

  if (emptyWorkouts.length > 0) {
    downloadedCount += await reconcileExerciseInstancesFromCloud(db, userId, {
      cloudWorkoutIds: emptyWorkouts.map((workout) => workout.cloudId),
    });
    emptyWorkouts.forEach((workout) => asked.add(workout.key));
  }

  // Read again: the exercises that just came down have no sets yet.
  const [exercisesNow, exerciseIdsWithSets] = await Promise.all([
    weightliftingRepository.getExercisesForCloudSync(db),
    weightliftingRepository.getExerciseIdsWithSets(db),
  ]);
  const exercisesWithoutSets = findExercisesMissingSets({
    exercises: exercisesNow,
    exerciseIdsWithSets: new Set(exerciseIdsWithSets),
    asked,
  });

  if (exercisesWithoutSets.length > 0) {
    downloadedCount += await reconcileSetsFromCloud(db, userId, {
      cloudExerciseIds: exercisesWithoutSets.map((exercise) => exercise.cloudId),
    });
    exercisesWithoutSets.forEach((exercise) =>
      asked.add(exercise.key)
    );
  }

  return { downloadedCount };
}
