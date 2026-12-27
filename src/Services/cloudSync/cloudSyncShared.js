// Shared plumbing for the cloud sync engine: identity, normalisation, payload
// building and the watcher/cascade bookkeeping every entity needs.
//
// Nothing here calls a sync pipeline, which is what keeps the modules acyclic.
import { t } from "@localization";
import {
  formatDate,
  normalizeIsoDateString,
  normalizeLocalDateString,
  parseCustomDate,
} from "@utils/dateUtils";
import {
  normalizeElapsedDurationSeconds,
  normalizeStoredTimestampSeconds,
  storedTimestampSecondsToMilliseconds,
} from "@utils/timeUtils";
import { supabase } from "@database/supaBaseClient";
import {
  programRepository,
  runningRepository,
  weightliftingRepository,
} from "@repository";
import {
  confirmedDeleteVersion,
  isConfirmedCloudDelete,
  isInheritedCloudDelete,
  normalizeDeletedAt,
  normalizeSyncId,
  normalizeSyncVersion,
  syncIdsAllowSameRecord,
} from "@utils/syncUtils";
import { getStableSyncDeviceId } from "@utils/deviceIdentity";
import { queueCloudDeletesUnder } from "./ownDeletes";
import { keepsCloudRow, letGoOfStaleLink } from "./takenCloudRows";
import { createSetDecimalsCloudColumns } from "@utils/setDecimals";
import { createRestCountedCloudColumn } from "@utils/restCountUp";
import {
  normalizeBooleanFlag,
  normalizeCloudTimeString,
  normalizeDayDate,
  normalizeExerciseName,
  normalizeExerciseVisibleColumns,
  normalizeLastUpdatedMs,
  normalizeOptionalInteger,
  normalizeOptionalText,
  normalizeWeekday,
  resolveDayCloudLocalId,
  resolveExerciseInstanceCloudLocalId,
  resolveMesocycleCloudLocalId,
  resolveProgramCloudLocalId,
  resolveWorkoutTypeInstanceCloudLocalId,
} from "./cloudSyncFields";
// Re-exported so the entity modules keep importing from one place.
export {
  areComparableDaysEqual,
  areComparableExerciseInstancesEqual,
  areComparableMesocyclesEqual,
  areComparableMicrocyclesEqual,
  areComparableProgramsEqual,
  areComparableSetsEqual,
  areComparableWorkoutTypeInstancesEqual,
  buildCloudDayPayload,
  buildCloudExerciseInstancePayload,
  buildCloudMesocyclePayload,
  buildCloudMicrocyclePayload,
  buildCloudProgramPayload,
  buildCloudSetPayload,
  buildCloudWorkoutTypeInstancePayload,
  getComparableDaySnapshot,
  getComparableExerciseInstanceSnapshot,
  getComparableMesocycleSnapshot,
  getComparableMicrocycleSnapshot,
  getComparableProgramSnapshot,
  getComparableSetSnapshot,
  getComparableWorkoutTypeInstanceSnapshot,
  normalizeBooleanFlag,
  normalizeExerciseOrder,
  normalizeOptionalInteger,
  normalizeProgramStatus,
  normalizeWorkoutLabel,
  normalizeWorkoutType,
  resolveDayCloudLocalId,
  resolveExerciseInstanceCloudLocalId,
  resolveMesocycleCloudLocalId,
  resolveProgramCloudLocalId,
  resolveSetCloudLocalId,
  resolveWorkoutTypeInstanceCloudLocalId,
} from "./cloudSyncFields";

export const WEEK_DAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

export const PROGRAM_CLOUD_TABLE = "Program";

export const PROGRAM_CLOUD_SYNC_SELECT =
  "id, user_id, local_program_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, program_name, start_date, status";

export const MESOCYCLE_CLOUD_TABLE = "Mesocycle";

export const MESOCYCLE_CLOUD_SYNC_SELECT =
  "id, user_id, local_mesocycle_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_program_id, mesocycle_number, weeks, focus, done";

export const MICROCYCLE_CLOUD_TABLE = "Microcycle";

export const MICROCYCLE_CLOUD_SYNC_SELECT =
  "id, user_id, local_microcycle_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_mesocycle_id, microcycle_number, focus, done";

export const DAY_CLOUD_TABLE = "Day";

export const DAY_CLOUD_SYNC_SELECT =
  "id, user_id, local_day_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_microcycle_id, weekday, date, done, is_sick";

export const WORKOUT_TYPE_INSTANCE_CLOUD_TABLE = "workout_type_instance";

export const WORKOUT_TYPE_INSTANCE_CLOUD_SYNC_SELECT =
  "id, user_id, local_workout_type_instance_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_day_id, workout_type, date, label, done, is_active, original_start_time, timer_start, elapsed_time, gym_id";

export const EXERCISE_INSTANCE_CLOUD_TABLE = "exercise_instance";

export const EXERCISE_INSTANCE_CLOUD_SYNC_SELECT =
  "id, user_id, local_exercise_instance_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_workout_type_instance_id, exercise_name, exercise_order, sets, visible_columns, note, done";

export const SET_CLOUD_TABLE = "set";

export const SET_CLOUD_SYNC_SELECT =
  "id, user_id, local_set_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_exercise_instance_id, set_number, personal_record, pause, rpe, weight, rm_percentage, reps, done, failed, amrap, set_type, amrap_target, note";

// Whether `set.weight` and `set.rpe` keep decimals in the cloud: they do once
// 20261003090000_a-set-keeps-its-decimals.sql has run, and the app may reach
// users first. One answer per app session, shared by everything that reads or
// writes cloud sets - the set sync, and the workout hydration in
// weightliftingService.js. See @utils/setDecimals.
export const setDecimalColumns = createSetDecimalsCloudColumns({
  onRefused: () =>
    console.info(
      "set.weight and set.rpe are whole numbers in the cloud; sets upload with their decimals cut off until the app restarts, and keep them on the phone."
    ),
});

// `set.rest_counted` - a rest the app counted, not one that was planned -
// comes with 20261005090000_a-set-knows-a-counted-rest.sql, and the app may
// reach users first. The set sync's and the workout hydration's reads and the
// upload go through this handle, which names the column until the cloud says
// it is missing (see @utils/restCountUp). The queued deletes never name it.
export const restCountedColumn = createRestCountedCloudColumn({
  onMissing: () =>
    console.info(
      "set.rest_counted is missing in the cloud; sets sync without it until the app restarts, and the flag stays on the phone."
    ),
});

/**
 * Asks the cloud whether the set columns keep decimals, without writing
 * anything: a filter on 0.5 kg is an empty answer from a numeric column and
 * 22P02 from an integer one. Throws whatever comes back as an error.
 */
export async function probeSetDecimalColumns(userId) {
  const { error } = await supabase
    .from(SET_CLOUD_TABLE)
    .select("id")
    .eq("user_id", userId)
    .eq("weight", 0.5)
    .limit(1);

  if (error) {
    throw error;
  }
}

const SYNC_WATCHERS_CLOUD_TABLE = "sync_local_watchers";

const CLOUD_CHILD_RELATIONSHIPS = {
  [PROGRAM_CLOUD_TABLE]: {
    tableName: MESOCYCLE_CLOUD_TABLE,
    foreignKey: "cloud_program_id",
  },
  [MESOCYCLE_CLOUD_TABLE]: {
    tableName: MICROCYCLE_CLOUD_TABLE,
    foreignKey: "cloud_mesocycle_id",
  },
  [MICROCYCLE_CLOUD_TABLE]: {
    tableName: DAY_CLOUD_TABLE,
    foreignKey: "cloud_microcycle_id",
  },
  [DAY_CLOUD_TABLE]: {
    tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
    foreignKey: "cloud_day_id",
  },
  [WORKOUT_TYPE_INSTANCE_CLOUD_TABLE]: {
    tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
    foreignKey: "cloud_workout_type_instance_id",
  },
  [EXERCISE_INSTANCE_CLOUD_TABLE]: {
    tableName: SET_CLOUD_TABLE,
    foreignKey: "cloud_exercise_instance_id",
  },
};

