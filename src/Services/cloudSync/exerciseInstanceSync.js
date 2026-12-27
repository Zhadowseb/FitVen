// Cloud sync for ExerciseInstance: queued deletes, dirty upload, reconcile, and the
// entry points. It syncs its parent first, so the parent row exists in the
// cloud before a child points at it.
import { supabase } from "@database/supaBaseClient";
import {
  programRepository,
  weightliftingRepository,
} from "@repository";
import { withTransaction } from "@services/shared";
import { startBackgroundSync } from "@services/syncScheduler";
import { notifyWorkoutDataChanged } from "@utils/workoutDataEvents";
import {
  createWeightModeCloudColumn,
  normalizeInstanceWeightMode,
} from "@utils/weightMode";
import {
  isConfirmedCloudDelete,
  normalizeDeletedAt,
  normalizeSyncId,
  normalizeSyncVersion,
} from "@utils/syncUtils";
import {
  EXERCISE_INSTANCE_CLOUD_SYNC_SELECT,
  EXERCISE_INSTANCE_CLOUD_TABLE,
  WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
  ackCloudDeletionCascade,
  applyQueuedCloudDelete,
  areComparableExerciseInstancesEqual,
  buildCloudExerciseInstancePayload,
  claimCloudWatchers,
  createPendingDeleteIndex,
  compareEntitySyncVersions,
  createParentCloudIdCache,
  ensureWorkoutTypeInstanceCloudIdentity,
  findForeignParentIds,
  getComparableExerciseInstanceSnapshot,
  isCloudSnapshotDeleted,
  isLeftoverCloudDelete,
  normalizeOptionalInteger,
  parseCloudExerciseInstanceId,
  parseCloudWorkoutTypeInstanceId,
  resolveExerciseInstanceCloudLocalId,
  resolveSideBySideCloudId,
  serializeExerciseVisibleColumns,
  shouldKeepLocalEntityForCloudTombstone,
  syncDirtyLocalRowToCloud,
} from "./cloudSyncShared";
import { getAuthenticatedUserId } from "./syncUser";
import {
  acceptNumberMatch,
  clearInheritedMark,
  loadRowsToMatch,
  settleParent,
} from "./takenCloudRows";
import { loadQueuedDeletes, loadRowsUnder } from "./ownDeletes";
import { syncWorkoutTypeInstancesWithCloud } from "./workoutTypeInstanceSync";

// `weight_mode` (4d) is the one column here the app may reach before the cloud
// has it: it comes with 20261002090000_weight-mode-per-instance.sql, and a
// select or payload naming a missing column fails the request - every
// exercise would stop syncing, not just the mode. So the reconcile's read and
// the upload go through this handle, which names the column until the cloud
// says it is missing and then syncs without it for the rest of the session.
// The same pattern as started_from on workouts. The queued deletes never name
// it and do not need to.
const weightModeColumn = createWeightModeCloudColumn({
  onMissing: () =>
    console.info(
      "exercise_instance.weight_mode is missing in the cloud; exercises sync without it until the app restarts."
    ),
});

// A cloud row that does not say how its weights are written - no column yet,
// or an older app wrote it - says nothing about it: the phone's own value
// stands, so that alone is never a difference to download.
function withKnownWeightMode(cloudExercise, localExercise) {
  if (normalizeInstanceWeightMode(cloudExercise?.weight_mode) !== null) {
    return cloudExercise;
  }

  return {
    ...cloudExercise,
    weight_mode: normalizeInstanceWeightMode(localExercise?.weight_mode),
  };
}

