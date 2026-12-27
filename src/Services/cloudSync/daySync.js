// Cloud sync for Day: queued deletes, dirty upload, reconcile, and the
// entry points. It syncs its parent first, so the parent row exists in the
// cloud before a child points at it.
import { supabase } from "@database/supaBaseClient";
import { programRepository } from "@repository";
import { withTransaction } from "@services/shared";
import { startBackgroundSync } from "@services/syncScheduler";
import {
  isConfirmedCloudDelete,
  normalizeDeletedAt,
  normalizeSyncId,
  normalizeSyncVersion,
} from "@utils/syncUtils";
import {
  MICROCYCLE_CLOUD_TABLE,
  DAY_CLOUD_SYNC_SELECT,
  DAY_CLOUD_TABLE,
  ackCloudDeletionCascade,
  applyQueuedCloudDelete,
  areComparableDaysEqual,
  buildCloudDayPayload,
  claimCloudWatchers,
  compareEntitySyncVersions,
  deleteLocalDayHierarchy,
  createParentCloudIdCache,
  ensureMicrocycleCloudIdentity,
  getComparableDaySnapshot,
  getDayIdentityKey,
  getStandaloneDayIdentityKey,
  isCloudSnapshotDeleted,
  isLeftoverCloudDelete,
  normalizeOptionalInteger,
  parseCloudDayId,
  parseCloudMicrocycleId,
  resolveDayCloudLocalId,
  resolveDayDateFallback,
  resolveSideBySideCloudId,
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
import { syncMicrocyclesWithCloud } from "./microcycleSync";

// A day goes with its week, block or program; nothing deletes one by itself.
export async function processQueuedDayDeletes(db, userId) {
  const queuedDeletes = await programRepository.getQueuedDayDeletes(db);
  const ownDeletes = queuedDeletes.length ? await loadQueuedDeletes(db) : null;
  let deletedCount = 0;

  for (const queuedDelete of queuedDeletes) {
    const wasDeletedNow = await applyQueuedCloudDelete({
      tableName: DAY_CLOUD_TABLE,
      selectColumns: DAY_CLOUD_SYNC_SELECT,
      userId,
      cloudId: parseCloudDayId(queuedDelete.cloud_day_id),
      syncId: normalizeSyncId(queuedDelete.sync_id),
      ownDeletes,
      deletedAt: normalizeDeletedAt(queuedDelete.deleted_at),
      syncVersion: normalizeSyncVersion(queuedDelete.sync_version, 0),
    });

    await programRepository.deleteQueuedDayDelete(db, queuedDelete.day_sync_delete_id);
    deletedCount += wasDeletedNow ? 1 : 0;
  }

  return deletedCount;
}

export async function uploadDirtyDays(
  db,
  userId,
  { allowParentRepair = true } = {}
) {
  const [localDays, localMicrocycles] = await Promise.all([
    programRepository.getDaysForCloudSync(db, { dirtyOnly: true }),
    programRepository.getMicrocyclesForCloudSync(db),
  ]);
  const [localPrograms, localMesocycles] = await Promise.all([
    programRepository.getProgramsForCloudSync(db),
    programRepository.getMesocyclesForCloudSync(db),
  ]);
  const localProgramsById = new Map(
    localPrograms.map((program) => [program.program_id, program])
  );
  const localMesocyclesById = new Map(
    localMesocycles.map((mesocycle) => [mesocycle.mesocycle_id, mesocycle])
  );
  const localMicrocyclesById = new Map(
    localMicrocycles.map((microcycle) => [microcycle.microcycle_id, microcycle])
  );
  const resolveParentMicrocycleCloudId = createParentCloudIdCache(
    ensureMicrocycleCloudIdentity
  );
  let uploadedCount = 0;
  let requiresMicrocycleRepair = false;

  for (const localDay of localDays) {
    if (Number(localDay.needs_sync) !== 1) {
      continue;
    }

    const parentMicrocycleId = normalizeOptionalInteger(
      localDay.microcycle_id,
      null
    );
    const parentMicrocycle =
      parentMicrocycleId !== null
        ? localMicrocyclesById.get(parentMicrocycleId)
        : null;
    const parentMicrocycleCloudId =
      parentMicrocycleId !== null
        ? await resolveParentMicrocycleCloudId(
            db,
            userId,
            parentMicrocycle,
            parentMicrocycleId
          )
        : null;

    if (parentMicrocycleId !== null && parentMicrocycleCloudId === null) {
      requiresMicrocycleRepair = true;
      continue;
    }

    const payload = buildCloudDayPayload(localDay, userId, parentMicrocycleCloudId);
    const resolvedPayloadDate =
      payload.date ??
      (await resolveDayDateFallback(db, {
        programId: localDay.program_id,
        programStartDate: localProgramsById.get(localDay.program_id)?.start_date,
        mesocycleNumber:
          localMesocyclesById.get(parentMicrocycle?.mesocycle_id)?.mesocycle_number,
        microcycleNumber: parentMicrocycle?.microcycle_number,
        weekday: localDay.weekday ?? localDay.Weekday,
      }));

    if (
      payload.local_day_id === null ||
      !payload.weekday ||
      !resolvedPayloadDate
    ) {
      continue;
    }

    const syncResult = await syncDirtyLocalRowToCloud({
      db,
      tableName: DAY_CLOUD_TABLE,
      selectColumns: DAY_CLOUD_SYNC_SELECT,
      userId,
      localEntity: localDay,
      payload: {
        ...payload,
        date: resolvedPayloadDate,
      },
      cloudId: parseCloudDayId(
        resolveSideBySideCloudId(localDay, "cloud_day_id")
      ),
      syncId: normalizeSyncId(localDay.sync_id),
      legacyLocalId: payload.local_day_id,
      legacyLocalIdColumn: "local_day_id",
    });

    if (!syncResult.uploaded) {
      continue;
    }

    const cloudDayId = parseCloudDayId(syncResult.cloudRecord?.id);

    if (cloudDayId === null) {
      throw new Error("Could not resolve cloud day id after sync.");
    }

    const remoteLocalDayId =
      resolveDayCloudLocalId(syncResult.cloudRecord) ?? payload.local_day_id;

    await programRepository.markDaySynced(db, {
      dayId: localDay.day_id,
      expectedSyncVersion: localDay.sync_version,
      cloudDayId,
      remoteLocalDayId,
      syncId: normalizeSyncId(syncResult.cloudRecord?.sync_id),
      syncVersion: normalizeSyncVersion(syncResult.cloudRecord?.sync_version, 0),
      deletedAt: normalizeDeletedAt(syncResult.cloudRecord?.deleted_at),
    });
    uploadedCount += 1;
  }

  if (requiresMicrocycleRepair && allowParentRepair) {
    await syncMicrocyclesWithCloud(db);
    uploadedCount += await uploadDirtyDays(db, userId, {
      allowParentRepair: false,
    });
  }

  return uploadedCount;
}

async function reconcileDaysFromCloud(db, userId) {
  const { data: cloudDays, error } = await supabase
    .from(DAY_CLOUD_TABLE)
    .select(DAY_CLOUD_SYNC_SELECT)
    .eq("user_id", userId)
    .order("cloud_microcycle_id", { ascending: true })
    .order("weekday", { ascending: true })
    .order("id", { ascending: true });

  if (error) {
    throw error;
  }

  const watchedIds = await claimCloudWatchers({
    userId,
    tableName: DAY_CLOUD_TABLE,
    cloudRecords: cloudDays,
  });

  const [localPrograms, localDays, localMicrocycles, localMesocycles] = await Promise.all([
    programRepository.getProgramsForCloudSync(db),
    loadRowsToMatch(db, {
      tableName: DAY_CLOUD_TABLE,
      userId,
      cloudRows: cloudDays,
      load: () => programRepository.getDaysForCloudSync(db),
    }),
    programRepository.getMicrocyclesForCloudSync(db),
    programRepository.getMesocyclesForCloudSync(db),
  ]);
  const localProgramsById = new Map(
    localPrograms.map((program) => [program.program_id, program])
  );
  const localMicrocyclesById = new Map(
    localMicrocycles.map((microcycle) => [microcycle.microcycle_id, microcycle])
  );
  const localMicrocyclesByCloudId = new Map();
  const localMesocyclesById = new Map(
    localMesocycles.map((mesocycle) => [mesocycle.mesocycle_id, mesocycle])
  );
  const localDaysByCloudId = new Map();
  const localDaysBySyncId = new Map();
  const localDaysByRemoteLocalId = new Map();
  const localDaysByLocalId = new Map();
  const localDaysByIdentityKey = new Map();

  for (const localMicrocycle of localMicrocycles) {
    const cloudMicrocycleId = parseCloudMicrocycleId(
      resolveSideBySideCloudId(localMicrocycle, "cloud_microcycle_id")
    );

    if (cloudMicrocycleId !== null) {
      localMicrocyclesByCloudId.set(cloudMicrocycleId, localMicrocycle);
    }
  }

  for (const localDay of localDays) {
    const cloudDayId = parseCloudDayId(
      resolveSideBySideCloudId(localDay, "cloud_day_id")
    );
    const syncId = normalizeSyncId(localDay.sync_id);
    const remoteLocalDayId = resolveDayCloudLocalId(localDay);
    const identityKey =
      normalizeOptionalInteger(localDay.microcycle_id, null) === null
        ? getStandaloneDayIdentityKey(localDay.date)
        : getDayIdentityKey(
            localDay.microcycle_id,
            localDay.weekday ?? localDay.Weekday
          );

    if (cloudDayId !== null) {
      localDaysByCloudId.set(cloudDayId, localDay);
    }

    if (syncId) {
      localDaysBySyncId.set(syncId, localDay);
    }

    if (remoteLocalDayId !== null) {
      localDaysByRemoteLocalId.set(remoteLocalDayId, localDay);
    }

    localDaysByLocalId.set(localDay.day_id, localDay);

    if (identityKey && !localDaysByIdentityKey.has(identityKey)) {
      localDaysByIdentityKey.set(identityKey, localDay);
    }
  }

  // Two phones can each have made a day for the same date. Once both are in the
  // cloud they are two, and both are kept: the workouts of one that is dropped
  // have no day to lie on here, and never arrive. A day that is not uploaded yet
  // joins the one that is there.
  const liveCloudDayIds = new Set(
    (cloudDays ?? []).filter((day) => !isCloudSnapshotDeleted(day)).map((day) => Number(day.id))
  );
  const findDayByIdentity = (cloudDayId, identityKey, isStandalone) => {
    const localDay = identityKey ? localDaysByIdentityKey.get(identityKey) : null;
    const linkedId = resolveSideBySideCloudId(localDay, "cloud_day_id");
    const isAnother = linkedId !== cloudDayId && liveCloudDayIds.has(linkedId);

    return isStandalone && isAnother ? null : localDay;
  };

  let downloadedCount = 0;
  const pendingDeletionAcks = [];

  await withTransaction(db, async () => {
    for (const cloudDay of cloudDays ?? []) {
      const cloudDayId = parseCloudDayId(cloudDay.id);
      const cloudSyncId = normalizeSyncId(cloudDay.sync_id);
      const localDayId = normalizeOptionalInteger(cloudDay.local_day_id, null);
      const cloudMicrocycleId = normalizeOptionalInteger(
        cloudDay.cloud_microcycle_id,
        null
      );
      const isStandaloneCloudDay = cloudMicrocycleId === null;
      let parentMicrocycle = isStandaloneCloudDay
        ? null
        : localMicrocyclesByCloudId.get(cloudMicrocycleId);
      let parentMesocycle = isStandaloneCloudDay
        ? null
        : localMesocyclesById.get(parentMicrocycle?.mesocycle_id);
      const comparableCloudDay = getComparableDaySnapshot(cloudDay);
      const parentProgram = localProgramsById.get(parentMesocycle?.program_id);
      const resolvedCloudDayDate =
        comparableCloudDay.date ??
        (await resolveDayDateFallback(db, {
          programId: parentMesocycle?.program_id,
          programStartDate: parentProgram?.start_date,
          mesocycleNumber: parentMesocycle?.mesocycle_number,
          microcycleNumber: parentMicrocycle?.microcycle_number,
          weekday: comparableCloudDay.weekday,
        }));
      const normalizedCloudDay = {
        ...comparableCloudDay,
        date: resolvedCloudDayDate,
      };
      const identityKey = isStandaloneCloudDay
        ? getStandaloneDayIdentityKey(normalizedCloudDay.date)
        : getDayIdentityKey(
            parentMicrocycle?.microcycle_id,
            normalizedCloudDay.weekday
          );

      // Deleted, and gone from here with its parent: only let go of it.
      if (
        !isStandaloneCloudDay &&
        !parentMicrocycle &&
        isLeftoverCloudDelete({
          cloudRow: cloudDay,
          watchedIds,
          localRow:
            localDaysBySyncId.get(cloudSyncId) ??
            localDaysByCloudId.get(cloudDayId),
        })
      ) {
        pendingDeletionAcks.push({
          userId,
          tableName: DAY_CLOUD_TABLE,
          cloudId: cloudDayId,
        });
      }

      if (
        cloudDayId === null ||
        localDayId === null ||
        !normalizedCloudDay.weekday ||
        !normalizedCloudDay.date ||
        (!isStandaloneCloudDay && (!parentMicrocycle || !parentMesocycle))
      ) {
        continue;
      }

      let localDay =
        localDaysByCloudId.get(cloudDayId) ??
        localDaysBySyncId.get(cloudSyncId) ??
        acceptNumberMatch(localDaysByRemoteLocalId.get(localDayId), cloudDay, DAY_CLOUD_TABLE) ??
        acceptNumberMatch(localDaysByLocalId.get(localDayId), cloudDay, DAY_CLOUD_TABLE) ??
        findDayByIdentity(cloudDayId, identityKey, isStandaloneCloudDay) ??
        null;

      if (isCloudSnapshotDeleted(cloudDay)) {
        const deletionAck = {
          userId,
          tableName: DAY_CLOUD_TABLE,
          cloudId: cloudDayId,
        };

        if (isConfirmedCloudDelete(cloudDay)) {
          pendingDeletionAcks.push(deletionAck);
        }

        if (localDay) {
          if (shouldKeepLocalEntityForCloudTombstone(localDay, cloudDay)) {
            await clearInheritedMark(db, {
              tableName: DAY_CLOUD_TABLE,
              localRow: localDay,
              cloudRow: cloudDay,
            });
            continue;
          }

          deletionAck.removedRows = await loadRowsUnder(
            db,
            "day",
            localDay.day_id
          );
          await deleteLocalDayHierarchy(db, localDay.day_id);
          downloadedCount += 1;
        }

        continue;
      }

      // The parent it has here, not always the one the cloud says.
      const cloudParent = parentMicrocycle;

      ({ parent: parentMicrocycle, localRow: localDay } = await settleParent(db, {
        tableName: DAY_CLOUD_TABLE,
        parentTableName: MICROCYCLE_CLOUD_TABLE,
        localRow: localDay,
        cloudRow: cloudDay,
        ownParent: localMicrocyclesById.get(localDay?.microcycle_id),
        cloudParent,
        isCloudNewer: localDay !== null && compareEntitySyncVersions(localDay, cloudDay) < 0,
      }));
      parentMesocycle = localMesocyclesById.get(parentMicrocycle?.mesocycle_id) ?? null;

      if (!localDay) {
        const result = await programRepository.createDayFromCloud(db, {
          cloudDayId,
          remoteLocalDayId: localDayId,
          syncId: cloudSyncId,
          syncVersion: normalizeSyncVersion(cloudDay.sync_version, 0),
          deletedAt: normalizeDeletedAt(cloudDay.deleted_at),
          microcycleId: parentMicrocycle?.microcycle_id ?? null,
          programId: parentMesocycle?.program_id ?? null,
          weekday: normalizedCloudDay.weekday,
          date: normalizedCloudDay.date,
          done: normalizedCloudDay.done,
          isSick: normalizedCloudDay.is_sick,
        });

        const createdDay = {
          day_id: result.lastInsertRowId,
          cloud_day_id: cloudDayId,
          remote_local_day_id: localDayId,
          sync_id: cloudSyncId,
          sync_version: normalizeSyncVersion(cloudDay.sync_version, 0),
          deleted_at: normalizeDeletedAt(cloudDay.deleted_at),
          microcycle_id: parentMicrocycle?.microcycle_id ?? null,
          program_id: parentMesocycle?.program_id ?? null,
          weekday: normalizedCloudDay.weekday,
          date: normalizedCloudDay.date,
          done: normalizedCloudDay.done ? 1 : 0,
          is_sick: normalizedCloudDay.is_sick ? 1 : 0,
          needs_sync: 0,
        };

        localDaysByCloudId.set(cloudDayId, createdDay);
        if (cloudSyncId) {
          localDaysBySyncId.set(cloudSyncId, createdDay);
        }
        localDaysByRemoteLocalId.set(localDayId, createdDay);
        localDaysByLocalId.set(createdDay.day_id, createdDay);
        if (identityKey) {
          localDaysByIdentityKey.set(identityKey, createdDay);
        }
        downloadedCount += 1;
        continue;
      }

      const comparableLocalDay = getComparableDaySnapshot({
        ...localDay,
        cloud_microcycle_id: isStandaloneCloudDay
          ? null
          : parseCloudMicrocycleId(
              resolveSideBySideCloudId(parentMicrocycle, "cloud_microcycle_id")
            ),
      });

      if (Number(localDay.needs_sync) === 1) {
        if (compareEntitySyncVersions(localDay, cloudDay) < 0) {
          const applied = await programRepository.updateDayFromCloud(db, {
            dayId: localDay.day_id,
            expectedSyncVersion: localDay.sync_version,
            cloudDayId,
            remoteLocalDayId: localDayId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudDay.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudDay.deleted_at),
            microcycleId: parentMicrocycle?.microcycle_id ?? null,
            programId: parentMesocycle?.program_id ?? null,
            weekday: normalizedCloudDay.weekday,
            date: normalizedCloudDay.date,
            done: normalizedCloudDay.done,
            isSick: normalizedCloudDay.is_sick,
          });
          downloadedCount += applied ? 1 : 0;
        } else if (areComparableDaysEqual(comparableLocalDay, normalizedCloudDay)) {
          await programRepository.markDaySynced(db, {
            dayId: localDay.day_id,
            expectedSyncVersion: localDay.sync_version,
            cloudDayId,
            remoteLocalDayId: localDayId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudDay.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudDay.deleted_at),
          });
        } else if (
          resolveSideBySideCloudId(localDay, "cloud_day_id") === null ||
          resolveDayCloudLocalId(localDay) !== localDayId ||
          normalizeSyncId(localDay.sync_id) !== cloudSyncId
        ) {
          await programRepository.updateDayCloudIdentity(db, {
            dayId: localDay.day_id,
            cloudDayId,
            remoteLocalDayId: localDayId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudDay.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudDay.deleted_at),
          });
        }
        continue;
      }

      if (areComparableDaysEqual(comparableLocalDay, normalizedCloudDay)) {
        if (
          resolveSideBySideCloudId(localDay, "cloud_day_id") === null ||
          resolveDayCloudLocalId(localDay) !== localDayId ||
          normalizeSyncId(localDay.sync_id) !== cloudSyncId ||
          normalizeSyncVersion(localDay.sync_version, 0) !==
            normalizeSyncVersion(cloudDay.sync_version, 0) ||
          normalizeDeletedAt(localDay.deleted_at) !==
            normalizeDeletedAt(cloudDay.deleted_at)
        ) {
          await programRepository.markDaySynced(db, {
            dayId: localDay.day_id,
            expectedSyncVersion: localDay.sync_version,
            cloudDayId,
            remoteLocalDayId: localDayId,
            syncId: cloudSyncId,
            syncVersion: normalizeSyncVersion(cloudDay.sync_version, 0),
            deletedAt: normalizeDeletedAt(cloudDay.deleted_at),
          });
        }
        continue;
      }

      const applied = await programRepository.updateDayFromCloud(db, {
        dayId: localDay.day_id,
        expectedSyncVersion: localDay.sync_version,
        cloudDayId,
        remoteLocalDayId: localDayId,
        syncId: cloudSyncId,
        syncVersion: normalizeSyncVersion(cloudDay.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudDay.deleted_at),
        microcycleId: parentMicrocycle?.microcycle_id ?? null,
        programId: parentMesocycle?.program_id ?? null,
        weekday: normalizedCloudDay.weekday,
        date: normalizedCloudDay.date,
        done: normalizedCloudDay.done,
        isSick: normalizedCloudDay.is_sick,
      });

      if (!applied) {
        // The user wrote to it since it was read, and that write goes up.
        continue;
      }

      const updatedDay = {
        ...localDay,
        cloud_day_id: cloudDayId,
        remote_local_day_id: localDayId,
        sync_id: cloudSyncId,
        sync_version: normalizeSyncVersion(cloudDay.sync_version, 0),
        deleted_at: normalizeDeletedAt(cloudDay.deleted_at),
        microcycle_id: parentMicrocycle?.microcycle_id ?? null,
        program_id: parentMesocycle?.program_id ?? null,
        weekday: normalizedCloudDay.weekday,
        date: normalizedCloudDay.date,
        done: normalizedCloudDay.done ? 1 : 0,
        is_sick: normalizedCloudDay.is_sick ? 1 : 0,
        needs_sync: 0,
      };

      localDaysByCloudId.set(cloudDayId, updatedDay);
      if (cloudSyncId) {
        localDaysBySyncId.set(cloudSyncId, updatedDay);
      }
      localDaysByRemoteLocalId.set(localDayId, updatedDay);
      localDaysByLocalId.set(localDay.day_id, updatedDay);
      if (identityKey) {
        localDaysByIdentityKey.set(identityKey, updatedDay);
      }
      downloadedCount += 1;
    }
  });

  for (const deletionAck of pendingDeletionAcks) {
    await ackCloudDeletionCascade(deletionAck);
  }

  return downloadedCount;
}

