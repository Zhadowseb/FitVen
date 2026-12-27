// Cloud sync for WorkoutTypeInstance: queued deletes, dirty upload, reconcile, and the
// entry points. It syncs its parent first, so the parent row exists in the
// cloud before a child points at it.
import { supabase } from "@database/supaBaseClient";
import { programRepository } from "@repository";
import { withTransaction } from "@services/shared";
import { startBackgroundSync } from "@services/syncScheduler";
import { notifyWorkoutDataChanged } from "@utils/workoutDataEvents";
import { createStartedFromCloudColumn } from "@utils/startedFrom";
import {
  isConfirmedCloudDelete,
  normalizeDeletedAt,
  normalizeSyncId,
  normalizeSyncVersion,
} from "@utils/syncUtils";
import {
  DAY_CLOUD_TABLE,
  WORKOUT_TYPE_INSTANCE_CLOUD_SYNC_SELECT,
  WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
  ackCloudDeletionCascade,
  applyQueuedCloudDelete,
  areComparableWorkoutTypeInstancesEqual,
  buildCloudWorkoutTypeInstancePayload,
  claimCloudWatchers,
  cloudTimeStringToLocalTimestamp,
  compareEntitySyncVersions,
  deleteLocalWorkoutHierarchy,
  createParentCloudIdCache,
  ensureDayCloudIdentity,
  ensureWorkoutTypeInstanceCloudIdentity,
  getComparableWorkoutTypeInstanceSnapshot,
  isCloudSnapshotDeleted,
  isLeftoverCloudDelete,
  normalizeOptionalInteger,
  parseCloudDayId,
  parseCloudWorkoutTypeInstanceId,
  resolveSideBySideCloudId,
  resolveWorkoutTypeInstanceCloudLocalId,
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
import { syncDaysWithCloud } from "./daySync";

// `started_from` is the one column here the app may reach before the cloud
// has it: it comes with 20261001090000_dev-kpis.sql, and a select or payload
// naming a missing column fails the request. So the reconcile's read and the
// upload go through this handle, which names the column until the cloud says
// it is missing and then syncs without it for the rest of the session. The
// queued deletes never name it and do not need to.
const startedFromColumn = createStartedFromCloudColumn({
  onMissing: () =>
    console.info(
      "workout_type_instance.started_from is missing in the cloud; workouts sync without it until the app restarts."
    ),
});

export async function processQueuedWorkoutTypeInstanceDeletes(db, userId) {
  const queuedDeletes =
    await programRepository.getQueuedWorkoutTypeInstanceDeletes(db);
  const ownDeletes = queuedDeletes.length ? await loadQueuedDeletes(db) : null;
  let deletedCount = 0;

  for (const queuedDelete of queuedDeletes) {
    const wasDeletedNow = await applyQueuedCloudDelete({
      tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
      selectColumns: WORKOUT_TYPE_INSTANCE_CLOUD_SYNC_SELECT,
      userId,
      cloudId: parseCloudWorkoutTypeInstanceId(
        queuedDelete.cloud_workout_type_instance_id
      ),
      syncId: normalizeSyncId(queuedDelete.sync_id),
      ownDeletes,
      deletedAt: normalizeDeletedAt(queuedDelete.deleted_at),
      syncVersion: normalizeSyncVersion(queuedDelete.sync_version, 0),
    });

    await programRepository.deleteQueuedWorkoutTypeInstanceDelete(
      db,
      queuedDelete.workout_type_instance_sync_delete_id
    );
    deletedCount += wasDeletedNow ? 1 : 0;
  }

  return deletedCount;
}

export async function uploadDirtyWorkoutTypeInstances(
  db,
  userId,
  { allowParentRepair = true, workoutId = null } = {}
) {
  const [localWorkouts, localDays] = await Promise.all([
    programRepository.getWorkoutsForCloudSync(db, { dirtyOnly: true }),
    programRepository.getDaysForCloudSync(db),
  ]);
  const localDaysById = new Map(localDays.map((day) => [day.day_id, day]));
  const resolveParentDayCloudId = createParentCloudIdCache(
    ensureDayCloudIdentity
  );
  let uploadedCount = 0;
  let requiresDayRepair = false;

  for (const localWorkout of localWorkouts) {
    if (
      workoutId !== null &&
      Number(localWorkout.workout_id) !== Number(workoutId)
    ) {
      continue;
    }
    if (Number(localWorkout.needs_sync) !== 1) {
      continue;
    }

    const parentDay = localDaysById.get(localWorkout.day_id);
    const parentDayCloudId = await resolveParentDayCloudId(
      db,
      userId,
      parentDay,
      localWorkout.day_id
    );

    if (parentDayCloudId === null) {
      requiresDayRepair = true;
      continue;
    }

    const payload = buildCloudWorkoutTypeInstancePayload(
      localWorkout,
      userId,
      parentDayCloudId
    );

    if (
      payload.local_workout_type_instance_id === null ||
      !payload.date
    ) {
      continue;
    }

    // Built inside the request so a retry without started_from rebuilds both.
    const syncResult = await startedFromColumn.withFallback(() =>
      syncDirtyLocalRowToCloud({
        db,
        tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
        selectColumns: startedFromColumn.selectColumns(
          WORKOUT_TYPE_INSTANCE_CLOUD_SYNC_SELECT
        ),
        userId,
        localEntity: localWorkout,
        payload: startedFromColumn.sendablePayload(payload),
        cloudId: parseCloudWorkoutTypeInstanceId(
          resolveSideBySideCloudId(
            localWorkout,
            "cloud_workout_type_instance_id"
          )
        ),
        syncId: normalizeSyncId(localWorkout.sync_id),
        legacyLocalId: payload.local_workout_type_instance_id,
        legacyLocalIdColumn: "local_workout_type_instance_id",
      })
    );

    if (!syncResult.uploaded) {
      continue;
    }

    const cloudWorkoutTypeInstanceId = parseCloudWorkoutTypeInstanceId(
      syncResult.cloudRecord?.id
    );

    if (cloudWorkoutTypeInstanceId === null) {
      throw new Error("Could not resolve cloud workout type instance id after sync.");
    }

    const remoteLocalWorkoutTypeInstanceId =
      resolveWorkoutTypeInstanceCloudLocalId(syncResult.cloudRecord) ??
      payload.local_workout_type_instance_id;

    await programRepository.markWorkoutSynced(db, {
      workoutId: localWorkout.workout_id,
      expectedSyncVersion: localWorkout.sync_version,
      cloudWorkoutTypeInstanceId,
      remoteLocalWorkoutTypeInstanceId,
      syncId: normalizeSyncId(syncResult.cloudRecord?.sync_id),
      syncVersion: normalizeSyncVersion(syncResult.cloudRecord?.sync_version, 0),
      deletedAt: normalizeDeletedAt(syncResult.cloudRecord?.deleted_at),
    });
    uploadedCount += 1;
  }

  if (requiresDayRepair && allowParentRepair) {
    await syncDaysWithCloud(db);
    uploadedCount += await uploadDirtyWorkoutTypeInstances(db, userId, {
      allowParentRepair: false,
      workoutId,
    });
  }

  return uploadedCount;
}

// Called inside the shared sync queue by the posting service. Existing cloud
// identities need no upload, and a new workout never uploads its siblings.
export async function prepareWorkoutForSummaryPost(db, workoutId) {
  const userId = await getAuthenticatedUserId(db);
  if (!userId) {
    return;
  }

  const workouts = await programRepository.getWorkoutsForCloudSync(db);
  const workout = workouts.find(
    (row) => Number(row.workout_id) === Number(workoutId)
  );
  if (!workout || workout.deleted_at || Number(workout.done) !== 1) {
    return;
  }

  const cloudId = await ensureWorkoutTypeInstanceCloudIdentity(db, userId, workout);
  if (cloudId !== null) {
    return;
  }

  await uploadDirtyWorkoutTypeInstances(db, userId, { workoutId });
}

async function reconcileWorkoutTypeInstancesFromCloud(db, userId) {
  const cloudWorkouts = await startedFromColumn.withFallback(async () => {
    const { data, error } = await supabase
      .from(WORKOUT_TYPE_INSTANCE_CLOUD_TABLE)
      .select(
        startedFromColumn.selectColumns(WORKOUT_TYPE_INSTANCE_CLOUD_SYNC_SELECT)
      )
      .eq("user_id", userId)
      .order("cloud_day_id", { ascending: true })
      .order("id", { ascending: true });

    if (error) {
      throw error;
    }

    return data;
  });

  const watchedIds = await claimCloudWatchers({
    userId,
    tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
    cloudRecords: cloudWorkouts,
  });

  const [localWorkouts, localDays] = await Promise.all([
    loadRowsToMatch(db, {
      tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
      userId,
      cloudRows: cloudWorkouts,
      load: () => programRepository.getWorkoutsForCloudSync(db),
    }),
    programRepository.getDaysForCloudSync(db),
  ]);
  const queuedDeletes =
    await programRepository.getQueuedWorkoutTypeInstanceDeletes(db);
  const localDaysById = new Map(localDays.map((day) => [day.day_id, day]));
  const localDaysByCloudId = new Map();
  const localWorkoutsByCloudId = new Map();
  const localWorkoutsBySyncId = new Map();
  const localWorkoutsByRemoteLocalId = new Map();
  const localWorkoutsByLocalId = new Map();
  const pendingDeletedWorkoutLocalIds = new Set(
    queuedDeletes
      .map((queuedDelete) =>
        normalizeOptionalInteger(
          queuedDelete.remote_local_workout_type_instance_id,
          null
        )
      )
      .filter((workoutLocalId) => workoutLocalId !== null)
  );

  for (const localDay of localDays) {
    const cloudDayId = parseCloudDayId(
      resolveSideBySideCloudId(localDay, "cloud_day_id")
    );

    if (cloudDayId !== null) {
      localDaysByCloudId.set(cloudDayId, localDay);
    }
  }

  for (const localWorkout of localWorkouts) {
    const cloudWorkoutTypeInstanceId = parseCloudWorkoutTypeInstanceId(
      resolveSideBySideCloudId(
        localWorkout,
        "cloud_workout_type_instance_id"
      )
    );
    const syncId = normalizeSyncId(localWorkout.sync_id);
    const remoteLocalWorkoutTypeInstanceId =
      resolveWorkoutTypeInstanceCloudLocalId(localWorkout);

    if (cloudWorkoutTypeInstanceId !== null) {
      localWorkoutsByCloudId.set(cloudWorkoutTypeInstanceId, localWorkout);
    }

    if (syncId) {
      localWorkoutsBySyncId.set(syncId, localWorkout);
    }

    if (remoteLocalWorkoutTypeInstanceId !== null) {
      localWorkoutsByRemoteLocalId.set(
        remoteLocalWorkoutTypeInstanceId,
        localWorkout
      );
    }

    localWorkoutsByLocalId.set(localWorkout.workout_id, localWorkout);
  }

  let downloadedCount = 0;
  const pendingDeletionAcks = [];

  await withTransaction(db, async () => {
    for (const cloudWorkout of cloudWorkouts ?? []) {
      const cloudWorkoutTypeInstanceId = parseCloudWorkoutTypeInstanceId(
        cloudWorkout.id
      );
      const cloudSyncId = normalizeSyncId(cloudWorkout.sync_id);
      const localWorkoutTypeInstanceId = normalizeOptionalInteger(
        cloudWorkout.local_workout_type_instance_id,
        null
      );
      const cloudDayId = normalizeOptionalInteger(cloudWorkout.cloud_day_id, null);
      let parentDay = localDaysByCloudId.get(cloudDayId);
      const comparableCloudWorkout =
        getComparableWorkoutTypeInstanceSnapshot(cloudWorkout);

      // Deleted, and gone from here with its parent: only let go of it.
      if (
        !parentDay &&
        isLeftoverCloudDelete({
          cloudRow: cloudWorkout,
          watchedIds,
          localRow:
            localWorkoutsBySyncId.get(cloudSyncId) ??
            localWorkoutsByCloudId.get(cloudWorkoutTypeInstanceId),
        })
      ) {
        pendingDeletionAcks.push({
          userId,
          tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
          cloudId: cloudWorkoutTypeInstanceId,
        });
      }

      if (
        cloudWorkoutTypeInstanceId === null ||
        localWorkoutTypeInstanceId === null ||
        cloudDayId === null ||
        !parentDay ||
        !comparableCloudWorkout.date
      ) {
        continue;
      }

      if (pendingDeletedWorkoutLocalIds.has(localWorkoutTypeInstanceId)) {
        continue;
      }

      let localWorkout =
        localWorkoutsByCloudId.get(cloudWorkoutTypeInstanceId) ??
        localWorkoutsBySyncId.get(cloudSyncId) ??
        acceptNumberMatch(localWorkoutsByRemoteLocalId.get(localWorkoutTypeInstanceId), cloudWorkout, WORKOUT_TYPE_INSTANCE_CLOUD_TABLE) ??
        acceptNumberMatch(localWorkoutsByLocalId.get(localWorkoutTypeInstanceId), cloudWorkout, WORKOUT_TYPE_INSTANCE_CLOUD_TABLE) ??
        null;

      if (isCloudSnapshotDeleted(cloudWorkout)) {
        const deletionAck = {
          userId,
          tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
          cloudId: cloudWorkoutTypeInstanceId,
        };

        if (isConfirmedCloudDelete(cloudWorkout)) {
          pendingDeletionAcks.push(deletionAck);
        }

        if (localWorkout) {
          if (
            shouldKeepLocalEntityForCloudTombstone(localWorkout, cloudWorkout)
          ) {
            await clearInheritedMark(db, {
              tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
              localRow: localWorkout,
              cloudRow: cloudWorkout,
            });
            continue;
          }

          deletionAck.removedRows = await loadRowsUnder(
            db,
            "workout",
            localWorkout.workout_id
          );
          await deleteLocalWorkoutHierarchy(db, localWorkout.workout_id);
          downloadedCount += 1;
        }

        continue;
      }

      // The parent it has here, not always the one the cloud says.
      const cloudParent = parentDay;

      ({ parent: parentDay, localRow: localWorkout } = await settleParent(db, {
        tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
        parentTableName: DAY_CLOUD_TABLE,
        localRow: localWorkout,
        cloudRow: cloudWorkout,
        ownParent: localDaysById.get(localWorkout?.day_id),
        cloudParent,
        isCloudNewer: localWorkout !== null && compareEntitySyncVersions(localWorkout, cloudWorkout) < 0,
      }));

      if (!localWorkout) {
        const result = await programRepository.createWorkoutFromCloud(db, {
          cloudWorkoutTypeInstanceId,
          remoteLocalWorkoutTypeInstanceId: localWorkoutTypeInstanceId,
          syncId: cloudSyncId,
          syncVersion: normalizeSyncVersion(cloudWorkout.sync_version, 0),
          deletedAt: normalizeDeletedAt(cloudWorkout.deleted_at),
          dayId: parentDay.day_id,
          workoutType: comparableCloudWorkout.workout_type,
          date: comparableCloudWorkout.date,
          label: comparableCloudWorkout.label,
          done: comparableCloudWorkout.done,
          isActive: comparableCloudWorkout.is_active,
          originalStartTime: cloudTimeStringToLocalTimestamp(
            comparableCloudWorkout.date,
            comparableCloudWorkout.original_start_time
          ),
          timerStart: cloudTimeStringToLocalTimestamp(
            comparableCloudWorkout.date,
            comparableCloudWorkout.timer_start
          ),
          elapsedTime: comparableCloudWorkout.elapsed_time,
          gymId: comparableCloudWorkout.gym_id,
          startedFrom: comparableCloudWorkout.started_from,
        });

        const createdWorkout = {
          workout_id: result.lastInsertRowId,
          cloud_workout_type_instance_id: cloudWorkoutTypeInstanceId,
          remote_local_workout_type_instance_id: localWorkoutTypeInstanceId,
          sync_id: cloudSyncId,
          sync_version: normalizeSyncVersion(cloudWorkout.sync_version, 0),
          deleted_at: normalizeDeletedAt(cloudWorkout.deleted_at),
          day_id: parentDay.day_id,
          ...comparableCloudWorkout,
          needs_sync: 0,
        };

        localWorkoutsByCloudId.set(
          cloudWorkoutTypeInstanceId,
          createdWorkout
        );
        if (cloudSyncId) {
          localWorkoutsBySyncId.set(cloudSyncId, createdWorkout);
        }
        localWorkoutsByRemoteLocalId.set(
          localWorkoutTypeInstanceId,
          createdWorkout
        );
        localWorkoutsByLocalId.set(createdWorkout.workout_id, createdWorkout);
        downloadedCount += 1;
        continue;
      }

      const comparableLocalWorkout = getComparableWorkoutTypeInstanceSnapshot({
        ...localWorkout,
        cloud_day_id: parseCloudDayId(
          resolveSideBySideCloudId(parentDay, "cloud_day_id")
        ),
      });

      if (Number(localWorkout.needs_sync) === 1) {
        if (compareEntitySyncVersions(localWorkout, cloudWorkout) < 0) {
          const applied = await programRepository.updateWorkoutFromCloud(db, {
            workoutId: localWorkout.workout_id,
            expectedSyncVersion: localWorkout.sync_version,
            cloudWorkoutTypeInstanceId,
            remoteLocalWorkoutTypeInstanceId: localWorkoutTypeInstanceId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudWorkout.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudWorkout.deleted_at),
            dayId: parentDay.day_id,
            workoutType: comparableCloudWorkout.workout_type,
            date: comparableCloudWorkout.date,
            label: comparableCloudWorkout.label,
            done: comparableCloudWorkout.done,
            isActive: comparableCloudWorkout.is_active,
            originalStartTime: cloudTimeStringToLocalTimestamp(
              comparableCloudWorkout.date,
              comparableCloudWorkout.original_start_time
            ),
            timerStart: cloudTimeStringToLocalTimestamp(
              comparableCloudWorkout.date,
              comparableCloudWorkout.timer_start
            ),
            elapsedTime: comparableCloudWorkout.elapsed_time,
            gymId: comparableCloudWorkout.gym_id,
            startedFrom: comparableCloudWorkout.started_from,
          });
          downloadedCount += applied ? 1 : 0;
        } else if (
          areComparableWorkoutTypeInstancesEqual(
            comparableLocalWorkout,
            comparableCloudWorkout
          )
        ) {
          await programRepository.markWorkoutSynced(db, {
            workoutId: localWorkout.workout_id,
            expectedSyncVersion: localWorkout.sync_version,
            cloudWorkoutTypeInstanceId,
            remoteLocalWorkoutTypeInstanceId: localWorkoutTypeInstanceId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudWorkout.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudWorkout.deleted_at),
          });
        } else if (
          resolveSideBySideCloudId(
            localWorkout,
            "cloud_workout_type_instance_id"
          ) === null ||
          resolveWorkoutTypeInstanceCloudLocalId(localWorkout) !==
            localWorkoutTypeInstanceId ||
          normalizeSyncId(localWorkout.sync_id) !== cloudSyncId
        ) {
          await programRepository.updateWorkoutCloudIdentity(db, {
            workoutId: localWorkout.workout_id,
            cloudWorkoutTypeInstanceId,
            remoteLocalWorkoutTypeInstanceId: localWorkoutTypeInstanceId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudWorkout.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudWorkout.deleted_at),
          });
        }
        continue;
      }

      if (
        areComparableWorkoutTypeInstancesEqual(
          comparableLocalWorkout,
          comparableCloudWorkout
        )
      ) {
        if (
          resolveSideBySideCloudId(
            localWorkout,
            "cloud_workout_type_instance_id"
          ) === null ||
          resolveWorkoutTypeInstanceCloudLocalId(localWorkout) !==
            localWorkoutTypeInstanceId ||
          normalizeSyncId(localWorkout.sync_id) !== cloudSyncId ||
          normalizeSyncVersion(localWorkout.sync_version, 0) !==
            normalizeSyncVersion(cloudWorkout.sync_version, 0) ||
          normalizeDeletedAt(localWorkout.deleted_at) !==
            normalizeDeletedAt(cloudWorkout.deleted_at)
        ) {
          await programRepository.markWorkoutSynced(db, {
            workoutId: localWorkout.workout_id,
            expectedSyncVersion: localWorkout.sync_version,
            cloudWorkoutTypeInstanceId,
            remoteLocalWorkoutTypeInstanceId: localWorkoutTypeInstanceId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudWorkout.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudWorkout.deleted_at),
          });
        }
        continue;
      }

      const applied = await programRepository.updateWorkoutFromCloud(db, {
        workoutId: localWorkout.workout_id,
        expectedSyncVersion: localWorkout.sync_version,
        cloudWorkoutTypeInstanceId,
        remoteLocalWorkoutTypeInstanceId: localWorkoutTypeInstanceId,
        syncId: cloudSyncId,
        syncVersion: normalizeSyncVersion(cloudWorkout.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudWorkout.deleted_at),
        dayId: parentDay.day_id,
        workoutType: comparableCloudWorkout.workout_type,
        date: comparableCloudWorkout.date,
        label: comparableCloudWorkout.label,
        done: comparableCloudWorkout.done,
        isActive: comparableCloudWorkout.is_active,
        originalStartTime: cloudTimeStringToLocalTimestamp(
          comparableCloudWorkout.date,
          comparableCloudWorkout.original_start_time
        ),
        timerStart: cloudTimeStringToLocalTimestamp(
          comparableCloudWorkout.date,
          comparableCloudWorkout.timer_start
        ),
        elapsedTime: comparableCloudWorkout.elapsed_time,
        gymId: comparableCloudWorkout.gym_id,
        startedFrom: comparableCloudWorkout.started_from,
      });

      if (!applied) {
        // The user wrote to it since it was read, and that write goes up.
        continue;
      }

      const updatedWorkout = {
        ...localWorkout,
        cloud_workout_type_instance_id: cloudWorkoutTypeInstanceId,
        remote_local_workout_type_instance_id: localWorkoutTypeInstanceId,
        sync_id: cloudSyncId,
        sync_version: normalizeSyncVersion(cloudWorkout.sync_version, 0),
        deleted_at: normalizeDeletedAt(cloudWorkout.deleted_at),
        day_id: parentDay.day_id,
        ...comparableCloudWorkout,
        // As the update just stored it: a null from the cloud keeps ours.
        started_from:
          comparableCloudWorkout.started_from ?? localWorkout.started_from ?? null,
        needs_sync: 0,
      };

      localWorkoutsByCloudId.set(cloudWorkoutTypeInstanceId, updatedWorkout);
      if (cloudSyncId) {
        localWorkoutsBySyncId.set(cloudSyncId, updatedWorkout);
      }
      localWorkoutsByRemoteLocalId.set(
        localWorkoutTypeInstanceId,
        updatedWorkout
      );
      localWorkoutsByLocalId.set(localWorkout.workout_id, updatedWorkout);
      downloadedCount += 1;
    }
  });

  for (const deletionAck of pendingDeletionAcks) {
    await ackCloudDeletionCascade(deletionAck);
  }

  return downloadedCount;
}