export async function processQueuedExerciseInstanceDeletes(db, userId) {
  const queuedDeletes =
    await weightliftingRepository.getQueuedExerciseInstanceDeletes(db);
  const ownDeletes = queuedDeletes.length ? await loadQueuedDeletes(db) : null;
  let deletedCount = 0;

  for (const queuedDelete of queuedDeletes) {
    const wasDeletedNow = await applyQueuedCloudDelete({
      tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
      selectColumns: EXERCISE_INSTANCE_CLOUD_SYNC_SELECT,
      userId,
      cloudId: parseCloudExerciseInstanceId(
        queuedDelete.cloud_exercise_instance_id
      ),
      syncId: normalizeSyncId(queuedDelete.sync_id),
      ownDeletes,
      deletedAt: normalizeDeletedAt(queuedDelete.deleted_at),
      syncVersion: normalizeSyncVersion(queuedDelete.sync_version, 0),
    });

    await weightliftingRepository.deleteQueuedExerciseInstanceDelete(
      db,
      queuedDelete.exercise_instance_sync_delete_id
    );
    deletedCount += wasDeletedNow ? 1 : 0;
  }

  return deletedCount;
}

// The cloud's exercise_instance.exercise_name is a foreign key to the
// catalogue, and answers 23503 for a name that is not in it - a custom
// exercise, or one this phone has and the catalogue has not yet.
export function isUnknownExerciseNameError(error) {
  const text = `${error?.message ?? ""} ${error?.details ?? ""}`;

  return (
    String(error?.code ?? "") === "23503" &&
    /exercise_name_fkey|table "Exercise"/i.test(text)
  );
}

export async function uploadDirtyExerciseInstances(
  db,
  userId,
  { allowParentRepair = true } = {}
) {
  const [localExercises, localWorkouts] = await Promise.all([
    weightliftingRepository.getExercisesForCloudSync(db, { dirtyOnly: true }),
    programRepository.getWorkoutsForCloudSync(db),
  ]);
  const localWorkoutsById = new Map(
    localWorkouts.map((workout) => [workout.workout_id, workout])
  );
  const resolveParentWorkoutCloudId = createParentCloudIdCache(
    ensureWorkoutTypeInstanceCloudIdentity
  );
  let uploadedCount = 0;
  let requiresWorkoutRepair = false;
  // Names the catalogue refused in this pass. One such row used to throw out
  // of this loop, so nothing after it - the rest of the exercises, and every
  // set, of this workout and every later one - was uploaded, and the cloud
  // went on holding workouts with nothing in them. Now the exercise stays on
  // the phone, marked for the next pass, and the others go up.
  const refusedExerciseNames = new Set();

  for (const localExercise of localExercises) {
    if (Number(localExercise.needs_sync) !== 1) {
      continue;
    }

    const parentWorkout = localWorkoutsById.get(
      localExercise.workout_type_instance_id
    );
    const parentWorkoutCloudId = await resolveParentWorkoutCloudId(
      db,
      userId,
      parentWorkout,
      localExercise.workout_type_instance_id
    );

    if (parentWorkoutCloudId === null) {
      requiresWorkoutRepair = true;
      continue;
    }

    const payload = buildCloudExerciseInstancePayload(
      localExercise,
      userId,
      parentWorkoutCloudId
    );

    if (
      payload.local_exercise_instance_id === null ||
      !payload.exercise_name
    ) {
      continue;
    }

    const nameKey = String(payload.exercise_name).trim().toLowerCase();

    if (refusedExerciseNames.has(nameKey)) {
      continue;
    }

    // Built inside the request so a retry without weight_mode rebuilds both.
    let syncResult;

    try {
      syncResult = await weightModeColumn.withFallback(() =>
        syncDirtyLocalRowToCloud({
          db,
          tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
          selectColumns: weightModeColumn.selectColumns(
            EXERCISE_INSTANCE_CLOUD_SYNC_SELECT
          ),
          userId,
          localEntity: localExercise,
          payload: weightModeColumn.sendablePayload(payload),
          cloudId: parseCloudExerciseInstanceId(
            resolveSideBySideCloudId(localExercise, "cloud_exercise_instance_id")
          ),
          syncId: normalizeSyncId(localExercise.sync_id),
          legacyLocalId: payload.local_exercise_instance_id,
          legacyLocalIdColumn: "local_exercise_instance_id",
        })
      );
    } catch (error) {
      if (!isUnknownExerciseNameError(error)) {
        throw error;
      }

      refusedExerciseNames.add(nameKey);
      console.warn(
        `"${payload.exercise_name}" is not in the cloud's exercise catalogue, so it and its sets stay on this phone for now.`
      );
      continue;
    }

    if (!syncResult.uploaded) {
      continue;
    }

    const cloudExerciseInstanceId = parseCloudExerciseInstanceId(
      syncResult.cloudRecord?.id
    );

    if (cloudExerciseInstanceId === null) {
      throw new Error(
        "Could not resolve cloud exercise instance id after sync."
      );
    }

    const remoteLocalExerciseInstanceId =
      resolveExerciseInstanceCloudLocalId(syncResult.cloudRecord) ??
      payload.local_exercise_instance_id;

    await weightliftingRepository.markExerciseSynced(db, {
      exerciseId: localExercise.exercise_instance_id,
      expectedSyncVersion: localExercise.sync_version,
      cloudExerciseInstanceId,
      remoteLocalExerciseInstanceId,
      syncId: normalizeSyncId(syncResult.cloudRecord?.sync_id),
      syncVersion: normalizeSyncVersion(syncResult.cloudRecord?.sync_version, 0),
      deletedAt: normalizeDeletedAt(syncResult.cloudRecord?.deleted_at),
    });
    uploadedCount += 1;
  }

  if (requiresWorkoutRepair && allowParentRepair) {
    await syncWorkoutTypeInstancesWithCloud(db);
    uploadedCount += await uploadDirtyExerciseInstances(db, userId, {
      allowParentRepair: false,
    });
  }

  return uploadedCount;
}