export function getWeekdayLabel(date) {
  return WEEK_DAYS[(date.getDay() + 6) % 7] ?? WEEK_DAYS[0];
}

export function isWorkoutLive(workout) {
  const timerStartSeconds = normalizeStoredTimestampSeconds(workout?.timer_start);

  return (
    Number(workout?.done) !== 1 &&
    (Number(workout?.is_active) === 1 || timerStartSeconds !== null)
  );
}

export function formatElapsedWorkoutDetail(workout) {
  const storedElapsedSeconds = normalizeElapsedDurationSeconds(
    workout?.elapsed_time,
    0
  );
  const timerStartSeconds = normalizeStoredTimestampSeconds(workout?.timer_start);
  const runningElapsedSeconds =
    timerStartSeconds !== null
      ? Math.max(0, Math.trunc(Date.now() / 1000) - timerStartSeconds)
      : 0;
  const totalElapsedSeconds = storedElapsedSeconds + runningElapsedSeconds;
  const totalElapsedMinutes = Math.max(1, Math.floor(totalElapsedSeconds / 60));

  return t("friends.status.minutesIn", { count: totalElapsedMinutes });
}

export function parseCloudProgramId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

export function resolveSideBySideCloudId(entity, legacyCloudIdColumn) {
  return normalizeOptionalInteger(
    entity?.cloud_id ?? entity?.[legacyCloudIdColumn],
    null
  );
}

function getEntitySyncState(entity) {
  return {
    sync_id: normalizeSyncId(entity?.sync_id),
    sync_version: normalizeSyncVersion(entity?.sync_version, 0),
    deleted_at: normalizeDeletedAt(entity?.deleted_at),
    last_updated_ms: normalizeLastUpdatedMs(
      entity?.last_updated,
      entity?.sync_version
    ),
    is_deleting: normalizeBooleanFlag(entity?.is_deleting),
  };
}

export function isCloudSnapshotDeleted(entity) {
  const syncState = getEntitySyncState(entity);
  return syncState.is_deleting || syncState.deleted_at !== null;
}

export function compareEntitySyncVersions(localEntity, cloudEntity) {
  const localSyncState = getEntitySyncState(localEntity);
  const cloudSyncState = getEntitySyncState(cloudEntity);
  const localLastUpdated = localSyncState.last_updated_ms;
  const cloudLastUpdated = cloudSyncState.last_updated_ms;

  if (localLastUpdated !== null && cloudLastUpdated !== null) {
    if (localLastUpdated === cloudLastUpdated) {
      return 0;
    }

    return localLastUpdated > cloudLastUpdated ? 1 : -1;
  }

  const localSyncVersion = localSyncState.sync_version;
  const cloudSyncVersion = cloudSyncState.sync_version;

  if (localSyncVersion === cloudSyncVersion) {
    return 0;
  }

  return localSyncVersion > cloudSyncVersion ? 1 : -1;
}

export function parseCloudMesocycleId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

export function parseCloudMicrocycleId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

export async function resolveDayDateFallback(
  db,
  { programId, programStartDate, mesocycleNumber, microcycleNumber, weekday }
) {
  const normalizedStartDate = normalizeLocalDateString(programStartDate);
  const normalizedWeekday = normalizeWeekday(weekday);
  const weekdayIndex = WEEK_DAYS.indexOf(normalizedWeekday);

  if (
    !normalizedStartDate ||
    weekdayIndex < 0 ||
    !Number.isFinite(Number(programId)) ||
    !Number.isFinite(Number(mesocycleNumber)) ||
    !Number.isFinite(Number(microcycleNumber))
  ) {
    return null;
  }

  const weeksBeforeResult = await getWeeksBeforeMesocycle(db, {
    programId,
    mesocycleNumber,
  });
  const weeksBefore = Number(weeksBeforeResult?.total_weeks) || 0;
  const date = parseCustomDate(normalizedStartDate);
  const daysOffset =
    (weeksBefore + Number(microcycleNumber) - 1) * 7 + weekdayIndex;

  date.setDate(date.getDate() + daysOffset);
  return formatDate(date);
}

export function parseCloudDayId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

export async function ensureProgramCloudIdentity(db, userId, localProgram) {
  const remoteLocalProgramId = resolveProgramCloudLocalId(localProgram);
  const syncId = normalizeSyncId(localProgram?.sync_id);
  const currentCloudProgramId = parseCloudProgramId(
    resolveSideBySideCloudId(localProgram, "cloud_program_id")
  );

  if (!localProgram) {
    return null;
  }

  const cloudProgram = await findCloudRecordByIdentity({
    db,
    localRow: localProgram,
    tableName: PROGRAM_CLOUD_TABLE,
    selectColumns: PROGRAM_CLOUD_SYNC_SELECT,
    userId,
    cloudId: currentCloudProgramId,
    syncId,
    legacyLocalId: remoteLocalProgramId,
    legacyLocalIdColumn: "local_program_id",
  });

  const cloudProgramId = parseCloudProgramId(cloudProgram?.id);

  if (cloudProgramId !== null) {
    const syncedRemoteLocalProgramId =
      normalizeOptionalInteger(cloudProgram?.local_program_id, null) ??
      remoteLocalProgramId;

    if (
      currentCloudProgramId !== cloudProgramId ||
      resolveProgramCloudLocalId(localProgram) !== syncedRemoteLocalProgramId ||
      syncId !== normalizeSyncId(cloudProgram?.sync_id) ||
      normalizeSyncVersion(localProgram?.sync_version, 0) !==
        normalizeSyncVersion(cloudProgram?.sync_version, 0) ||
      normalizeDeletedAt(localProgram?.deleted_at) !==
        normalizeDeletedAt(cloudProgram?.deleted_at)
    ) {
      await programRepository.updateProgramCloudIdentity(db, {
        programId: localProgram.program_id,
        cloudProgramId,
        remoteLocalProgramId: syncedRemoteLocalProgramId,
        syncId: normalizeSyncId(cloudProgram?.sync_id),
        syncVersion: normalizeSyncVersion(cloudProgram?.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudProgram?.deleted_at),
      });
    }

    return cloudProgramId;
  }

  if (
    resolveSideBySideCloudId(localProgram, "cloud_program_id") !== null ||
    Number(localProgram.needs_sync) !== 1
  ) {
    await programRepository.markProgramForCloudResync(db, {
      programId: localProgram.program_id,
    });
  }

  return null;
}

export async function ensureMesocycleCloudIdentity(db, userId, localMesocycle) {
  const remoteLocalMesocycleId = resolveMesocycleCloudLocalId(localMesocycle);
  const syncId = normalizeSyncId(localMesocycle?.sync_id);
  const currentCloudMesocycleId = parseCloudMesocycleId(
    resolveSideBySideCloudId(localMesocycle, "cloud_mesocycle_id")
  );

  if (!localMesocycle) {
    return null;
  }

  const cloudMesocycle = await findCloudRecordByIdentity({
    db,
    localRow: localMesocycle,
    tableName: MESOCYCLE_CLOUD_TABLE,
    selectColumns: MESOCYCLE_CLOUD_SYNC_SELECT,
    userId,
    cloudId: currentCloudMesocycleId,
    syncId,
    legacyLocalId: remoteLocalMesocycleId,
    legacyLocalIdColumn: "local_mesocycle_id",
  });

  const cloudMesocycleId = parseCloudMesocycleId(cloudMesocycle?.id);

  if (cloudMesocycleId !== null) {
    const syncedRemoteLocalMesocycleId =
      normalizeOptionalInteger(cloudMesocycle?.local_mesocycle_id, null) ??
      remoteLocalMesocycleId;

    if (
      currentCloudMesocycleId !== cloudMesocycleId ||
      resolveMesocycleCloudLocalId(localMesocycle) !==
        syncedRemoteLocalMesocycleId ||
      syncId !== normalizeSyncId(cloudMesocycle?.sync_id) ||
      normalizeSyncVersion(localMesocycle?.sync_version, 0) !==
        normalizeSyncVersion(cloudMesocycle?.sync_version, 0) ||
      normalizeDeletedAt(localMesocycle?.deleted_at) !==
        normalizeDeletedAt(cloudMesocycle?.deleted_at)
    ) {
      await programRepository.updateMesocycleCloudIdentity(db, {
        mesocycleId: localMesocycle.mesocycle_id,
        cloudMesocycleId,
        remoteLocalMesocycleId: syncedRemoteLocalMesocycleId,
        syncId: normalizeSyncId(cloudMesocycle?.sync_id),
        syncVersion: normalizeSyncVersion(cloudMesocycle?.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudMesocycle?.deleted_at),
      });
    }

    return cloudMesocycleId;
  }

  if (
    resolveSideBySideCloudId(localMesocycle, "cloud_mesocycle_id") !== null ||
    Number(localMesocycle.needs_sync) !== 1
  ) {
    await programRepository.markMesocycleForCloudResync(db, {
      mesocycleId: localMesocycle.mesocycle_id,
    });
  }

  return null;
}