async function syncWorkoutTypeInstancesWithCloudInternal(db) {
  await syncDaysWithCloud(db);

  const userId = await getAuthenticatedUserId(db);

  if (!userId) {
    return {
      changed: false,
      deletedCount: 0,
      downloadedCount: 0,
      uploadedCount: 0,
    };
  }

  const deletedCount = await processQueuedWorkoutTypeInstanceDeletes(db, userId);
  const initialDownloadedCount = await reconcileWorkoutTypeInstancesFromCloud(
    db,
    userId
  );
  const uploadedCount = await uploadDirtyWorkoutTypeInstances(db, userId);
  // Only worth a second pass when the first pass had something to push. This
  // download exists to collect the ids the cloud assigned to rows we just
  // sent; with nothing sent, it fetches the entire table to learn nothing.
  const finalDownloadedCount =
    uploadedCount > 0 || deletedCount > 0
      ? await reconcileWorkoutTypeInstancesFromCloud(db, userId)
      : 0;
  const downloadedCount = initialDownloadedCount + finalDownloadedCount;

  return {
    changed: deletedCount > 0 || uploadedCount > 0 || downloadedCount > 0,
    deletedCount,
    downloadedCount,
    uploadedCount,
  };
}

export function syncWorkoutTypeInstancesInBackground(db) {
  notifyWorkoutDataChanged("workouts");
  startBackgroundSync(
    async () => {
      await syncWorkoutTypeInstancesWithCloud(db);
    },
    "Workout type instance cloud sync failed:"
  );
}

export async function syncWorkoutTypeInstancesWithCloud(db) {
  return syncWorkoutTypeInstancesWithCloudInternal(db);
}