async function reconcileExerciseInstancesFromCloud(db, userId) {
  const cloudExercises = await weightModeColumn.withFallback(async () => {
    const { data, error } = await supabase
      .from(EXERCISE_INSTANCE_CLOUD_TABLE)
      .select(weightModeColumn.selectColumns(EXERCISE_INSTANCE_CLOUD_SYNC_SELECT))
      .eq("user_id", userId)
      .order("cloud_workout_type_instance_id", { ascending: true })
      .order("exercise_order", { ascending: true })
      .order("id", { ascending: true });

    if (error) {
      throw error;
    }

    return data;
  });

  const watchedIds = await claimCloudWatchers({
    userId,
    tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
    cloudRecords: cloudExercises,
  });

  const [localExercises, localWorkouts] = await Promise.all([
    loadRowsToMatch(db, {
      tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
      userId,
      cloudRows: cloudExercises,
      load: () => weightliftingRepository.getExercisesForCloudSync(db),
    }),
    programRepository.getWorkoutsForCloudSync(db),
  ]);
  const localWorkoutsById = new Map();
  const localWorkoutsByCloudId = new Map();
  const localExercisesByCloudId = new Map();
  const localExercisesBySyncId = new Map();
  const localExercisesByRemoteLocalId = new Map();
  const localExercisesByLocalId = new Map();

  for (const localWorkout of localWorkouts) {
    const cloudWorkoutTypeInstanceId = parseCloudWorkoutTypeInstanceId(
      resolveSideBySideCloudId(
        localWorkout,
        "cloud_workout_type_instance_id"
      )
    );

    localWorkoutsById.set(Number(localWorkout.workout_id), localWorkout);
    if (cloudWorkoutTypeInstanceId !== null) {
      localWorkoutsByCloudId.set(cloudWorkoutTypeInstanceId, localWorkout);
    }
  }

  for (const localExercise of localExercises) {
    const cloudExerciseInstanceId = parseCloudExerciseInstanceId(
      resolveSideBySideCloudId(localExercise, "cloud_exercise_instance_id")
    );
    const syncId = normalizeSyncId(localExercise.sync_id);
    const remoteLocalExerciseInstanceId =
      resolveExerciseInstanceCloudLocalId(localExercise);

    if (cloudExerciseInstanceId !== null) {
      localExercisesByCloudId.set(cloudExerciseInstanceId, localExercise);
    }

    if (syncId) {
      localExercisesBySyncId.set(syncId, localExercise);
    }

    if (remoteLocalExerciseInstanceId !== null) {
      localExercisesByRemoteLocalId.set(
        remoteLocalExerciseInstanceId,
        localExercise
      );
    }

    localExercisesByLocalId.set(
      localExercise.exercise_instance_id,
      localExercise
    );
  }

  const foreignWorkoutIds = await findForeignParentIds({
    tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
    userId,
    childRows: (cloudExercises ?? []).filter(
      (row) =>
        !localExercisesBySyncId.has(normalizeSyncId(row.sync_id)) &&
        !localExercisesByCloudId.has(parseCloudExerciseInstanceId(row.id))
    ),
    localParents: localWorkoutsByCloudId,
  });
  let downloadedCount = 0;
  const pendingDeletionAcks = [];

  await withTransaction(db, async () => {
    // Read inside the transaction: this pass fetched its cloud rows before
    // the user's delete, and without a fresh read it would put the row back.
    const pendingDeletes = createPendingDeleteIndex(
      await weightliftingRepository.getQueuedExerciseInstanceDeletes(db),
      {
        cloudIdColumn: "cloud_exercise_instance_id",
        localIdColumn: "remote_local_exercise_instance_id",
      }
    );

    for (const cloudRow of cloudExercises ?? []) {
      const cloudExerciseInstanceId = parseCloudExerciseInstanceId(
        cloudRow.id
      );
      const cloudSyncId = normalizeSyncId(cloudRow.sync_id);
      const localExerciseInstanceId = normalizeOptionalInteger(
        cloudRow.local_exercise_instance_id,
        null
      );
      const cloudWorkoutTypeInstanceId = normalizeOptionalInteger(
        cloudRow.cloud_workout_type_instance_id,
        null
      );
      const workoutForCloudId = localWorkoutsByCloudId.get(
        cloudWorkoutTypeInstanceId
      );

      // This phone's own row was deleted. That holds wherever the row lies in
      // the cloud: its parent may have moved to another cloud row since.
      const isOwnDelete =
        isConfirmedCloudDelete(cloudRow) && localExercisesBySyncId.has(cloudSyncId);

      // Deleted, and gone from here with its parent: only let go of it.
      if (
        !workoutForCloudId &&
        isLeftoverCloudDelete({
          cloudRow,
          watchedIds,
          localRow:
            localExercisesBySyncId.get(cloudSyncId) ??
            localExercisesByCloudId.get(cloudExerciseInstanceId),
        })
      ) {
        pendingDeletionAcks.push({
          userId,
          tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
          cloudId: cloudExerciseInstanceId,
        });
      }

      if (
        cloudExerciseInstanceId === null ||
        cloudWorkoutTypeInstanceId === null ||
        (!workoutForCloudId && !isOwnDelete)
      ) {
        continue;
      }

      // The sync id first: two exercises here can point at one cloud row, and
      // the sync id says which of them it is.
      let localExercise =
        localExercisesBySyncId.get(cloudSyncId) ??
        localExercisesByCloudId.get(cloudExerciseInstanceId) ??
        acceptNumberMatch(localExercisesByRemoteLocalId.get(localExerciseInstanceId), cloudRow, EXERCISE_INSTANCE_CLOUD_TABLE) ??
        acceptNumberMatch(localExercisesByLocalId.get(localExerciseInstanceId), cloudRow, EXERCISE_INSTANCE_CLOUD_TABLE) ??
        null;
      // Built once per row, and used for the name check below as well:
      // withKnownWeightMode changes only weight_mode, never the name.
      const cloudExercise = withKnownWeightMode(cloudRow, localExercise);
      const comparableCloudExercise =
        getComparableExerciseInstanceSnapshot(cloudExercise);

      if (!comparableCloudExercise.exercise_name) {
        continue;
      }

      if (
        pendingDeletes.has({
          cloudId: cloudExerciseInstanceId,
          syncId: cloudSyncId,
          localId: localExerciseInstanceId,
        })
      ) {
        continue;
      }

      if (isCloudSnapshotDeleted(cloudExercise)) {
        const deletionAck = {
          userId,
          tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
          cloudId: cloudExerciseInstanceId,
        };

        if (isConfirmedCloudDelete(cloudExercise)) {
          pendingDeletionAcks.push(deletionAck);
        }

        if (localExercise) {
          if (
            shouldKeepLocalEntityForCloudTombstone(
              localExercise,
              cloudExercise
            )
          ) {
            await clearInheritedMark(db, {
              tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
              localRow: localExercise,
              cloudRow: cloudExercise,
            });
            continue;
          }

          deletionAck.removedRows = await loadRowsUnder(
            db,
            "exercise",
            localExercise.exercise_instance_id
          );
          await weightliftingRepository.deleteSetsByExercise(
            db,
            localExercise.exercise_instance_id
          );
          await weightliftingRepository.deleteExerciseById(
            db,
            localExercise.exercise_instance_id
          );
          downloadedCount += 1;
        }

        continue;
      }

      if (!localExercise && foreignWorkoutIds.has(cloudWorkoutTypeInstanceId)) {
        continue;
      }

      // Two workouts here can point at the same cloud row: an older build let a
      // new workout take over an old one's. An exercise that already sits in
      // one of them stays there - it is not moved to the newer.
      let parentWorkout;

      ({ parent: parentWorkout, localRow: localExercise } = await settleParent(db, {
        tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
        parentTableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
        localRow: localExercise,
        cloudRow: cloudExercise,
        ownParent: localWorkoutsById.get(Number(localExercise?.workout_type_instance_id)),
        cloudParent: workoutForCloudId,
        isCloudNewer: localExercise !== null && compareEntitySyncVersions(localExercise, cloudExercise) < 0,
      }));

      if (!localExercise) {
        const result = await weightliftingRepository.createExerciseFromCloud(db, {
          cloudExerciseInstanceId,
          remoteLocalExerciseInstanceId: localExerciseInstanceId,
          syncId: cloudSyncId,
          syncVersion: normalizeSyncVersion(cloudExercise.sync_version, 0),
          deletedAt: normalizeDeletedAt(cloudExercise.deleted_at),
          workoutId: parentWorkout.workout_id,
          exerciseName: comparableCloudExercise.exercise_name,
          exerciseOrder: comparableCloudExercise.exercise_order,
          sets: comparableCloudExercise.sets,
          visibleColumns: serializeExerciseVisibleColumns(
            comparableCloudExercise.visible_columns
          ),
          note: comparableCloudExercise.note,
          done: comparableCloudExercise.done,
          weightMode: comparableCloudExercise.weight_mode,
        });

        const createdExercise = {
          exercise_instance_id: result.lastInsertRowId,
          cloud_exercise_instance_id: cloudExerciseInstanceId,
          remote_local_exercise_instance_id: localExerciseInstanceId,
          sync_id: cloudSyncId,
          sync_version: normalizeSyncVersion(cloudExercise.sync_version, 0),
          deleted_at: normalizeDeletedAt(cloudExercise.deleted_at),
          workout_type_instance_id: parentWorkout.workout_id,
          exercise_name: comparableCloudExercise.exercise_name,
          exercise_order: comparableCloudExercise.exercise_order,
          sets: comparableCloudExercise.sets,
          visible_columns: serializeExerciseVisibleColumns(
            comparableCloudExercise.visible_columns
          ),
          note: comparableCloudExercise.note,
          done: comparableCloudExercise.done ? 1 : 0,
          weight_mode: comparableCloudExercise.weight_mode ?? "total",
          needs_sync: 0,
        };

        localExercisesByCloudId.set(
          cloudExerciseInstanceId,
          createdExercise
        );
        if (cloudSyncId) {
          localExercisesBySyncId.set(cloudSyncId, createdExercise);
        }
        localExercisesByRemoteLocalId.set(
          localExerciseInstanceId,
          createdExercise
        );
        localExercisesByLocalId.set(
          createdExercise.exercise_instance_id,
          createdExercise
        );
        downloadedCount += 1;
        continue;
      }

      const comparableLocalExercise = getComparableExerciseInstanceSnapshot({
        ...localExercise,
        cloud_workout_type_instance_id: parseCloudWorkoutTypeInstanceId(
          resolveSideBySideCloudId(
            parentWorkout,
            "cloud_workout_type_instance_id"
          )
        ),
      });

      if (Number(localExercise.needs_sync) === 1) {
        if (compareEntitySyncVersions(localExercise, cloudExercise) < 0) {
          const applied = await weightliftingRepository.updateExerciseFromCloud(db, {
            exerciseId: localExercise.exercise_instance_id,
            expectedSyncVersion: localExercise.sync_version,
            cloudExerciseInstanceId,
            remoteLocalExerciseInstanceId: localExerciseInstanceId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudExercise.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudExercise.deleted_at),
            workoutId: parentWorkout.workout_id,
            exerciseName: comparableCloudExercise.exercise_name,
            exerciseOrder: comparableCloudExercise.exercise_order,
            sets: comparableCloudExercise.sets,
            visibleColumns: serializeExerciseVisibleColumns(
              comparableCloudExercise.visible_columns
            ),
            note: comparableCloudExercise.note,
            done: comparableCloudExercise.done,
            weightMode: comparableCloudExercise.weight_mode,
          });
          downloadedCount += applied ? 1 : 0;
        }

        continue;
      }

      if (
        areComparableExerciseInstancesEqual(
          comparableLocalExercise,
          comparableCloudExercise
        )
      ) {
        if (
          resolveSideBySideCloudId(
            localExercise,
            "cloud_exercise_instance_id"
          ) === null ||
          resolveExerciseInstanceCloudLocalId(localExercise) !==
            localExerciseInstanceId ||
          normalizeSyncId(localExercise.sync_id) !== cloudSyncId ||
          normalizeSyncVersion(localExercise.sync_version, 0) !==
            normalizeSyncVersion(cloudExercise.sync_version, 0) ||
          normalizeDeletedAt(localExercise.deleted_at) !==
            normalizeDeletedAt(cloudExercise.deleted_at)
        ) {
          await weightliftingRepository.markExerciseSynced(db, {
            exerciseId: localExercise.exercise_instance_id,
            expectedSyncVersion: localExercise.sync_version,
            cloudExerciseInstanceId,
            remoteLocalExerciseInstanceId: localExerciseInstanceId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudExercise.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudExercise.deleted_at),
          });
        }
        if (
          compareEntitySyncVersions(localExercise, cloudExercise) > 0
        ) {
          continue;
        }

        continue;
      }

      const applied = await weightliftingRepository.updateExerciseFromCloud(db, {
        exerciseId: localExercise.exercise_instance_id,
        expectedSyncVersion: localExercise.sync_version,
        cloudExerciseInstanceId,
        remoteLocalExerciseInstanceId: localExerciseInstanceId,
        syncId: cloudSyncId,
        syncVersion: normalizeSyncVersion(cloudExercise.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudExercise.deleted_at),
        workoutId: parentWorkout.workout_id,
        exerciseName: comparableCloudExercise.exercise_name,
        exerciseOrder: comparableCloudExercise.exercise_order,
        sets: comparableCloudExercise.sets,
        visibleColumns: serializeExerciseVisibleColumns(
          comparableCloudExercise.visible_columns
        ),
        note: comparableCloudExercise.note,
        done: comparableCloudExercise.done,
        weightMode: comparableCloudExercise.weight_mode,
      });

      if (!applied) {
        // The user wrote to it since it was read, and that write goes up.
        continue;
      }

      const updatedExercise = {
        ...localExercise,
        cloud_exercise_instance_id: cloudExerciseInstanceId,
        remote_local_exercise_instance_id: localExerciseInstanceId,
        sync_id: cloudSyncId,
        sync_version: normalizeSyncVersion(cloudExercise.sync_version, 0),
        deleted_at: normalizeDeletedAt(cloudExercise.deleted_at),
        workout_type_instance_id: parentWorkout.workout_id,
        exercise_name: comparableCloudExercise.exercise_name,
        exercise_order: comparableCloudExercise.exercise_order,
        sets: comparableCloudExercise.sets,
        visible_columns: serializeExerciseVisibleColumns(
          comparableCloudExercise.visible_columns
        ),
        note: comparableCloudExercise.note,
        done: comparableCloudExercise.done ? 1 : 0,
        // As the update just stored it: a null from the cloud keeps ours.
        weight_mode:
          comparableCloudExercise.weight_mode ?? localExercise.weight_mode ?? "total",
        needs_sync: 0,
      };

      localExercisesByCloudId.set(cloudExerciseInstanceId, updatedExercise);
      if (cloudSyncId) {
        localExercisesBySyncId.set(cloudSyncId, updatedExercise);
      }
      localExercisesByRemoteLocalId.set(
        localExerciseInstanceId,
        updatedExercise
      );
      localExercisesByLocalId.set(
        localExercise.exercise_instance_id,
        updatedExercise
      );
      downloadedCount += 1;
    }
  });

  for (const deletionAck of pendingDeletionAcks) {
    await ackCloudDeletionCascade(deletionAck);
  }

  return downloadedCount;
}