export async function ensureMicrocycleCloudIdentity(db, userId, localMicrocycle) {
  const localMicrocycleId = normalizeOptionalInteger(
    localMicrocycle?.microcycle_id,
    null
  );
  const syncId = normalizeSyncId(localMicrocycle?.sync_id);
  const currentCloudMicrocycleId = parseCloudMicrocycleId(
    resolveSideBySideCloudId(localMicrocycle, "cloud_microcycle_id")
  );

  if (!localMicrocycle) {
    return null;
  }

  const cloudMicrocycle = await findCloudRecordByIdentity({
    db,
    localRow: localMicrocycle,
    tableName: MICROCYCLE_CLOUD_TABLE,
    selectColumns: MICROCYCLE_CLOUD_SYNC_SELECT,
    userId,
    cloudId: currentCloudMicrocycleId,
    syncId,
    legacyLocalId: localMicrocycleId,
    legacyLocalIdColumn: "local_microcycle_id",
  });

  const cloudMicrocycleId = parseCloudMicrocycleId(cloudMicrocycle?.id);

  if (cloudMicrocycleId !== null) {
    if (
      currentCloudMicrocycleId !== cloudMicrocycleId ||
      syncId !== normalizeSyncId(cloudMicrocycle?.sync_id) ||
      normalizeSyncVersion(localMicrocycle?.sync_version, 0) !==
        normalizeSyncVersion(cloudMicrocycle?.sync_version, 0) ||
      normalizeDeletedAt(localMicrocycle?.deleted_at) !==
        normalizeDeletedAt(cloudMicrocycle?.deleted_at)
    ) {
      await programRepository.updateMicrocycleCloudIdentity(db, {
        microcycleId: localMicrocycle.microcycle_id,
        cloudMicrocycleId,
        syncId: normalizeSyncId(cloudMicrocycle?.sync_id),
        syncVersion: normalizeSyncVersion(cloudMicrocycle?.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudMicrocycle?.deleted_at),
      });
    }

    return cloudMicrocycleId;
  }

  if (
    resolveSideBySideCloudId(localMicrocycle, "cloud_microcycle_id") !== null ||
    Number(localMicrocycle.needs_sync) !== 1
  ) {
    await programRepository.markMicrocycleForCloudResync(db, {
      microcycleId: localMicrocycle.microcycle_id,
    });
  }

  return null;
}

export async function ensureDayCloudIdentity(db, userId, localDay) {
  const remoteLocalDayId = resolveDayCloudLocalId(localDay);
  const syncId = normalizeSyncId(localDay?.sync_id);
  const currentCloudDayId = parseCloudDayId(
    resolveSideBySideCloudId(localDay, "cloud_day_id")
  );

  if (!localDay) {
    return null;
  }

  const cloudDay = await findCloudRecordByIdentity({
    db,
    localRow: localDay,
    tableName: DAY_CLOUD_TABLE,
    selectColumns: DAY_CLOUD_SYNC_SELECT,
    userId,
    cloudId: currentCloudDayId,
    syncId,
    legacyLocalId: remoteLocalDayId,
    legacyLocalIdColumn: "local_day_id",
  });

  const cloudDayId = parseCloudDayId(cloudDay?.id);

  if (cloudDayId !== null) {
    const syncedRemoteLocalDayId =
      normalizeOptionalInteger(cloudDay?.local_day_id, null) ??
      remoteLocalDayId;

    if (
      currentCloudDayId !== cloudDayId ||
      resolveDayCloudLocalId(localDay) !== syncedRemoteLocalDayId ||
      syncId !== normalizeSyncId(cloudDay?.sync_id) ||
      normalizeSyncVersion(localDay?.sync_version, 0) !==
        normalizeSyncVersion(cloudDay?.sync_version, 0) ||
      normalizeDeletedAt(localDay?.deleted_at) !==
        normalizeDeletedAt(cloudDay?.deleted_at)
    ) {
      await programRepository.updateDayCloudIdentity(db, {
        dayId: localDay.day_id,
        cloudDayId,
        remoteLocalDayId: syncedRemoteLocalDayId,
        syncId: normalizeSyncId(cloudDay?.sync_id),
        syncVersion: normalizeSyncVersion(cloudDay?.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudDay?.deleted_at),
      });
    }

    return cloudDayId;
  }

  if (
    resolveSideBySideCloudId(localDay, "cloud_day_id") !== null ||
    Number(localDay.needs_sync) !== 1
  ) {
    await programRepository.markDayForCloudResync(db, {
      dayId: localDay.day_id,
    });
  }

  return null;
}

export async function ensureWorkoutTypeInstanceCloudIdentity(db, userId, localWorkout) {
  const remoteLocalWorkoutTypeInstanceId =
    resolveWorkoutTypeInstanceCloudLocalId(localWorkout);
  const syncId = normalizeSyncId(localWorkout?.sync_id);
  const currentCloudWorkoutTypeInstanceId = parseCloudWorkoutTypeInstanceId(
    resolveSideBySideCloudId(
      localWorkout,
      "cloud_workout_type_instance_id"
    )
  );

  if (!localWorkout) {
    return null;
  }

  const cloudWorkout = await findCloudRecordByIdentity({
    db,
    localRow: localWorkout,
    tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
    selectColumns: WORKOUT_TYPE_INSTANCE_CLOUD_SYNC_SELECT,
    userId,
    cloudId: currentCloudWorkoutTypeInstanceId,
    syncId,
    legacyLocalId: remoteLocalWorkoutTypeInstanceId,
    legacyLocalIdColumn: "local_workout_type_instance_id",
  });

  const cloudWorkoutTypeInstanceId = parseCloudWorkoutTypeInstanceId(
    cloudWorkout?.id
  );

  if (cloudWorkoutTypeInstanceId !== null) {
    const syncedRemoteLocalWorkoutTypeInstanceId =
      normalizeOptionalInteger(
        cloudWorkout?.local_workout_type_instance_id,
        null
      ) ?? remoteLocalWorkoutTypeInstanceId;

    if (
      currentCloudWorkoutTypeInstanceId !== cloudWorkoutTypeInstanceId ||
      resolveWorkoutTypeInstanceCloudLocalId(localWorkout) !==
        syncedRemoteLocalWorkoutTypeInstanceId ||
      syncId !== normalizeSyncId(cloudWorkout?.sync_id) ||
      normalizeSyncVersion(localWorkout?.sync_version, 0) !==
        normalizeSyncVersion(cloudWorkout?.sync_version, 0) ||
      normalizeDeletedAt(localWorkout?.deleted_at) !==
        normalizeDeletedAt(cloudWorkout?.deleted_at)
    ) {
      await programRepository.updateWorkoutCloudIdentity(db, {
        workoutId: localWorkout.workout_id,
        cloudWorkoutTypeInstanceId,
        remoteLocalWorkoutTypeInstanceId:
          syncedRemoteLocalWorkoutTypeInstanceId,
        syncId: normalizeSyncId(cloudWorkout?.sync_id),
        syncVersion: normalizeSyncVersion(cloudWorkout?.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudWorkout?.deleted_at),
      });
    }

    return cloudWorkoutTypeInstanceId;
  }

  if (
    parseCloudWorkoutTypeInstanceId(
      resolveSideBySideCloudId(
        localWorkout,
        "cloud_workout_type_instance_id"
      )
    ) !== null ||
    Number(localWorkout.needs_sync) !== 1
  ) {
    await programRepository.markWorkoutForCloudResync(db, {
      workoutId: localWorkout.workout_id,
    });
  }

  return null;
}