async function syncDaysWithCloudInternal(db) {
  await syncMicrocyclesWithCloud(db);

  const userId = await getAuthenticatedUserId(db);

  if (!userId) {
    return {
      changed: false,
      downloadedCount: 0,
      uploadedCount: 0,
    };
  }

  const deletedCount = await processQueuedDayDeletes(db, userId);
  const initialDownloadedCount = await reconcileDaysFromCloud(db, userId);
  const uploadedCount = await uploadDirtyDays(db, userId);
  // Only worth a second pass when the first pass had something to push. This
  // download exists to collect the ids the cloud assigned to rows we just
  // sent; with nothing sent, it fetches the entire table to learn nothing.
  const finalDownloadedCount =
    uploadedCount > 0 ? await reconcileDaysFromCloud(db, userId) : 0;
  const downloadedCount = initialDownloadedCount + finalDownloadedCount;

  return {
    changed: deletedCount > 0 || uploadedCount > 0 || downloadedCount > 0,
    downloadedCount,
    uploadedCount,
  };
}

export function syncDaysInBackground(db) {
  startBackgroundSync(
    () => syncDaysWithCloud(db),
    "Day cloud sync failed:"
  );
}

export async function syncDaysWithCloud(db) {
  return syncDaysWithCloudInternal(db);
}