async function syncExerciseInstancesWithCloudInternal(db) {
  try {
    await syncWorkoutTypeInstancesWithCloud(db);
  } catch (error) {
    throw new Error(
      `Exercise sync prerequisite failed while syncing workouts: ${error?.message ?? error}`
    );
  }

  const userId = await getAuthenticatedUserId(db);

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
    deletedCount = await processQueuedExerciseInstanceDeletes(db, userId);
  } catch (error) {
    throw new Error(
      `Exercise sync failed while applying queued deletes: ${error?.message ?? error}`
    );
  }

  try {
    initialDownloadedCount = await reconcileExerciseInstancesFromCloud(
      db,
      userId
    );
  } catch (error) {
    throw new Error(
      `Exercise sync failed while downloading cloud exercises: ${error?.message ?? error}`
    );
  }

  try {
    uploadedCount = await uploadDirtyExerciseInstances(db, userId);
  } catch (error) {
    throw new Error(
      `Exercise sync failed while uploading local exercises: ${error?.message ?? error}`
    );
  }

  try {
    // Only worth a second pass when the first pass had something to push. This
    // download exists to collect the ids the cloud assigned to rows we just
    // sent; with nothing sent, it fetches the entire table to learn nothing.
    if (uploadedCount > 0 || deletedCount > 0) {
      finalDownloadedCount = await reconcileExerciseInstancesFromCloud(
        db,
        userId
      );
    }
  } catch (error) {
    throw new Error(
      `Exercise sync failed while reconciling cloud exercises: ${error?.message ?? error}`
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

export function syncExerciseInstancesInBackground(db) {
  notifyWorkoutDataChanged("exercises");
  startBackgroundSync(
    async () => {
      await syncExerciseInstancesWithCloud(db);
    },
    "Exercise instance cloud sync failed:"
  );
}

export async function syncExerciseInstancesWithCloud(db) {
  return syncExerciseInstancesWithCloudInternal(db);
}