/**
 * One cloud lookup per parent, instead of one per child.
 *
 * Every upload loop asks the cloud for its parent's identity before sending a
 * row, and children of the same parent arrive together: twenty-five sets
 * spread over five exercises made twenty-five requests where five would do.
 *
 * The cache lasts for one upload run and is then thrown away, so the repair
 * pass that follows a missing parent looks that parent up again.
 */
export function createParentCloudIdCache(resolveParentCloudId) {
  const cloudIdByParentKey = new Map();

  return async (db, userId, parent, parentKey) => {
    if (parentKey === null || parentKey === undefined) {
      return resolveParentCloudId(db, userId, parent);
    }

    if (!cloudIdByParentKey.has(parentKey)) {
      cloudIdByParentKey.set(
        parentKey,
        await resolveParentCloudId(db, userId, parent)
      );
    }

    return cloudIdByParentKey.get(parentKey);
  };
}

export async function ensureExerciseInstanceCloudIdentity(db, userId, localExercise) {
  const remoteLocalExerciseInstanceId =
    resolveExerciseInstanceCloudLocalId(localExercise);
  const syncId = normalizeSyncId(localExercise?.sync_id);
  const currentCloudExerciseInstanceId = parseCloudExerciseInstanceId(
    resolveSideBySideCloudId(localExercise, "cloud_exercise_instance_id")
  );

  if (!localExercise) {
    return null;
  }

  const cloudExercise = await findCloudRecordByIdentity({
    db,
    localRow: localExercise,
    tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
    selectColumns: EXERCISE_INSTANCE_CLOUD_SYNC_SELECT,
    userId,
    cloudId: currentCloudExerciseInstanceId,
    syncId,
    legacyLocalId: remoteLocalExerciseInstanceId,
    legacyLocalIdColumn: "local_exercise_instance_id",
  });
  const cloudExerciseInstanceId = parseCloudExerciseInstanceId(cloudExercise?.id);

  if (cloudExerciseInstanceId !== null) {
    const syncedRemoteLocalExerciseInstanceId =
      normalizeOptionalInteger(cloudExercise?.local_exercise_instance_id, null) ??
      remoteLocalExerciseInstanceId;

    if (
      currentCloudExerciseInstanceId !== cloudExerciseInstanceId ||
      resolveExerciseInstanceCloudLocalId(localExercise) !==
        syncedRemoteLocalExerciseInstanceId ||
      syncId !== normalizeSyncId(cloudExercise?.sync_id) ||
      normalizeSyncVersion(localExercise?.sync_version, 0) !==
        normalizeSyncVersion(cloudExercise?.sync_version, 0) ||
      normalizeDeletedAt(localExercise?.deleted_at) !==
        normalizeDeletedAt(cloudExercise?.deleted_at)
    ) {
      await weightliftingRepository.updateExerciseCloudIdentity(db, {
        exerciseId: localExercise.exercise_instance_id,
        cloudExerciseInstanceId,
        remoteLocalExerciseInstanceId: syncedRemoteLocalExerciseInstanceId,
        syncId: normalizeSyncId(cloudExercise?.sync_id),
        syncVersion: normalizeSyncVersion(cloudExercise?.sync_version, 0),
        deletedAt: normalizeDeletedAt(cloudExercise?.deleted_at),
      });
    }

    return cloudExerciseInstanceId;
  }

  if (
    resolveSideBySideCloudId(localExercise, "cloud_exercise_instance_id") !==
      null ||
    Number(localExercise.needs_sync) !== 1
  ) {
    await weightliftingRepository.markExerciseForCloudResync(db, {
      exerciseId: localExercise.exercise_instance_id,
    });
  }

  return null;
}

export function getDayIdentityKey(microcycleId, weekday) {
  const normalizedMicrocycleId = normalizeOptionalInteger(microcycleId, null);
  const normalizedWeekday = normalizeWeekday(weekday);

  if (normalizedMicrocycleId === null || normalizedWeekday === null) {
    return null;
  }

  return `${normalizedMicrocycleId}:${normalizedWeekday.toLowerCase()}`;
}

export function getStandaloneDayIdentityKey(date) {
  const normalizedDate = normalizeDayDate(date);

  return normalizedDate ? `standalone:${normalizedDate}` : null;
}

export function parseCloudWorkoutTypeInstanceId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

export function cloudTimeStringToLocalTimestamp(dateValue, timeValue) {
  const normalizedDate = normalizeLocalDateString(dateValue);
  const normalizedTime = normalizeCloudTimeString(timeValue);

  if (!normalizedDate || !normalizedTime) {
    return null;
  }

  const [day, month, year] = normalizedDate.split(".").map(Number);
  const [hours, minutes, seconds] = normalizedTime.split(":").map(Number);
  const date = new Date(year, month - 1, day, hours, minutes, seconds, 0);
  const timestampMs = date.getTime();

  return Number.isNaN(timestampMs) ? null : Math.trunc(timestampMs / 1000);
}

export function parseCloudExerciseInstanceId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

export function serializeExerciseVisibleColumns(value) {
  const normalizedColumns = normalizeExerciseVisibleColumns(value);
  return normalizedColumns ? JSON.stringify(normalizedColumns) : null;
}

export function parseCloudSetId(value) {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : null;
}

async function claimCloudWatcher({ userId, tableName, cloudId, cloudRecord }) {
  const resolvedCloudId = normalizeOptionalInteger(cloudId, null);

  if (
    !userId ||
    !tableName ||
    resolvedCloudId === null ||
    isCloudSnapshotDeleted(cloudRecord)
  ) {
    return;
  }

  const deviceId = await getStableSyncDeviceId();
  const { error } = await supabase
    .from(SYNC_WATCHERS_CLOUD_TABLE)
    .upsert(
      {
        user_id: userId,
        entity_table: tableName,
        entity_id: resolvedCloudId,
        device_id: deviceId,
        last_seen_at: new Date().toISOString(),
      },
      {
        onConflict: "user_id,entity_table,entity_id,device_id",
      }
    );

  if (error) {
    throw error;
  }
}

// PostgREST caps how many rows one response may carry, and the claim below
// reads a device's whole watcher list, so it reads it a page at a time.
const WATCHER_PAGE_SIZE = 1000;

/** The entities this device already watches in one cloud table. */
async function getWatchedEntityIds({ userId, tableName, deviceId }) {
  const watchedEntityIds = new Set();
  let lastEntityId = null;

  for (;;) {
    let query = supabase
      .from(SYNC_WATCHERS_CLOUD_TABLE)
      .select("entity_id")
      .eq("user_id", userId)
      .eq("entity_table", tableName)
      .eq("device_id", deviceId)
      .order("entity_id", { ascending: true })
      .limit(WATCHER_PAGE_SIZE);

    if (lastEntityId !== null) {
      query = query.gt("entity_id", lastEntityId);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    for (const row of data ?? []) {
      const entityId = normalizeOptionalInteger(row?.entity_id, null);

      if (entityId !== null) {
        watchedEntityIds.add(entityId);
        lastEntityId = entityId;
      }
    }

    if ((data?.length ?? 0) < WATCHER_PAGE_SIZE) {
      return watchedEntityIds;
    }
  }
}

/**
 * Records this device holds a live copy of, so the cloud row is not hard
 * deleted until every device has seen the deletion.
 *
 * This used to upsert a row for every record in the download, every sync. A
 * watcher row is what counts - `last_seen_at` is written and never read - and
 * each upsert fires a per-row trigger that recounts the watchers and writes the
 * total back onto the entity. On a full history that was tens of thousands of
 * pointless writes per table per sync, to restate rows that already said the
 * same thing.
 *
 * So it reads what this device already watches and claims only the rest. The
 * set of rows afterwards is identical; in the steady state nothing is written.
 *
 * -> the ids this device watched before, deleted rows among them.
 */
export async function claimCloudWatchers({ userId, tableName, cloudRecords }) {
  if (!cloudRecords?.some((record) => normalizeOptionalInteger(record?.id, null) !== null)) {
    return new Set();
  }

  const claimableEntityIds = [
    ...new Set(
      (cloudRecords ?? [])
        .filter((record) => !isCloudSnapshotDeleted(record))
        .map((record) => normalizeOptionalInteger(record?.id, null))
        .filter((entityId) => entityId !== null)
    ),
  ];

  const deviceId = await getStableSyncDeviceId();
  const watchedEntityIds = await getWatchedEntityIds({
    userId,
    tableName,
    deviceId,
  });
  const unwatchedEntityIds = claimableEntityIds.filter(
    (entityId) => !watchedEntityIds.has(entityId)
  );

  if (!unwatchedEntityIds.length) {
    return watchedEntityIds;
  }

  const now = new Date().toISOString();

  for (
    let start = 0;
    start < unwatchedEntityIds.length;
    start += WATCHER_PAGE_SIZE
  ) {
    const { error } = await supabase
      .from(SYNC_WATCHERS_CLOUD_TABLE)
      .upsert(
        unwatchedEntityIds
          .slice(start, start + WATCHER_PAGE_SIZE)
          .map((entityId) => ({
            user_id: userId,
            entity_table: tableName,
            entity_id: entityId,
            device_id: deviceId,
            last_seen_at: now,
          })),
        {
          onConflict: "user_id,entity_table,entity_id,device_id",
        }
      );

    if (error) {
      throw error;
    }
  }

  return watchedEntityIds;
}

async function hasCloudChildren({ tableName, userId, cloudId }) {
  const childRelationship = CLOUD_CHILD_RELATIONSHIPS[tableName];

  if (!childRelationship) {
    return false;
  }

  const { count, error } = await supabase
    .from(childRelationship.tableName)
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq(childRelationship.foreignKey, cloudId);

  if (error) {
    throw error;
  }

  return Number(count ?? 0) > 0;
}

async function hardDeleteCloudRecordIfReady({ tableName, userId, cloudId }) {
  const resolvedCloudId = normalizeOptionalInteger(cloudId, null);

  if (!userId || !tableName || resolvedCloudId === null) {
    return false;
  }

  const { data: record, error } = await supabase
    .from(tableName)
    .select("id, user_id, is_deleting, local_watchers")
    .eq("id", resolvedCloudId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  if (
    !record ||
    !normalizeBooleanFlag(record.is_deleting) ||
    normalizeOptionalInteger(record.local_watchers, 0) > 0 ||
    (await hasCloudChildren({ tableName, userId, cloudId: resolvedCloudId }))
  ) {
    return false;
  }

  const { error: deleteError } = await supabase
    .from(tableName)
    .delete()
    .eq("id", resolvedCloudId)
    .eq("user_id", userId)
    .eq("is_deleting", true)
    .eq("local_watchers", 0);

  if (deleteError) {
    throw deleteError;
  }

  return true;
}

// What a row says that nothing in the app changes, and what it lies under.
const SAID_IN_CLOUD = {
  set: { parent: EXERCISE_INSTANCE_CLOUD_TABLE, columns: "id, cloud_exercise_instance_id" },
  exercise_instance: {
    parent: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
    columns: "id, exercise_name, cloud_workout_type_instance_id",
  },
  workout_type_instance: { columns: "id, date" },
  Day: { columns: "id, date" },
};

/**
 * Whether the cloud row a delete is about to mark is the row that was deleted
 * here. The ids are not proof: an older build could put a new record in an old
 * one's cloud row, under the same sync id.
 *
 * It is when nobody changed it since this phone had it. If somebody did, it must
 * not say another name, or lie on another date, than the deleted one (`said`,
 * programRepository.noteDeletedRow). A program can move its dates, so there they
 * say nothing. Not known what it said: then it is left. A delete that has to be
 * done again is better than another record lost.
 */
async function isTheDeletedRow({ tableName, userId, cloudRow, said }) {
  if (!SAID_IN_CLOUD[tableName]) {
    return true;
  }

  if (!said) {
    return false;
  }

  if (
    normalizeSyncVersion(said.sync_version, 0) === normalizeSyncVersion(cloudRow.sync_version, 0)
  ) {
    return true;
  }

  const isOutsidePrograms = said.program_id === null && said.microcycle_id === null;
  let level = tableName;
  let id = normalizeOptionalInteger(cloudRow.id, null);

  while (level && id !== null) {
    const { parent, columns } = SAID_IN_CLOUD[level];
    const { data, error } = await supabase
      .from(level)
      .select(columns)
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    const name = normalizeExerciseName(data?.exercise_name)?.toLowerCase();
    const date = normalizeDayDate(data?.date);

    if (
      (name && name !== normalizeExerciseName(said.exercise_name)?.toLowerCase()) ||
      (isOutsidePrograms && date && date !== normalizeDayDate(said.date))
    ) {
      return false;
    }

    id = parent
      ? normalizeOptionalInteger(data?.[CLOUD_CHILD_RELATIONSHIPS[parent].foreignKey], null)
      : null;
    level = parent;
  }

  return true;
}

// The rows under a deleted cloud row, lowest first. `own` says which of them
// are this phone's to delete or to let go of (ownDeletes.js); the parent's
// cloud id alone does not, since another record's rows can lie under it.
// With `mark` a row of its own is deleted here; without it - a pull - rows
// are only let go of, and one nobody has deleted is left as it is. Any other
// row is left to its own pull: letting go of it here could drop it from the
// cloud while this phone still has it, and the delete would never arrive.
async function releaseCloudDescendants({
  tableName,
  userId,
  cloudId,
  own,
  mark,
  deleteRequestedAt = null,
}) {
  const resolvedCloudId = normalizeOptionalInteger(cloudId, null);
  const childRelationship = CLOUD_CHILD_RELATIONSHIPS[tableName];

  if (!userId || resolvedCloudId === null || !childRelationship) {
    return;
  }

  const { data: childRows, error } = await supabase
    .from(childRelationship.tableName)
    .select("id, sync_id, sync_version, deleted_at, is_deleting, delete_requested_at")
    .eq("user_id", userId)
    .eq(childRelationship.foreignKey, resolvedCloudId);

  if (error) {
    throw error;
  }

  for (const childRow of childRows ?? []) {
    const childCloudId = normalizeOptionalInteger(childRow?.id, null);
    const ownRow = own?.find(childRelationship.tableName, childRow) ?? null;
    const isConfirmed = isConfirmedCloudDelete(childRow);

    // A day cannot be deleted from here (ownDeletes.js) and stays as it is. What
    // lies under it still goes, each on its own proof.
    if (
      childCloudId !== null &&
      childRelationship.tableName === DAY_CLOUD_TABLE &&
      !isCloudSnapshotDeleted(childRow)
    ) {
      await releaseCloudDescendants({
        tableName: DAY_CLOUD_TABLE,
        userId,
        cloudId: childCloudId,
        own,
        mark,
        deleteRequestedAt,
      });
      continue;
    }

    if (
      childCloudId === null ||
      !ownRow ||
      !(mark || isCloudSnapshotDeleted(childRow)) ||
      (mark &&
        !isConfirmed &&
        !(await isTheDeletedRow({
          tableName: childRelationship.tableName,
          userId,
          cloudRow: childRow,
          said: ownRow.said,
        })))
    ) {
      continue;
    }

    await releaseCloudDescendants({
      tableName: childRelationship.tableName,
      userId,
      cloudId: childCloudId,
      own,
      mark,
      deleteRequestedAt,
    });

    if (mark && !isConfirmed) {
      const deletedAt = normalizeDeletedAt(ownRow.deletedAt) ?? deleteRequestedAt;
      const { error: updateError } = await supabase
        .from(childRelationship.tableName)
        .update({
          sync_version: confirmedDeleteVersion(
            deletedAt,
            ownRow.syncVersion,
            childRow.sync_version
          ),
          deleted_at: deletedAt,
          last_updated: deletedAt,
          is_deleting: true,
          delete_requested_at: deletedAt,
        })
        .eq("id", childCloudId)
        .eq("user_id", userId);

      if (updateError) {
        throw updateError;
      }
    }

    await ackCloudWatcher({
      userId,
      tableName: childRelationship.tableName,
      cloudId: childCloudId,
    });

    if (mark) {
      // Done here, so its own turn in the queue is not spent on it again.
      await ownRow.done?.();
    }
  }
}

const PARENT_LOOKUP_SIZE = 200;

/**
 * The cloud parents of `childRows` that are another record than the row this
 * phone has under that cloud id. A row new to this phone is not put in there:
 * it is the other record's, and this phone's row only used to be in its place.
 *
 * `localParents` maps a cloud id to the phone's row. Asks the cloud only when
 * there are rows new to this phone.
 */
export async function findForeignParentIds({ tableName, userId, childRows, localParents }) {
  const { tableName: childTableName, foreignKey } = CLOUD_CHILD_RELATIONSHIPS[tableName];
  const parentIds = [
    ...new Set(
      (childRows ?? [])
        .filter((row) => !isCloudSnapshotDeleted(row))
        .map((row) => normalizeOptionalInteger(row?.[foreignKey], null))
        .filter((parentId) => localParents.has(parentId))
    ),
  ];
  const foreignIds = new Set();

  for (let start = 0; start < parentIds.length; start += PARENT_LOOKUP_SIZE) {
    const { data, error } = await supabase
      .from(tableName)
      .select("id, sync_id")
      .eq("user_id", userId)
      .in("id", parentIds.slice(start, start + PARENT_LOOKUP_SIZE));

    if (error) {
      throw new Error(`Could not look up the parents of ${childTableName}: ${error.message}`);
    }

    for (const row of data ?? []) {
      const parentId = normalizeOptionalInteger(row?.id, null);

      if (!syncIdsAllowSameRecord(localParents.get(parentId)?.sync_id, row?.sync_id)) {
        foreignIds.add(parentId);
      }
    }
  }

  return foreignIds;
}

/**
 * Takes back the deletes queued along with a row that is not deleted after
 * all, because another phone changed it since. Without this it would come back
 * to this phone empty.
 */
async function forgetQueuedDeletesUnder({ tableName, userId, cloudId, own }) {
  const childRelationship = CLOUD_CHILD_RELATIONSHIPS[tableName];

  if (!childRelationship || !own) {
    return;
  }

  const { data: childRows, error } = await supabase
    .from(childRelationship.tableName)
    .select("id, sync_id")
    .eq("user_id", userId)
    .eq(childRelationship.foreignKey, cloudId);

  if (error) {
    throw error;
  }

  for (const childRow of childRows ?? []) {
    const ownRow = own.find(childRelationship.tableName, childRow);

    // A day has no queue (ownDeletes.js), but what lies under it has.
    if (ownRow || childRelationship.tableName === DAY_CLOUD_TABLE) {
      await forgetQueuedDeletesUnder({
        tableName: childRelationship.tableName,
        userId,
        cloudId: childRow.id,
        own,
      });
      await ownRow?.done?.();
    }
  }
}

/**
 * Lets go of a row someone deleted, and of what this phone had under it, so
 * the cloud can drop them once every device has. Marks nothing.
 * `removedRows` is what the pull removed with it (loadRowsUnder).
 */
export async function ackCloudDeletionCascade({
  userId,
  tableName,
  cloudId,
  removedRows = null,
}) {
  await releaseCloudDescendants({
    tableName,
    userId,
    cloudId,
    own: removedRows,
    mark: false,
  });
  await ackCloudWatcher({ userId, tableName, cloudId });
}

/**
 * Whether a pull lets go of a deleted row whose parent is not on this phone.
 * The row was removed with its parent, before its own delete was seen here.
 */
export function isLeftoverCloudDelete({ cloudRow, watchedIds, localRow }) {
  const hasItHere =
    localRow && syncIdsAllowSameRecord(localRow.sync_id, cloudRow?.sync_id);

  return (
    !hasItHere &&
    isConfirmedCloudDelete(cloudRow) &&
    Boolean(watchedIds?.has(normalizeOptionalInteger(cloudRow?.id, null)))
  );
}

async function ackCloudWatcher({ userId, tableName, cloudId }) {
  const resolvedCloudId = normalizeOptionalInteger(cloudId, null);

  if (!userId || !tableName || resolvedCloudId === null) {
    return;
  }

  const deviceId = await getStableSyncDeviceId();
  const { error } = await supabase
    .from(SYNC_WATCHERS_CLOUD_TABLE)
    .delete()
    .eq("user_id", userId)
    .eq("entity_table", tableName)
    .eq("entity_id", resolvedCloudId)
    .eq("device_id", deviceId);

  if (error) {
    throw error;
  }

  await hardDeleteCloudRecordIfReady({
    tableName,
    userId,
    cloudId: resolvedCloudId,
  });
}

export async function ensureDefaultDaysForMicrocycle(
  db,
  { microcycleId, programId, mesocycleNumber, microcycleNumber, startDate }
) {
  const existingDays = await programRepository.getDaysByMicrocycle(db, microcycleId);

  if (existingDays.length > 0) {
    return;
  }

  const weeksBefore = await getWeeksBeforeMesocycle(db, {
    programId,
    mesocycleNumber,
  });

  for (let dayIndex = 0; dayIndex < WEEK_DAYS.length; dayIndex += 1) {
    const currentDay = (weeksBefore + microcycleNumber - 1) * 7 + dayIndex;
    const date = parseCustomDate(startDate);

    date.setDate(date.getDate() + currentDay);

    await programRepository.insertDay(db, {
      microcycleId,
      programId,
      weekday: WEEK_DAYS[dayIndex],
      date: formatDate(date),
    });
  }
}

// How many cloud rows sharing one local id are looked through. A local id is
// reused once per database that started over, so a handful is plenty.
const LEGACY_LOCAL_ID_CANDIDATES = 20;

// For a row something is about to be uploaded under. One that is only marked
// because of what it lay under counts as not there: this phone still has it,
// so it goes up again and clears the mark (syncDirtyLocalRowToCloud).
async function findCloudRecordByIdentity(identity) {
  const { record, isLinkStale } = await lookUpCloudRecord(identity);

  if (isInheritedCloudDelete(record)) {
    return null;
  }

  if (record && isLinkStale) {
    await letGoOfStaleLink(identity.db, identity);
  }

  return record;
}

/** Whether the row an upload goes under was itself deleted. */
async function isCloudParentDeleted({ tableName, payload, userId }) {
  const [parentTableName, relationship] =
    Object.entries(CLOUD_CHILD_RELATIONSHIPS).find(
      ([, child]) => child.tableName === tableName
    ) ?? [];
  const parentCloudId = normalizeOptionalInteger(payload?.[relationship?.foreignKey], null);

  if (!parentTableName || parentCloudId === null) {
    return false;
  }

  const { data, error } = await supabase
    .from(parentTableName)
    .select("id, sync_version, deleted_at, is_deleting, delete_requested_at")
    .eq("id", parentCloudId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw error;
  }

  return isConfirmedCloudDelete(data);
}

/**
 * The cloud row this phone's row is, and whether its local number is taken
 * by another row there. -> { record, localNumberTaken, syncId, isLinkStale },
 * with the sync id the phone's row has now, and whether the cloud row it
 * points at is missing: when it gets another, it must let go of that one.
 */
async function lookUpCloudRecord({
  // Both left out by a queued delete, which has no row here any more.
  db = null,
  localRow = null,
  tableName,
  selectColumns,
  userId,
  cloudId = null,
  syncId: knownSyncId = null,
  legacyLocalId = null,
  legacyLocalIdColumn = null,
}) {
  let syncId = knownSyncId;
  // The cloud row the phone's row points at is not there.
  let isLinkStale = false;
  // Whether the phone's row may be uploaded onto this one. If not, the row has
  // let go of it, and may have got a sync id of its own.
  const mayUse = async (cloudRow) => {
    if (!db) {
      return syncIdsAllowSameRecord(syncId, cloudRow.sync_id);
    }

    const answer = await keepsCloudRow(db, { tableName, localRow, cloudRow });
    syncId = answer.syncId;
    return answer.keeps;
  };

  if (cloudId !== null) {
    const { data, error } = await supabase
      .from(tableName)
      .select(selectColumns)
      .eq("id", cloudId)
      .eq("user_id", userId)
      .maybeSingle();

    if (error) {
      throw error;
    }

    // Not when another record lives in that row now: a build from before the
    // local-id guard let a new row take an old one's over, and the old one on
    // the phone still points there. It goes on to its own row, or gets one.
    if (data && (await mayUse(data))) {
      return { record: data, localNumberTaken: false, syncId, isLinkStale };
    }

    // A row that points at none comes as 0 (parseCloudSetId and its like).
    isLinkStale = Boolean(db) && Number(cloudId) > 0 && !data;
  }

  if (syncId) {
    const { data, error } = await supabase
      .from(tableName)
      .select(selectColumns)
      .eq("user_id", userId)
      .eq("sync_id", syncId)
      .order("id", { ascending: true })
      .limit(1);

    if (error) {
      throw error;
    }

    if (data?.[0] && (await mayUse(data[0]))) {
      return { record: data[0], localNumberTaken: false, syncId, isLinkStale };
    }
  }

  // The local id is the last resort, and it is only this phone's number: a
  // phone whose database started over hands out numbers the cloud already
  // holds from the old one. A row found by it is taken only when the phone's own
  // has no sync id. One the cloud holds without a sync id is somebody's old row:
  // an upload on the strength of the number alone would write a new one over it.
  if (legacyLocalIdColumn && legacyLocalId !== null) {
    const { data, error } = await supabase
      .from(tableName)
      .select(selectColumns)
      .eq("user_id", userId)
      .eq(legacyLocalIdColumn, legacyLocalId)
      .order("id", { ascending: true })
      .limit(LEGACY_LOCAL_ID_CANDIDATES);

    if (error) {
      throw error;
    }

    const sameRecord = syncId
      ? null
      : (data ?? []).find((row) => syncIdsAllowSameRecord(syncId, row?.sync_id));

    if (sameRecord) {
      return { record: sameRecord, localNumberTaken: false, syncId, isLinkStale };
    }

    return { record: null, localNumberTaken: (data ?? []).length > 0, syncId, isLinkStale };
  }

  return { record: null, localNumberTaken: false, syncId, isLinkStale };
}

// The cloud keeps each row's local number unique per person: a unique index
// on user_id and local_*_id on every table but "set" (sets are held to the
// same rule here, so no two of a person's rows share a number, which an older
// app's pull would pair up wrongly). A phone whose database started over
// hands out numbers the cloud already holds, so a new row whose number is
// taken gets a spare one. Phones number their rows from 1 up, so a negative
// number is never one a phone hands out; it only has to be unique among this
// person's rows, and a clash is tried again.
const SPARE_LOCAL_NUMBER_TRIES = 3;

function spareLocalNumber() {
  return -(1 + Math.floor(Math.random() * 2_000_000_000));
}

function isLocalNumberClash(error, column) {
  if (!column || String(error?.code ?? "") !== "23505") {
    return false;
  }

  const text = `${error?.message ?? ""} ${error?.details ?? ""}`;

  return text.includes(column) || text.includes("_local_unique");
}

function withoutColumn(payload, column) {
  const { [column]: _dropped, ...rest } = payload;
  return rest;
}

function getCloudMutationPayload(payload) {
  const { user_id: _userId, ...mutationPayload } = payload;
  return mutationPayload;
}

export async function syncDirtyLocalRowToCloud({
  db,
  tableName,
  selectColumns,
  userId,
  localEntity,
  payload: builtPayload,
  cloudId,
  syncId: knownSyncId,
  legacyLocalId = null,
  legacyLocalIdColumn = null,
}) {
  const {
    record: existingCloudRecord,
    localNumberTaken,
    syncId,
    isLinkStale,
  } = await lookUpCloudRecord({
    db,
    localRow: localEntity,
    tableName,
    selectColumns,
    userId,
    cloudId,
    syncId: knownSyncId,
    legacyLocalId,
    legacyLocalIdColumn,
  });

  const payload = { ...builtPayload, sync_id: syncId };

  // An inherited delete mark bumped last_updated and says nothing about the
  // row, so the versions decide - unless what the row goes under was deleted.
  const cloudWins =
    existingCloudRecord &&
    (isInheritedCloudDelete(existingCloudRecord)
      ? normalizeSyncVersion(localEntity?.sync_version, 0) <
          normalizeSyncVersion(existingCloudRecord.sync_version, 0) ||
        (await isCloudParentDeleted({ tableName, payload, userId }))
      : compareEntitySyncVersions(localEntity, existingCloudRecord) < 0);

  if (cloudWins) {
    await claimCloudWatcher({
      userId,
      tableName,
      cloudId: existingCloudRecord.id,
      cloudRecord: existingCloudRecord,
    });

    return {
      uploaded: false,
      cloudWins: true,
      cloudRecord: existingCloudRecord,
    };
  }

  const mutationPayload = getCloudMutationPayload(payload);

  if (existingCloudRecord?.id) {
    // A row's local number does not change once it is in the cloud: this
    // phone's own number may be another row's there.
    const cloudNumber = legacyLocalIdColumn ? existingCloudRecord[legacyLocalIdColumn] : null;
    const updateRow = (changes) =>
      supabase
        .from(tableName)
        .update(changes)
        .eq("id", existingCloudRecord.id)
        .eq("user_id", userId)
        .select(selectColumns)
        .maybeSingle();
    let { data, error } = await updateRow(
      cloudNumber !== null && cloudNumber !== undefined
        ? withoutColumn(mutationPayload, legacyLocalIdColumn)
        : mutationPayload
    );

    if (error && isLocalNumberClash(error, legacyLocalIdColumn)) {
      ({ data, error } = await updateRow(withoutColumn(mutationPayload, legacyLocalIdColumn)));
    }

    if (error) {
      throw error;
    }

    if (data) {
      await claimCloudWatcher({
        userId,
        tableName,
        cloudId: data.id,
        cloudRecord: data,
      });

      if (isLinkStale) {
        await letGoOfStaleLink(db, { tableName, localRow: localEntity });
      }

      return {
        uploaded: true,
        cloudWins: false,
        cloudRecord: data,
      };
    }
  }

  const insertRow = (row) => supabase.from(tableName).insert(row).select(selectColumns).single();
  let { data, error } = await insertRow(
    localNumberTaken ? { ...payload, [legacyLocalIdColumn]: spareLocalNumber() } : payload
  );

  for (
    let tries = 0;
    error && isLocalNumberClash(error, legacyLocalIdColumn) && tries < SPARE_LOCAL_NUMBER_TRIES;
    tries += 1
  ) {
    ({ data, error } = await insertRow({ ...payload, [legacyLocalIdColumn]: spareLocalNumber() }));
  }

  if (error) {
    throw error;
  }

  await claimCloudWatcher({
    userId,
    tableName,
    cloudId: data.id,
    cloudRecord: data,
  });

  if (isLinkStale) {
    await letGoOfStaleLink(db, { tableName, localRow: localEntity });
  }

  return {
    uploaded: true,
    cloudWins: false,
    cloudRecord: data,
  };
}

/**
 * Deletes one queued row in the cloud, and what this phone had under it.
 * `ownDeletes` is the whole queue (loadQueuedDeletes).
 *
 * The row is found by its cloud id or sync id. Not by this phone's number for
 * it: another record can have that number in the cloud, and a delete that
 * cannot tell leaves the row.
 */
export async function applyQueuedCloudDelete({
  tableName,
  selectColumns,
  userId,
  cloudId = null,
  syncId = null,
  ownDeletes = null,
  deletedAt,
  syncVersion,
}) {
  const { record: existingCloudRecord } = await lookUpCloudRecord({
    tableName,
    selectColumns,
    userId,
    cloudId,
    syncId,
  });

  if (!existingCloudRecord?.id) {
    return false;
  }

  const queuedSyncVersion = normalizeSyncVersion(syncVersion, 0);
  const deleteRequestedAt =
    normalizeDeletedAt(deletedAt) ?? new Date().toISOString();
  // An inherited mark is not enough: this row is now deleted for its own sake.
  const isDeletedAlready = isConfirmedCloudDelete(existingCloudRecord);

  if (
    !isDeletedAlready &&
    ownDeletes &&
    !(await isTheDeletedRow({
      tableName,
      userId,
      cloudRow: existingCloudRecord,
      said: ownDeletes.find(tableName, { id: cloudId, sync_id: syncId })?.said,
    }))
  ) {
    return false;
  }

  if (
    !isDeletedAlready &&
    queuedSyncVersion <= normalizeSyncVersion(existingCloudRecord.sync_version, 0)
  ) {
    await forgetQueuedDeletesUnder({
      tableName,
      userId,
      cloudId: existingCloudRecord.id,
      own: ownDeletes,
    });
    return false;
  }

  // What lies under it first: another phone that sees this row deleted then
  // finds the rest deleted too.
  await releaseCloudDescendants({
    tableName,
    userId,
    cloudId: existingCloudRecord.id,
    own: ownDeletes,
    mark: true,
    deleteRequestedAt,
  });

  if (!isDeletedAlready) {
    const { error } = await supabase
      .from(tableName)
      .update({
        sync_id: syncId ?? normalizeSyncId(existingCloudRecord.sync_id),
        sync_version: confirmedDeleteVersion(deleteRequestedAt, queuedSyncVersion),
        deleted_at: deleteRequestedAt,
        last_updated: deleteRequestedAt,
        is_deleting: true,
        delete_requested_at: deleteRequestedAt,
      })
      .eq("id", existingCloudRecord.id)
      .eq("user_id", userId);

    if (error) {
      throw error;
    }
  }

  await ackCloudWatcher({ userId, tableName, cloudId: existingCloudRecord.id });

  return !isDeletedAlready;
}

/**
 * The rows a reconcile must not put back.
 *
 * A sync pass fetches the cloud rows first and writes what it found after.
 * If the user deletes something in between, the pass is still holding a
 * snapshot from before the delete and will re-create the row - and once it is
 * back and marked dirty, the next upload clears the tombstone and the delete
 * is undone for good.
 *
 * The delete queue is the record of what the user removed. Build this from a
 * read taken inside the writing transaction, not alongside the fetch, so a
 * delete that landed while the pass was in flight still counts.
 *
 * All three identities are indexed because a queued delete may only know one
 * of them: a row created on this device has a local id long before the cloud
 * gives it an id.
 */
/**
 * Queues the cloud delete for every set of an exercise that is about to go.
 *
 * Deleting an exercise removed its sets from this device and told the cloud
 * about the exercise alone. The set rows stayed live up there, pointing at an
 * exercise that no longer exists, so anything that brought the exercise back
 * brought them with it - including sets it never had.
 */
export async function queueCloudDeletesForExerciseSets(db, exerciseId) {
  await queueCloudDeletesUnder(db, "exercise", exerciseId);
}

/** The same, one level up: everything under a workout that is about to go. */
export async function queueCloudDeletesForWorkoutChildren(db, workoutId) {
  await queueCloudDeletesUnder(db, "workout", workoutId);
}

export function createPendingDeleteIndex(
  queuedDeletes,
  { cloudIdColumn, localIdColumn }
) {
  const cloudIds = new Set();
  const syncIds = new Set();
  const localIds = new Set();

  for (const queuedDelete of queuedDeletes ?? []) {
    const cloudId = normalizeOptionalInteger(
      queuedDelete?.[cloudIdColumn],
      null
    );
    const syncId = normalizeSyncId(queuedDelete?.sync_id);
    const localId = normalizeOptionalInteger(
      queuedDelete?.[localIdColumn],
      null
    );

    if (cloudId !== null) {
      cloudIds.add(cloudId);
    }

    if (syncId) {
      syncIds.add(syncId);
    }

    if (localId !== null) {
      localIds.add(localId);
    }
  }

  return {
    has({ cloudId = null, syncId = null, localId = null } = {}) {
      return (
        (cloudId !== null && cloudIds.has(cloudId)) ||
        (Boolean(syncId) && syncIds.has(syncId)) ||
        (localId !== null && localIds.has(localId))
      );
    },
  };
}

export function shouldKeepLocalEntityForCloudTombstone(localEntity, cloudEntity) {
  // Another record's tombstone: a newer row took this one's cloud row over
  // (see lookUpCloudRecord), and it is the newer one that was deleted.
  if (
    localEntity &&
    !syncIdsAllowSameRecord(localEntity.sync_id, cloudEntity?.sync_id)
  ) {
    return true;
  }

  // Marked because of what it lies under. If that was this row's own parent,
  // the parent's delete takes the row with it.
  if (localEntity && isInheritedCloudDelete(cloudEntity)) {
    return true;
  }

  return (
    localEntity &&
    Number(localEntity.needs_sync) === 1 &&
    compareEntitySyncVersions(localEntity, cloudEntity) > 0
  );
}

export async function deleteLocalMesocycleHierarchy(db, mesocycleId) {
  await programRepository.deleteSetsByMesocycle(db, mesocycleId);
  await programRepository.deleteExercisesByMesocycle(db, mesocycleId);
  await programRepository.deleteRunsByMesocycle(db, mesocycleId);
  await programRepository.deleteWorkoutsByMesocycle(db, mesocycleId);
  await programRepository.deleteDaysByMesocycle(db, mesocycleId);
  await programRepository.deleteMicrocyclesByMesocycle(db, mesocycleId);
  await weightliftingRepository.deleteRmWeightProgressionsByMesocycle(
    db,
    mesocycleId
  );
  await programRepository.deleteMesocycleById(db, mesocycleId);
}

export async function deleteLocalMicrocycleHierarchy(db, microcycleId) {
  await programRepository.deleteSetsByMicrocycle(db, microcycleId);
  await programRepository.deleteExercisesByMicrocycle(db, microcycleId);
  await programRepository.deleteRunsByMicrocycle(db, microcycleId);
  await programRepository.deleteWorkoutsByMicrocycle(db, microcycleId);
  await programRepository.deleteDaysByMicrocycle(db, microcycleId);
  await programRepository.deleteMicrocycleById(db, microcycleId);
}

export async function deleteLocalWorkoutHierarchy(db, workoutId) {
  await weightliftingRepository.deleteSetsByWorkout(db, workoutId);
  await weightliftingRepository.deleteExercisesByWorkout(db, workoutId);
  await runningRepository.deleteRunSetsByWorkout(db, workoutId);
  await programRepository.deleteWorkoutById(db, workoutId);
}

export async function deleteLocalDayHierarchy(db, dayId) {
  const dayWorkouts = await programRepository.getWorkoutsByDayId(db, dayId);

  for (const dayWorkout of dayWorkouts) {
    await deleteLocalWorkoutHierarchy(db, dayWorkout.workout_id);
  }

  await programRepository.deleteDayById(db, dayId);
}

export async function getWeeksBeforeMesocycle(
  db,
  { programId, mesocycleNumber }
) {
  const row = await programRepository.getWeeksBeforeMesocycle(db, {
    programId,
    mesocycleNumber,
  });

  return row?.total_weeks ?? 0;
}
