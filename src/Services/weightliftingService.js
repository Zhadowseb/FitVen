import { buildExerciseHistoryTable } from "@utils/exerciseHistoryTable";
import { formatRelativeDay, getTodaysDate, normalizeIsoDateString } from "@utils/dateUtils";
import { formatDate, t } from "@localization";
import {
  canBePersonalRecord,
  orderSetsForDisplay,
  resolveSetType,
} from "@utils/setTypes";
import { canLogWeightPerSide } from "@utils/customExercises";
import {
  PER_SIDE,
  createWeightModeCloudColumn,
  normalizeInstanceWeightMode,
  pickTabWeight,
  planWeightModeSwitch,
  resolveWeightMode,
  rmPercentageOf,
  toggleWeight,
  weightAtRmPercentage,
  weightModeOf,
} from "@utils/weightMode";
import {
  createWeightStepCloudColumn,
  recommendWeightStep,
  storedWeightStep,
} from "@utils/weightStep";
import { notifyWorkoutDataChanged } from "@utils/workoutDataEvents";
import {
  programRepository,
  weightliftingRepository,
  workoutRepository,
} from "../Repository";
import {
  getCurrentUserId,
  supabase,
} from "../Database/supaBaseClient";
import * as workoutService from "./workoutService";
import {
  SET_CLOUD_SYNC_SELECT,
  SET_CLOUD_TABLE,
  WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
  compareEntitySyncVersions,
  createPendingDeleteIndex,
  findForeignParentIds,
  getComparableSetSnapshot,
  probeSetDecimalColumns,
  queueCloudDeletesForExerciseSets,
  restCountedColumn,
  setDecimalColumns,
} from "./cloudSync/cloudSyncShared";
import {
  hasSetDecimals,
  resolveCloudSetDecimals,
} from "@utils/setDecimals";
import { carriedRestOf, withKnownRestCounted } from "@utils/restCountUp";
import { withTransaction } from "./shared";
import * as restCountUpService from "./restCountUpService";
import {
  acceptLocalIdMatch,
  isConfirmedCloudDelete,
  syncIdsAllowSameRecord,
  createNextSyncVersion,
  normalizeSyncId,
} from "../Utils/syncUtils";
import { enqueueSync, startBackgroundSync } from "./syncScheduler";
import { syncCustomExercisesInBackground } from "./exerciseService";
import {
  EXERCISE_MUSCLE_GROUPS,
  buildCustomExerciseMuscleMetadata,
  normalizeExerciseMuscleGroupKeys,
  normalizeExerciseMuscleSelection,
  serializeExerciseMuscleSelection,
} from "../Utils/exerciseMuscleGroups";
import {
  classifyWorkoutFromMuscleGroups,
  isWorkoutLabelAutoAssignable,
} from "../Utils/workoutClassification";
import {
  calculateBrzyckiOneRepMax,
  MAX_ESTIMATE_REPS,
} from "../Utils/oneRepMaxUtils";
import { buildLiveWorkoutProgress } from "@utils/liveQuickStart";
import { summarizeWorkoutMuscles } from "@utils/homeSections";
import { notifyWorkoutSetChanged } from "@utils/workoutSetEvents";
import {
  clampSetValue,
  isClampedSetField,
} from "../Utils/setValueLimits";

let dirtyStrengthHierarchyPushScheduled = false;
let dirtyStrengthHierarchyPushNeedsRerun = false;

function pushDirtyStrengthHierarchyInBackground(db) {
  if (dirtyStrengthHierarchyPushScheduled) {
    dirtyStrengthHierarchyPushNeedsRerun = true;
    return;
  }

  dirtyStrengthHierarchyPushScheduled = true;
  startBackgroundSync(
    async () => {
      try {
        do {
          dirtyStrengthHierarchyPushNeedsRerun = false;
          const programServiceModule = await import("./programService");
          await programServiceModule.pushDirtyStrengthHierarchyWithCloud(db);
        } while (dirtyStrengthHierarchyPushNeedsRerun);
      } finally {
        dirtyStrengthHierarchyPushScheduled = false;
      }
    },
    "Strength hierarchy cloud push failed:"
  );
}

function syncExerciseInstancesInBackground(db) {
  pushDirtyStrengthHierarchyInBackground(db);
}

function syncSetsInBackground(db) {
  pushDirtyStrengthHierarchyInBackground(db);
}

// Only the columns a lifter needs on every set. Note, RPE and 1RM% are opt-in
// per exercise via the exercise settings panel.
export const DEFAULT_VISIBLE_COLUMNS = {
  note: false,
  rest: true,
  set: true,
  reps: true,
  rpe: false,
  rm_percentage: false,
  weight: true,
  done: true,
};

const EXERCISE_LIBRARY_TABLE = "Exercise";
const EXERCISE_LIBRARY_NAME_COLUMN = "name";
const EXERCISE_LIBRARY_ID_COLUMN = "id";
const EXERCISE_LIBRARY_SELECT =
  `${EXERCISE_LIBRARY_ID_COLUMN}, ${EXERCISE_LIBRARY_NAME_COLUMN}, nickname, default_visible_columns, official`;
const EXERCISE_FAVOURITE_CLOUD_TABLE = "exercise_favourites";
const EXERCISE_FAVOURITE_CLOUD_SELECT = "exercise_id, is_favourite, updated_at";
const EXERCISE_COLUMN_PREFERENCE_CLOUD_TABLE =
  "exercise_column_preferences";
const EXERCISE_COLUMN_PREFERENCE_CLOUD_SELECT =
  "user_id, exercise_id, visible_columns, updated_at";
// `weight_mode` on both of these (4d) comes with
// 20261002090000_weight-mode-per-instance.sql, and the app may reach a phone
// before it has run. A select or a write that names a missing column fails
// the whole request, so both go through a handle that names it until the
// cloud says it is missing, and then syncs without it until the app restarts
// (the pattern of started_from on workouts; see @utils/weightMode).
const preferenceWeightModeColumn = createWeightModeCloudColumn({
  onMissing: () =>
    console.info(
      "exercise_column_preferences.weight_mode is missing in the cloud; the choice stays on this phone until the app restarts."
    ),
});
// `weight_step` (the step of the weight bar) comes with
// 20261014090000_a-step-per-exercise.sql, and goes through its own handle for
// the same reason, nested inside the weight mode's: each only answers to its
// own missing column.
const preferenceWeightStepColumn = createWeightStepCloudColumn({
  onMissing: () =>
    console.info(
      "exercise_column_preferences.weight_step is missing in the cloud; the step stays on this phone until the app restarts."
    ),
});
const hydrateWeightModeColumn = createWeightModeCloudColumn({
  onMissing: () =>
    console.info(
      "exercise_instance.weight_mode is missing in the cloud; a workout opened from the cloud is read without it."
    ),
});
const LOCAL_EXERCISE_COLUMN_PREFERENCE_USER_ID = "__local__";
const MUSCLE_ACTIVATION_TABLE = "Muscle_Activation";
const MUSCLE_GROUP_TABLE = "muscle_group";
const MUSCLE_GROUP_ASSIGNMENT_TABLE = "muscle_group_assignment";
const BODY_MAP_REGION_TABLE = "body_map_region";
const MUSCLE_BODY_MAP_REGION_TABLE = "muscle_body_map_region";
const FRONT_BODY_MAP_VIEW = "front";
const BACK_BODY_MAP_VIEW = "back";
const UPPER_BODY_MAP_SECTION = "upper";
const LOWER_BODY_MAP_SECTION = "lower";
const PRIMARY_ACTIVATION_LEVEL = "primary";
const SECONDARY_ACTIVATION_LEVEL = "secondary";
const EXERCISE_INSTANCE_CLOUD_TABLE = "exercise_instance";
const EXERCISE_INSTANCE_CLOUD_SELECT =
  "id, local_exercise_instance_id, sync_id, sync_version, deleted_at, last_updated, is_deleting, delete_requested_at, local_watchers, cloud_workout_type_instance_id, exercise_name, exercise_order, sets, visible_columns, note, done";
const CLASSIFIABLE_WORKOUT_TYPES = new Set([
  "Resistance",
  "StrengthTraining",
  "Upperbody",
  "Legs",
]);
const MUSCLE_LOAD_PRIMARY_POINTS = 8;
const MUSCLE_LOAD_SECONDARY_POINTS = 1;
// The label is translated when the chart's points are built, so it follows
// the language; the key is what the totals are stored under.
const MUSCLE_LOAD_GROUPS = [
  { key: "chest", labelKey: "workout.muscleLoad.chest" },
  { key: "shoulder", labelKey: "workout.muscleLoad.shoulder" },
  { key: "back", labelKey: "workout.muscleLoad.back" },
  { key: "arms", labelKey: "workout.muscleLoad.arms" },
  { key: "legs", labelKey: "workout.muscleLoad.legs" },
  { key: "core", labelKey: "workout.muscleLoad.core" },
];
const MUSCLE_LOAD_CATEGORY_BY_GROUP_KEY = {
  chest: "chest",
  shoulders: "shoulder",
  lats: "back",
  traps: "back",
  biceps: "arms",
  triceps: "arms",
  forearms: "arms",
  glutes: "legs",
  quads: "legs",
  hamstrings: "legs",
  calves: "legs",
  adductors: "legs",
  abs: "core",
  obliques: "core",
  "lower-back": "core",
  lower_back: "core",
  "rotator-cuff": "back",
};
const MUSCLE_LOAD_FALLBACK_RULES = [
  {
    patterns: ["lower back", "back extension", "hyperextension"],
    primaryGroupKeys: ["lower-back"],
    secondaryGroupKeys: [],
  },
  {
    patterns: ["bench", "chest", "fly", "flies", "pec", "dumbbell press"],
    primaryGroupKeys: ["chest"],
    secondaryGroupKeys: ["shoulders", "triceps"],
  },
  {
    patterns: ["shoulder", "overhead press", "military press"],
    primaryGroupKeys: ["shoulders"],
    secondaryGroupKeys: ["triceps"],
  },
  {
    patterns: ["row", "pulldown", "pull up", "chin up", "lat"],
    primaryGroupKeys: ["lats", "traps"],
    secondaryGroupKeys: ["biceps"],
  },
  {
    patterns: ["deadlift"],
    primaryGroupKeys: ["glutes", "hamstrings"],
    secondaryGroupKeys: ["lower-back", "traps"],
  },
  {
    patterns: [
      "squat",
      "leg",
      "lunge",
      "quad",
      "hamstring",
      "calf",
      "calves",
      "glute",
      "hip adduction",
      "hip abduction",
    ],
    primaryGroupKeys: ["quads", "glutes", "hamstrings"],
    secondaryGroupKeys: [],
  },
  {
    patterns: ["tricep", "pushdown", "skullcrusher", "skull crusher", "dip"],
    primaryGroupKeys: ["triceps"],
    secondaryGroupKeys: ["chest", "shoulders"],
  },
  {
    patterns: ["bicep", "curl"],
    primaryGroupKeys: ["biceps"],
    secondaryGroupKeys: ["forearms"],
  },
  {
    patterns: ["abs", "ab", "crunch", "sit up", "plank", "core", "oblique"],
    primaryGroupKeys: ["abs", "obliques"],
    secondaryGroupKeys: [],
  },
];

function normalizeOptionalNumber(value) {
  if (value === "" || value === null || value === undefined) {
    return null;
  }

  const normalizedValue =
    typeof value === "string"
      ? value.trim().replace(",", ".").replace(/[^0-9.-]/g, "")
      : value;

  if (normalizedValue === "") {
    return null;
  }

  const parsedValue = Number(normalizedValue);

  return Number.isFinite(parsedValue) ? parsedValue : null;
}

function formatWeightDisplay(value) {
  return Number.isInteger(value) ? `${value}` : value.toFixed(1);
}

function normalizeOptionalInteger(value, fallbackValue = null) {
  if (value === "" || value === null || value === undefined) {
    return fallbackValue;
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? Math.trunc(numericValue) : fallbackValue;
}

function normalizeOptionalText(value) {
  if (typeof value !== "string") {
    return null;
  }

  const normalizedValue = value.trim();
  return normalizedValue.length > 0 ? normalizedValue : null;
}

function normalizeBooleanFlag(value) {
  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "number") {
    return value !== 0;
  }

  if (typeof value === "string") {
    return ["1", "true", "yes"].includes(value.trim().toLowerCase());
  }

  return false;
}

function resolveSideBySideCloudId(entity, legacyCloudIdColumn) {
  return normalizeOptionalInteger(
    entity?.cloud_id ?? entity?.[legacyCloudIdColumn],
    null
  );
}

function isCloudSnapshotDeleting(entity) {
  return (
    normalizeBooleanFlag(entity?.is_deleting) ||
    normalizeOptionalText(entity?.deleted_at) !== null
  );
}

// Twelve, not ten: a rep block commonly runs to twelve, and stopping the
// ladder at ten meant an eleven- or twelve-rep set could never be a record.
const PERSONAL_RECORD_REPS = Array.from(
  { length: MAX_ESTIMATE_REPS },
  (_, index) => index + 1
);
const PERSONAL_RECORD_MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function formatPersonalRecordNumber(value) {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return "--";
  }

  return Number.isInteger(numericValue)
    ? String(numericValue)
    : numericValue.toFixed(1);
}

function parsePersonalRecordSortDate(value) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  const match = trimmedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (!match) {
    return null;
  }

  const [, year, month, day] = match;
  const parsedDate = new Date(Number(year), Number(month) - 1, Number(day));

  if (Number.isNaN(parsedDate.getTime())) {
    return null;
  }

  parsedDate.setHours(0, 0, 0, 0);
  return parsedDate;
}

function comparePersonalRecordDate(left, right) {
  const leftDate = left?.performed_date_sort ?? "";
  const rightDate = right?.performed_date_sort ?? "";

  if (leftDate === rightDate) {
    return Number(left?.sets_id ?? 0) - Number(right?.sets_id ?? 0);
  }

  return leftDate.localeCompare(rightDate);
}

function formatPersonalRecordDate(value) {
  if (typeof value !== "string") {
    return "--";
  }

  const match = value.trim().match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

  if (!match) {
    return value;
  }

  const [, day, month, year] = match;
  const monthLabel = PERSONAL_RECORD_MONTHS[Number(month) - 1] ?? month;

  return `${day} ${monthLabel} '${year.slice(-2)}`;
}

function formatPersonalRecordRelativeDate(sortDateValue) {
  const date = parsePersonalRecordSortDate(sortDateValue);

  if (!date) {
    return null;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const days = Math.max(
    0,
    Math.floor((today.getTime() - date.getTime()) / (1000 * 60 * 60 * 24))
  );

  if (days === 0) {
    return "today";
  }

  if (days < 30) {
    return `${days}d ago`;
  }

  if (days < 365) {
    const months = Math.max(1, Math.floor(days / 30));
    return `${months}mo ago`;
  }

  const years = Math.max(1, Math.floor(days / 365));
  return `${years}y ago`;
}

function normalizePersonalRecordSet(row) {
  const weight = normalizeOptionalNumber(row?.weight);
  const reps = normalizeOptionalInteger(row?.reps);

  return {
    sets_id: row?.sets_id,
    exercise_name: row?.exercise_name,
    weight,
    reps,
    personal_record: normalizeBooleanFlag(row?.personal_record),
    performed_date: row?.performed_date ?? null,
    performed_date_sort: row?.performed_date_sort ?? null,
    workout_id: row?.workout_id ?? null,
    workout_label: row?.workout_label ?? null,
    program_name: row?.program_name ?? null,
  };
}

function isBetterPersonalRecordSet(candidate, currentBest) {
  if (!currentBest) {
    return true;
  }

  if (candidate.weight > currentBest.weight) {
    return true;
  }

  if (candidate.weight < currentBest.weight) {
    return false;
  }

  return comparePersonalRecordDate(candidate, currentBest) < 0;
}

function getPersonalRecordPreviousBestWeight(sets, record) {
  let previousBest = null;

  for (const set of sets) {
    if (
      set.sets_id === record.sets_id ||
      set.reps !== record.reps ||
      comparePersonalRecordDate(set, record) >= 0
    ) {
      continue;
    }

    if (previousBest === null || set.weight > previousBest) {
      previousBest = set.weight;
    }
  }

  return previousBest;
}

function getIsRecentPersonalRecord(record) {
  const date = parsePersonalRecordSortDate(record?.performed_date_sort);

  if (!date) {
    return false;
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const days = Math.floor(
    (today.getTime() - date.getTime()) / (1000 * 60 * 60 * 24)
  );

  return days >= 0 && days <= 14;
}

function isBetterPersonalRecordTrendSet(candidate, currentBest) {
  if (!currentBest) {
    return true;
  }

  if (candidate.estimatedOneRepMax !== currentBest.estimatedOneRepMax) {
    return candidate.estimatedOneRepMax > currentBest.estimatedOneRepMax;
  }

  if (candidate.weight !== currentBest.weight) {
    return candidate.weight > currentBest.weight;
  }

  return comparePersonalRecordDate(candidate, currentBest) > 0;
}

function buildPersonalRecordOneRepMaxTrend(sets) {
  const bestSetByWorkout = new Map();

  for (const set of sets) {
    const estimatedOneRepMax = calculateBrzyckiOneRepMax(
      set.weight,
      set.reps
    );

    if (estimatedOneRepMax === null) {
      continue;
    }

    const workoutKey = set.workout_id ?? `set-${set.sets_id}`;
    const candidate = {
      ...set,
      workoutKey,
      estimatedOneRepMax,
    };
    const currentBest = bestSetByWorkout.get(workoutKey);

    if (isBetterPersonalRecordTrendSet(candidate, currentBest)) {
      bestSetByWorkout.set(workoutKey, candidate);
    }
  }

  const points = [...bestSetByWorkout.values()].sort((left, right) => {
    const dateComparison = comparePersonalRecordDate(left, right);

    if (dateComparison !== 0) {
      return dateComparison;
    }

    return String(left.workoutKey).localeCompare(String(right.workoutKey));
  });

  let bestPoint = null;
  let minEstimatedOneRepMax = null;
  let maxEstimatedOneRepMax = null;

  const formattedPoints = points.map((point, index) => {
    const roundedOneRepMax = Math.round(point.estimatedOneRepMax * 2) / 2;

    if (
      bestPoint === null ||
      point.estimatedOneRepMax > bestPoint.estimatedOneRepMax
    ) {
      bestPoint = point;
    }

    if (
      minEstimatedOneRepMax === null ||
      point.estimatedOneRepMax < minEstimatedOneRepMax
    ) {
      minEstimatedOneRepMax = point.estimatedOneRepMax;
    }

    if (
      maxEstimatedOneRepMax === null ||
      point.estimatedOneRepMax > maxEstimatedOneRepMax
    ) {
      maxEstimatedOneRepMax = point.estimatedOneRepMax;
    }

    return {
      id: `${point.workoutKey}-${point.sets_id}`,
      workoutIndex: index + 1,
      workoutId: point.workout_id,
      setId: point.sets_id,
      workoutLabel: point.workout_label,
      programName: point.program_name,
      weight: point.weight,
      reps: point.reps,
      setDisplay: `${point.reps} x ${formatPersonalRecordNumber(point.weight)} kg`,
      estimatedOneRepMax: point.estimatedOneRepMax,
      estimatedOneRepMaxDisplay: `${formatPersonalRecordNumber(
        roundedOneRepMax
      )} kg`,
      performedDate: point.performed_date,
      performedDateSort: point.performed_date_sort,
      dateDisplay: formatPersonalRecordDate(point.performed_date),
      relativeDateLabel: formatPersonalRecordRelativeDate(
        point.performed_date_sort
      ),
    };
  });

  const bestFormattedPoint = bestPoint
    ? formattedPoints.find(
        (point) => point.setId === bestPoint.sets_id
      ) ?? null
    : null;
  const latestPoint =
    formattedPoints.length > 0
      ? formattedPoints[formattedPoints.length - 1]
      : null;

  return {
    points: formattedPoints,
    pointCount: formattedPoints.length,
    bestPoint: bestFormattedPoint,
    latestPoint,
    minEstimatedOneRepMax,
    maxEstimatedOneRepMax,
  };
}

function buildPersonalRecordExerciseDetail(
  exerciseName,
  rows,
  { includeTrend = true } = {}
) {
  const sets = rows
    .map(normalizePersonalRecordSet)
    .filter(
      (set) =>
        set.exercise_name &&
        Number.isFinite(set.weight) &&
        Number.isFinite(set.reps) &&
        set.reps > 0
    );

  const setsForRecords = sets.filter(
    (set) => set.reps >= 1 && set.reps <= PERSONAL_RECORD_REPS.length
  );
  const recordsByRep = {};
  let bestEstimatedOneRepMax = null;
  let heaviestWeight = null;
  let latestSet = null;

  for (const set of sets) {
    if (heaviestWeight === null || set.weight > heaviestWeight) {
      heaviestWeight = set.weight;
    }

    if (!latestSet || comparePersonalRecordDate(set, latestSet) > 0) {
      latestSet = set;
    }

    const estimatedOneRepMax =
      set.reps <= PERSONAL_RECORD_REPS.length
        ? calculateBrzyckiOneRepMax(set.weight, set.reps)
        : null;

    if (
      estimatedOneRepMax !== null &&
      (bestEstimatedOneRepMax === null ||
        estimatedOneRepMax > bestEstimatedOneRepMax)
    ) {
      bestEstimatedOneRepMax = estimatedOneRepMax;
    }
  }

  for (const set of setsForRecords) {
    const currentBest = recordsByRep[set.reps];

    if (isBetterPersonalRecordSet(set, currentBest)) {
      recordsByRep[set.reps] = set;
    }
  }

  const maxRecordWeight = Math.max(
    ...Object.values(recordsByRep).map((record) => Number(record.weight) || 0),
    0
  );
  const latestRecord = Object.values(recordsByRep).reduce(
    (latest, record) =>
      !latest || comparePersonalRecordDate(record, latest) > 0
        ? record
        : latest,
    null
  );
  const rowsByRep = PERSONAL_RECORD_REPS.map((reps) => {
    const record = recordsByRep[reps] ?? null;

    if (!record) {
      return {
        reps,
        hasRecord: false,
        weight: null,
        weightDisplay: "--",
        progressPercent: 0,
        performedDate: null,
        dateDisplay: "--",
        relativeDateLabel: null,
        isNew: false,
        gainDisplay: null,
      };
    }

    const previousBestWeight = getPersonalRecordPreviousBestWeight(
      setsForRecords,
      record
    );
    const gain =
      previousBestWeight !== null ? record.weight - previousBestWeight : null;

    return {
      reps,
      hasRecord: true,
      setId: record.sets_id,
      weight: record.weight,
      weightDisplay: formatPersonalRecordNumber(record.weight),
      progressPercent:
        maxRecordWeight > 0
          ? Math.max(8, Math.round((record.weight / maxRecordWeight) * 100))
          : 0,
      performedDate: record.performed_date,
      dateDisplay: formatPersonalRecordDate(record.performed_date),
      relativeDateLabel: formatPersonalRecordRelativeDate(
        record.performed_date_sort
      ),
      isNew: record.personal_record || getIsRecentPersonalRecord(record),
      gainDisplay:
        gain !== null && gain > 0
          ? `+${formatPersonalRecordNumber(gain)}`
          : null,
    };
  });
  const completedRecordCount = rowsByRep.filter((row) => row.hasRecord).length;
  const roundedOneRepMax =
    bestEstimatedOneRepMax === null
      ? null
      : Math.round(bestEstimatedOneRepMax * 2) / 2;

  return {
    exerciseName,
    rows: rowsByRep,
    setCount: sets.length,
    completedRecordCount,
    recordSlotCount: PERSONAL_RECORD_REPS.length,
    e1rm: roundedOneRepMax,
    e1rmDisplay:
      roundedOneRepMax === null
        ? "--"
        : `${formatPersonalRecordNumber(roundedOneRepMax)} kg`,
    heaviestWeight,
    heaviestWeightDisplay:
      heaviestWeight === null
        ? "--"
        : `${formatPersonalRecordNumber(heaviestWeight)} kg`,
    latestDateDisplay: latestSet
      ? formatPersonalRecordDate(latestSet.performed_date)
      : "--",
    latestRelativeDateLabel: latestSet
      ? formatPersonalRecordRelativeDate(latestSet.performed_date_sort)
      : null,
    latestRecordDateDisplay: latestRecord
      ? formatPersonalRecordDate(latestRecord.performed_date)
      : "--",
    latestRecordRelativeDateLabel: latestRecord
      ? formatPersonalRecordRelativeDate(latestRecord.performed_date_sort)
      : null,
    oneRepMaxTrend: includeTrend
      ? buildPersonalRecordOneRepMaxTrend(sets)
      : null,
  };
}

/**
 * Which sets are personal records: the set ids that go into `personal_record`.
 *
 * A set is a record at its own rep count, and only there, when it is heavier
 * than every earlier set of the exercise with at least as many reps. A set
 * counts for every rep count below it (the owner's rule, as the Records
 * page's rep ladder has it): after 90 kg × 3, a 90 or an 85 single is no
 * record - 90 for 1 was already done - and a 95 single is. A first set of ten
 * is one record, at ten, not ten records. Equal weight is not a record.
 *
 * Only a set of 1 to 12 reps can hold a record, but a longer set still counts
 * for the twelve below it. "Earlier" is the workout's day, then the set's id.
 * The rows are in the exercise's current weight mode and already record
 * eligible (keepRecordEligible).
 */
function getPersonalRecordSetIds(rows) {
  const sets = rows
    .map(normalizePersonalRecordSet)
    .filter(
      (set) =>
        set.exercise_name &&
        Number.isFinite(set.weight) &&
        Number.isFinite(set.reps) &&
        set.reps >= 1
    );
  const setsByExercise = new Map();

  for (const set of sets) {
    const groupKey = set.exercise_name.trim().toLowerCase();
    const groupSets = setsByExercise.get(groupKey) ?? [];

    groupSets.push(set);
    setsByExercise.set(groupKey, groupSets);
  }

  const recordSetIds = new Set();
  const maxRecordReps = PERSONAL_RECORD_REPS.length;

  for (const groupSets of setsByExercise.values()) {
    const sortedSets = [...groupSets].sort(comparePersonalRecordDate);
    // bestAtLeast[n]: the heaviest weight so far in a set of at least n reps.
    const bestAtLeast = new Array(maxRecordReps + 1).fill(null);

    for (const set of sortedSets) {
      if (set.reps <= maxRecordReps) {
        const bestBefore = bestAtLeast[set.reps];

        if (bestBefore === null || set.weight > bestBefore) {
          const setId = Number(set.sets_id);

          if (Number.isFinite(setId)) {
            recordSetIds.add(setId);
          }
        }
      }

      for (let reps = 1; reps <= Math.min(set.reps, maxRecordReps); reps += 1) {
        if (bestAtLeast[reps] === null || set.weight > bestAtLeast[reps]) {
          bestAtLeast[reps] = set.weight;
        }
      }
    }
  }

  return recordSetIds;
}

// The rows a record may be taken from. A drop set counts toward volume but
// never holds a record: it is the same effort continued at a lighter weight,
// and a best recorded there sits on the easier half of one set.
function keepRecordEligible(rows = []) {
  return rows.filter((row) => canBePersonalRecord(resolveSetType(row)));
}

async function refreshPersonalRecordsForExerciseName(db, exerciseName) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";

  if (!normalizedExerciseName) {
    return [];
  }

  const rows = keepRecordEligible(
    await weightliftingRepository.getCompletedStrengthSetsForPersonalRecords(db, {
      exerciseName: normalizedExerciseName,
    })
  );
  const recordSetIds = getPersonalRecordSetIds(rows);
  const existingFlags =
    await weightliftingRepository.getPersonalRecordFlagsByExerciseName(
      db,
      normalizedExerciseName
    );

  for (const row of existingFlags) {
    const setId = Number(row?.sets_id);

    if (!Number.isFinite(setId)) {
      continue;
    }

    const nextPersonalRecord = recordSetIds.has(setId) ? 1 : 0;

    if (Number(row?.personal_record) === nextPersonalRecord) {
      continue;
    }

    await weightliftingRepository.updateSetPersonalRecord(db, {
      setId,
      personalRecord: nextPersonalRecord,
    });
  }

  return [...recordSetIds];
}

async function refreshPersonalRecordsForSet(db, setId) {
  const exercise = await weightliftingRepository.getExerciseNameBySetId(
    db,
    setId
  );

  return refreshPersonalRecordsForExerciseName(db, exercise?.exercise_name);
}

function normalizeExerciseOrder(value, fallbackValue = 0) {
  const numericValue = normalizeOptionalInteger(value, fallbackValue);
  return Math.max(0, numericValue ?? fallbackValue);
}

function normalizeRequiredId(value, label) {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    throw new Error(t("workout.errors.required", { label }));
  }

  return Math.trunc(numericValue);
}

function getClassificationSetCount(exercise) {
  const plannedSetCount = Math.trunc(Number(exercise?.planned_set_count));

  if (Number.isFinite(plannedSetCount) && plannedSetCount > 0) {
    return plannedSetCount;
  }

  const actualSetCount = Math.trunc(Number(exercise?.actual_set_count));

  if (Number.isFinite(actualSetCount) && actualSetCount > 0) {
    return actualSetCount;
  }

  return 1;
}

function normalizeClassificationNameKey(value) {
  return typeof value === "string" ? value.trim().toLocaleLowerCase() : "";
}

function isCustomClassificationExercise(exercise) {
  return normalizeBooleanFlag(exercise?.is_custom);
}

function isClassifiableWorkoutType(workoutType) {
  return CLASSIFIABLE_WORKOUT_TYPES.has(workoutType);
}

async function resolveOfficialClassificationExerciseIds(exercises) {
  const idsByExerciseInstanceId = new Map();
  const missingNames = [];
  const missingNameSet = new Set();

  for (const exercise of exercises ?? []) {
    if (isCustomClassificationExercise(exercise)) {
      continue;
    }

    const exerciseInstanceId = normalizeOptionalInteger(
      exercise?.exercise_instance_id,
      null
    );
    const cloudExerciseId = normalizeOptionalInteger(
      exercise?.cloud_exercise_id,
      null
    );

    if (exerciseInstanceId === null) {
      continue;
    }

    if (cloudExerciseId !== null) {
      idsByExerciseInstanceId.set(exerciseInstanceId, cloudExerciseId);
      continue;
    }

    const exerciseName =
      typeof exercise?.exercise_name === "string"
        ? exercise.exercise_name.trim()
        : "";
    const nameKey = normalizeClassificationNameKey(exerciseName);

    if (!nameKey || missingNameSet.has(nameKey)) {
      continue;
    }

    missingNameSet.add(nameKey);
    missingNames.push(exerciseName);
  }

  if (missingNames.length === 0) {
    return idsByExerciseInstanceId;
  }

  const { data, error } = await supabase
    .from(EXERCISE_LIBRARY_TABLE)
    .select(`${EXERCISE_LIBRARY_ID_COLUMN}, ${EXERCISE_LIBRARY_NAME_COLUMN}`)
    .in(EXERCISE_LIBRARY_NAME_COLUMN, missingNames);

  if (error) {
    throw error;
  }

  const idsByName = new Map(
    (data ?? [])
      .map((row) => {
        const nameKey = normalizeClassificationNameKey(
          row?.[EXERCISE_LIBRARY_NAME_COLUMN]
        );
        const id = normalizeOptionalInteger(
          row?.[EXERCISE_LIBRARY_ID_COLUMN],
          null
        );

        return nameKey && id !== null ? [nameKey, id] : null;
      })
      .filter(Boolean)
  );

  for (const exercise of exercises ?? []) {
    const exerciseInstanceId = normalizeOptionalInteger(
      exercise?.exercise_instance_id,
      null
    );

    if (
      exerciseInstanceId === null ||
      idsByExerciseInstanceId.has(exerciseInstanceId)
    ) {
      continue;
    }

    const exerciseId = idsByName.get(
      normalizeClassificationNameKey(exercise?.exercise_name)
    );

    if (exerciseId !== undefined) {
      idsByExerciseInstanceId.set(exerciseInstanceId, exerciseId);
    }
  }

  return idsByExerciseInstanceId;
}

function buildClassificationGroupSignals({
  groupRows,
  groupAssignmentRows,
  activationRows,
}) {
  const activeGroupsById = new Map();
  const groupKeysByMuscleId = new Map();
  const signalsByExerciseId = new Map();

  for (const group of groupRows ?? []) {
    const groupId = group?.id;
    const groupKey = normalizeMuscleGroupKey(group?.group_key);

    if (groupId === null || groupId === undefined || !groupKey) {
      continue;
    }

    activeGroupsById.set(groupId, groupKey);
  }

  for (const assignment of groupAssignmentRows ?? []) {
    const groupKey = activeGroupsById.get(assignment?.muscle_group_id);
    const muscleId = assignment?.muscle_id;

    if (!groupKey || muscleId === null || muscleId === undefined) {
      continue;
    }

    const keys = groupKeysByMuscleId.get(muscleId) ?? new Set();
    keys.add(groupKey);
    groupKeysByMuscleId.set(muscleId, keys);
  }

  for (const activation of activationRows ?? []) {
    const exerciseId = activation?.exercise_id;
    const muscleId = activation?.muscle_id;
    const groupKeys = groupKeysByMuscleId.get(muscleId);

    if (
      exerciseId === null ||
      exerciseId === undefined ||
      !groupKeys ||
      groupKeys.size === 0
    ) {
      continue;
    }

    const activationLevel = normalizeActivationLevel(
      activation?.activation_level
    );
    const bucket = signalsByExerciseId.get(exerciseId) ?? {
      primaryGroupKeys: new Set(),
      secondaryGroupKeys: new Set(),
    };

    for (const groupKey of groupKeys) {
      if (activationLevel === PRIMARY_ACTIVATION_LEVEL) {
        bucket.primaryGroupKeys.add(groupKey);
        bucket.secondaryGroupKeys.delete(groupKey);
      } else if (
        activationLevel === SECONDARY_ACTIVATION_LEVEL &&
        !bucket.primaryGroupKeys.has(groupKey)
      ) {
        bucket.secondaryGroupKeys.add(groupKey);
      }
    }

    signalsByExerciseId.set(exerciseId, bucket);
  }

  return new Map(
    [...signalsByExerciseId.entries()].map(([exerciseId, signals]) => [
      exerciseId,
      {
        primaryGroupKeys: [...signals.primaryGroupKeys],
        secondaryGroupKeys: [...signals.secondaryGroupKeys],
      },
    ])
  );
}

async function getOfficialClassificationGroupSignals(exercises) {
  const idsByExerciseInstanceId =
    await resolveOfficialClassificationExerciseIds(exercises);
  const cloudExerciseIds = [...new Set(idsByExerciseInstanceId.values())];

  if (cloudExerciseIds.length === 0) {
    return new Map();
  }

  const activationRows = await fetchMuscleActivations(cloudExerciseIds);

  if (activationRows.length === 0) {
    return new Map();
  }

  const { data: groupRows, error: groupError } = await supabase
    .from(MUSCLE_GROUP_TABLE)
    .select("id, group_key, is_active")
    .eq("is_active", true);

  if (groupError) {
    throw groupError;
  }

  const groupIds = (groupRows ?? [])
    .map((group) => group?.id)
    .filter((id) => id !== null && id !== undefined);

  if (groupIds.length === 0) {
    return new Map();
  }

  const { data: groupAssignmentRows, error: groupAssignmentError } =
    await supabase
      .from(MUSCLE_GROUP_ASSIGNMENT_TABLE)
      .select("muscle_group_id, muscle_id")
      .in("muscle_group_id", groupIds);

  if (groupAssignmentError) {
    throw groupAssignmentError;
  }

  const signalsByCloudExerciseId = buildClassificationGroupSignals({
    groupRows,
    groupAssignmentRows,
    activationRows,
  });
  const signalsByExerciseInstanceId = new Map();

  for (const [exerciseInstanceId, cloudExerciseId] of idsByExerciseInstanceId) {
    const signals = signalsByCloudExerciseId.get(cloudExerciseId);

    if (signals) {
      signalsByExerciseInstanceId.set(exerciseInstanceId, signals);
    }
  }

  return signalsByExerciseInstanceId;
}

function buildClassificationInput(exercises, officialSignalsByExerciseId) {
  const classificationExercises = [];

  for (const exercise of exercises ?? []) {
    const exerciseInstanceId = normalizeOptionalInteger(
      exercise?.exercise_instance_id,
      null
    );
    const plannedSetCount = getClassificationSetCount(exercise);

    if (isCustomClassificationExercise(exercise)) {
      const { primaryKeys, secondaryKeys } = normalizeExerciseMuscleSelection(
        exercise?.custom_muscle_group_keys
      );

      if (primaryKeys.length > 0) {
        classificationExercises.push({
          exerciseName: exercise?.exercise_name,
          plannedSetCount,
          primaryGroupKeys: primaryKeys,
          secondaryGroupKeys: secondaryKeys,
        });
      }

      continue;
    }

    const officialSignals = officialSignalsByExerciseId.get(exerciseInstanceId);

    if (!officialSignals) {
      continue;
    }

    classificationExercises.push({
      exerciseName: exercise?.exercise_name,
      plannedSetCount,
      primaryGroupKeys: officialSignals.primaryGroupKeys,
      secondaryGroupKeys: officialSignals.secondaryGroupKeys,
    });
  }

  return classificationExercises;
}

function createMuscleLoadTotals() {
  return MUSCLE_LOAD_GROUPS.reduce(
    (totals, group) => ({
      ...totals,
      [group.key]: 0,
    }),
    {}
  );
}

function getMuscleLoadCategoryKeys(groupKeys) {
  const categoryKeys = new Set();

  for (const groupKey of groupKeys ?? []) {
    const categoryKey =
      MUSCLE_LOAD_CATEGORY_BY_GROUP_KEY[normalizeMuscleGroupKey(groupKey)];

    if (categoryKey) {
      categoryKeys.add(categoryKey);
    }
  }

  return categoryKeys;
}

function normalizeMuscleLoadExerciseName(value) {
  return typeof value === "string"
    ? value.trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, " ")
    : "";
}

function getFallbackMuscleLoadSignals(exerciseName) {
  const normalizedName = normalizeMuscleLoadExerciseName(exerciseName);

  if (!normalizedName) {
    return null;
  }

  const searchableName = ` ${normalizedName} `;
  const fallbackRule = MUSCLE_LOAD_FALLBACK_RULES.find((rule) =>
    rule.patterns.some((pattern) => searchableName.includes(` ${pattern} `))
  );

  if (!fallbackRule) {
    return null;
  }

  return {
    primaryGroupKeys: fallbackRule.primaryGroupKeys,
    secondaryGroupKeys: fallbackRule.secondaryGroupKeys,
  };
}

function getExerciseMuscleLoadSignals(exercise, officialSignalsByExerciseId) {
  if (isCustomClassificationExercise(exercise)) {
    const { primaryKeys, secondaryKeys } = normalizeExerciseMuscleSelection(
      exercise?.custom_muscle_group_keys
    );

    return {
      primaryGroupKeys: primaryKeys,
      secondaryGroupKeys: secondaryKeys,
    };
  }

  const exerciseInstanceId = normalizeOptionalInteger(
    exercise?.exercise_instance_id,
    null
  );
  const fallbackSignals = getFallbackMuscleLoadSignals(
    exercise?.exercise_name
  );

  return (
    fallbackSignals ??
    officialSignalsByExerciseId.get(exerciseInstanceId) ??
    null
  );
}

function addMuscleLoadScore(totals, categoryKeys, points, setCount) {
  for (const categoryKey of categoryKeys) {
    totals[categoryKey] += points * setCount;
  }
}

function formatMuscleLoadValue(value) {
  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return "0";
  }

  const roundedValue = Math.round(numericValue * 10) / 10;

  return Number.isInteger(roundedValue)
    ? String(roundedValue)
    : roundedValue.toFixed(1);
}

function buildProgramWeeklyMuscleLoadSummary({
  exercises,
  weekCount,
  officialSignalsByExerciseId,
}) {
  const totals = createMuscleLoadTotals();
  const normalizedWeekCount = Math.max(0, Math.trunc(Number(weekCount)) || 0);
  const averageDivisor = Math.max(1, normalizedWeekCount);
  let scoredExerciseCount = 0;

  for (const exercise of exercises ?? []) {
    const signals = getExerciseMuscleLoadSignals(
      exercise,
      officialSignalsByExerciseId
    );

    if (!signals) {
      continue;
    }

    const primaryCategoryKeys = getMuscleLoadCategoryKeys(
      signals.primaryGroupKeys
    );
    const secondaryCategoryKeys = getMuscleLoadCategoryKeys(
      signals.secondaryGroupKeys
    );

    for (const categoryKey of primaryCategoryKeys) {
      secondaryCategoryKeys.delete(categoryKey);
    }

    if (primaryCategoryKeys.size === 0 && secondaryCategoryKeys.size === 0) {
      continue;
    }

    const setCount = getClassificationSetCount(exercise);

    addMuscleLoadScore(
      totals,
      primaryCategoryKeys,
      MUSCLE_LOAD_PRIMARY_POINTS,
      setCount
    );
    addMuscleLoadScore(
      totals,
      secondaryCategoryKeys,
      MUSCLE_LOAD_SECONDARY_POINTS,
      setCount
    );
    scoredExerciseCount += 1;
  }

  const points = MUSCLE_LOAD_GROUPS.map((group) => {
    const totalScore = totals[group.key] ?? 0;
    const averageScore = totalScore / averageDivisor;

    return {
      key: group.key,
      label: t(group.labelKey),
      totalScore,
      averageScore,
      value: averageScore,
      valueDisplay: formatMuscleLoadValue(averageScore),
    };
  });
  const maxValue = Math.max(...points.map((point) => point.value), 0);

  return {
    points,
    weekCount: normalizedWeekCount,
    exerciseCount: exercises?.length ?? 0,
    scoredExerciseCount,
    hasData: scoredExerciseCount > 0 && maxValue > 0,
    maxValue,
  };
}

async function reclassifyWorkoutLabelBestEffort(db, workoutId) {
  try {
    return await reclassifyWorkoutLabel(db, workoutId);
  } catch (error) {
    console.warn("Workout classification failed:", error);
    return {
      changed: false,
      label: null,
      skippedReason: "error",
    };
  }
}

function reclassifyWorkoutLabelInBackground(db, workoutId) {
  if (!workoutId) {
    return;
  }

  void reclassifyWorkoutLabelBestEffort(db, workoutId);
}

function parseVisibleColumns(value) {
  if (value === null || value === undefined || value === "") {
    return { ...DEFAULT_VISIBLE_COLUMNS };
  }

  let parsedValue = value;

  if (typeof value === "string") {
    try {
      parsedValue = JSON.parse(value);
    } catch {
      return { ...DEFAULT_VISIBLE_COLUMNS };
    }
  }

  if (!parsedValue || typeof parsedValue !== "object" || Array.isArray(parsedValue)) {
    return { ...DEFAULT_VISIBLE_COLUMNS };
  }

  const normalizedColumns = { ...DEFAULT_VISIBLE_COLUMNS };

  for (const key of Object.keys(DEFAULT_VISIBLE_COLUMNS)) {
    if (Object.prototype.hasOwnProperty.call(parsedValue, key)) {
      normalizedColumns[key] = Boolean(parsedValue[key]);
    }
  }

  return normalizedColumns;
}

function parseOptionalVisibleColumns(value) {
  const serializedValue = serializeVisibleColumns(value);

  return serializedValue ? parseVisibleColumns(serializedValue) : null;
}

function resolveVisibleColumns(...columnCandidates) {
  for (const columnCandidate of columnCandidates) {
    const parsedColumns = parseOptionalVisibleColumns(columnCandidate);

    if (parsedColumns) {
      return parsedColumns;
    }
  }

  return { ...DEFAULT_VISIBLE_COLUMNS };
}

function areVisibleColumnsEqual(leftColumns, rightColumns) {
  return Object.keys(DEFAULT_VISIBLE_COLUMNS).every(
    (key) => Boolean(leftColumns?.[key]) === Boolean(rightColumns?.[key])
  );
}

function isAppDefaultVisibleColumns(value) {
  const parsedColumns = parseOptionalVisibleColumns(value);

  return parsedColumns
    ? areVisibleColumnsEqual(parsedColumns, DEFAULT_VISIBLE_COLUMNS)
    : false;
}

function serializeVisibleColumns(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  let parsedValue = value;

  if (typeof value === "string") {
    try {
      parsedValue = JSON.parse(value);
    } catch {
      return null;
    }
  }

  if (!parsedValue || typeof parsedValue !== "object" || Array.isArray(parsedValue)) {
    return null;
  }

  const normalizedColumns = {};

  for (const key of Object.keys(DEFAULT_VISIBLE_COLUMNS)) {
    if (Object.prototype.hasOwnProperty.call(parsedValue, key)) {
      normalizedColumns[key] = Boolean(parsedValue[key]);
    }
  }

  return Object.keys(normalizedColumns).length > 0
    ? JSON.stringify(normalizedColumns)
    : null;
}

function normalizeExerciseCatalogEntries(entries) {
  const exerciseMap = new Map();

  for (const entry of entries) {
    const rawName = entry?.name ?? entry?.exercise_name;
    const normalizedName =
      typeof rawName === "string" ? rawName.trim() : "";
    const normalizedNickname =
      typeof entry?.nickname === "string" && entry.nickname.trim() !== ""
        ? entry.nickname.trim()
        : null;
    const cloudExerciseId = normalizeOptionalInteger(
      entry?.cloud_exercise_id ?? entry?.id,
      null
    );
    const defaultVisibleColumns = serializeVisibleColumns(
      entry?.default_visible_columns
    );
    const isOfficial =
      entry?.official === true ||
      Number(entry?.official) === 1 ||
      String(entry?.official).trim().toLocaleLowerCase() === "true";
    const isCustom = Number(entry?.is_custom) === 1;
    // Preserve the primary/secondary split; a plain key list would flatten
    // every secondary muscle into a primary one.
    const customMuscleGroupKeys = serializeExerciseMuscleSelection(
      entry?.custom_muscle_group_keys
    );

    if (!normalizedName) {
      continue;
    }

    exerciseMap.set(normalizedName.toLocaleLowerCase(), {
      cloud_exercise_id: cloudExerciseId,
      name: normalizedName,
      nickname: normalizedNickname,
      default_visible_columns: defaultVisibleColumns,
      official: isOfficial,
      is_custom: isCustom,
      custom_muscle_group_keys: customMuscleGroupKeys,
    });
  }

  return [...exerciseMap.values()].sort((left, right) =>
    left.name.localeCompare(right.name, undefined, {
      sensitivity: "base",
    })
  );
}

function areExerciseCatalogEntriesEqual(left, right) {
  if (left.length !== right.length) {
    return false;
  }

  for (let index = 0; index < left.length; index += 1) {
    if (
      left[index].cloud_exercise_id !== right[index].cloud_exercise_id ||
      left[index].name !== right[index].name ||
      left[index].nickname !== right[index].nickname ||
      left[index].official !== right[index].official ||
      left[index].default_visible_columns !==
        right[index].default_visible_columns
    ) {
      return false;
    }
  }

  return true;
}

// PostgREST hands out at most 1000 rows per response and says nothing when it
// stops there. The catalog's muscle rows passed that on 2026-10-06 (2101 rows
// for 491 exercises), and every exercise past the first 1000 rows came back
// with no muscles. So they are read a page at a time, by id.
const MUSCLE_ACTIVATION_PAGE_SIZE = 1000;

/** Every Muscle_Activation row of these catalog exercises, however many. */
async function fetchMuscleActivations(exerciseIds) {
  const rows = [];
  let lastId = null;

  for (;;) {
    let query = supabase
      .from(MUSCLE_ACTIVATION_TABLE)
      .select("id, exercise_id, muscle_id, activation_level")
      .in("exercise_id", exerciseIds)
      .order("id", { ascending: true })
      .limit(MUSCLE_ACTIVATION_PAGE_SIZE);

    if (lastId !== null) {
      query = query.gt("id", lastId);
    }

    const { data, error } = await query;

    if (error) {
      throw error;
    }

    const page = data ?? [];
    rows.push(...page);

    if (page.length < MUSCLE_ACTIVATION_PAGE_SIZE) {
      return rows;
    }

    lastId = page[page.length - 1].id;
  }
}

function normalizeActivationLevel(activationLevel) {
  return typeof activationLevel === "string"
    ? activationLevel.trim().toLocaleLowerCase()
    : "";
}

function buildExerciseMuscleRoleCounts(activationRows) {
  const exerciseBuckets = new Map();

  for (const activation of activationRows ?? []) {
    const exerciseId = activation?.exercise_id;
    const muscleId = activation?.muscle_id;

    if (!exerciseId || !muscleId) {
      continue;
    }

    const activationLevel = normalizeActivationLevel(activation.activation_level);
    const bucket = exerciseBuckets.get(exerciseId) ?? {
      primary: new Set(),
      secondary: new Set(),
    };

    if (activationLevel === PRIMARY_ACTIVATION_LEVEL) {
      bucket.primary.add(muscleId);
    }

    if (activationLevel === SECONDARY_ACTIVATION_LEVEL) {
      bucket.secondary.add(muscleId);
    }

    exerciseBuckets.set(exerciseId, bucket);
  }

  const countMap = new Map();

  for (const [exerciseId, bucket] of exerciseBuckets.entries()) {
    countMap.set(exerciseId, {
      primary_muscle_count: bucket.primary.size,
      secondary_muscle_count: bucket.secondary.size,
    });
  }

  return countMap;
}

function normalizeMuscleGroupKey(value) {
  return typeof value === "string"
    ? value.trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, "-")
    : "";
}

function buildExerciseGroupMetadata({
  groupRows,
  groupAssignmentRows,
  activationRows,
}) {
  const groupsById = new Map();
  const musclesToGroups = new Map();
  const exerciseBuckets = new Map();

  for (const group of groupRows ?? []) {
    const groupKey = normalizeMuscleGroupKey(group?.group_key);
    const groupName =
      typeof group?.name === "string" && group.name.trim() !== ""
        ? group.name.trim()
        : groupKey;

    if (!group?.id || !groupKey || !groupName) {
      continue;
    }

    groupsById.set(group.id, {
      id: group.id,
      key: groupKey,
      name: groupName,
      displayOrder: Number(group.display_order) || 0,
    });
  }

  for (const row of groupAssignmentRows ?? []) {
    const group = groupsById.get(row?.muscle_group_id);

    if (!group || !row?.muscle_id) {
      continue;
    }

    const existingGroups = musclesToGroups.get(row.muscle_id) ?? [];
    existingGroups.push(group);
    musclesToGroups.set(row.muscle_id, existingGroups);
  }

  for (const activation of activationRows ?? []) {
    const exerciseId = activation?.exercise_id;
    const muscleGroups = musclesToGroups.get(activation?.muscle_id) ?? [];

    if (!exerciseId || muscleGroups.length === 0) {
      continue;
    }

    const exerciseBucket = exerciseBuckets.get(exerciseId) ?? new Map();

    for (const group of muscleGroups) {
      const groupBucket = exerciseBucket.get(group.key) ?? {
        ...group,
        score: 0,
      };

      groupBucket.score += 1;
      exerciseBucket.set(group.key, groupBucket);
    }

    exerciseBuckets.set(exerciseId, exerciseBucket);
  }

  const exerciseGroupMap = new Map();

  for (const [exerciseId, bucket] of exerciseBuckets.entries()) {
    const groups = [...bucket.values()].sort((left, right) => {
      if (right.score !== left.score) {
        return right.score - left.score;
      }

      if (left.displayOrder !== right.displayOrder) {
        return left.displayOrder - right.displayOrder;
      }

      return left.name.localeCompare(right.name);
    });

    exerciseGroupMap.set(exerciseId, {
      primary_group_key: groups[0]?.key ?? null,
      primary_group_name: groups[0]?.name ?? null,
      group_keys: groups.map((group) => group.key),
      group_names: groups.map((group) => group.name),
    });
  }

  return {
    exerciseGroupMap,
  };
}

async function getExerciseGroupMetadata({ exerciseIds, activationRows }) {
  if (exerciseIds.length === 0) {
    return { exerciseGroupMap: new Map() };
  }

  try {
    const { data: groupRows, error: groupError } = await supabase
      .from(MUSCLE_GROUP_TABLE)
      .select("id, group_key, name, display_order, is_active")
      .eq("is_active", true)
      .order("display_order", { ascending: true })
      .order("name", { ascending: true });

    if (groupError) {
      throw groupError;
    }

    const groupIds = (groupRows ?? [])
      .map((group) => group?.id)
      .filter((id) => id !== null && id !== undefined);

    if (groupIds.length === 0) {
      return { exerciseGroupMap: new Map() };
    }

    const { data: groupAssignmentRows, error: groupAssignmentError } =
      await supabase
        .from(MUSCLE_GROUP_ASSIGNMENT_TABLE)
        .select("muscle_group_id, muscle_id")
        .in("muscle_group_id", groupIds);

    if (groupAssignmentError) {
      throw groupAssignmentError;
    }

    return buildExerciseGroupMetadata({
      groupRows,
      groupAssignmentRows,
      activationRows,
    });
  } catch (_error) {
    return { exerciseGroupMap: new Map() };
  }
}

function normalizeBodyMapRegionKey(value) {
  return typeof value === "string"
    ? value.trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, "_")
    : "";
}

function normalizeBodyMapView(value) {
  const normalizedView =
    typeof value === "string" ? value.trim().toLocaleLowerCase() : "";
  const isSupportedView =
    normalizedView === FRONT_BODY_MAP_VIEW ||
    normalizedView === BACK_BODY_MAP_VIEW;

  return isSupportedView ? normalizedView : "";
}

function normalizeBodyMapSection(value) {
  const normalizedSection =
    typeof value === "string" ? value.trim().toLocaleLowerCase() : "";
  const isSupportedSection =
    normalizedSection === UPPER_BODY_MAP_SECTION ||
    normalizedSection === LOWER_BODY_MAP_SECTION;

  return isSupportedSection ? normalizedSection : "";
}

function sortBodyMapRegions(left, right) {
  if (left.bodyView !== right.bodyView) {
    return left.bodyView === FRONT_BODY_MAP_VIEW ? -1 : 1;
  }

  if (left.bodySection !== right.bodySection) {
    return left.bodySection === UPPER_BODY_MAP_SECTION ? -1 : 1;
  }

  return left.name.localeCompare(right.name);
}

function countBodyMapViews(regions) {
  return (regions ?? []).reduce(
    (counts, region) => {
      if (region?.bodyView === FRONT_BODY_MAP_VIEW) {
        counts.front += 1;
      }

      if (region?.bodyView === BACK_BODY_MAP_VIEW) {
        counts.back += 1;
      }

      return counts;
    },
    { front: 0, back: 0 }
  );
}

function chooseBodyMapView({ primaryRegions, secondaryRegions }) {
  const primaryCounts = countBodyMapViews(primaryRegions);

  if (primaryCounts.back > primaryCounts.front) {
    return BACK_BODY_MAP_VIEW;
  }

  if (primaryCounts.front > primaryCounts.back) {
    return FRONT_BODY_MAP_VIEW;
  }

  const secondaryCounts = countBodyMapViews(secondaryRegions);
  const totalBack = primaryCounts.back + secondaryCounts.back;
  const totalFront = primaryCounts.front + secondaryCounts.front;

  return totalBack > totalFront ? BACK_BODY_MAP_VIEW : FRONT_BODY_MAP_VIEW;
}

function countBodyMapSections(regions) {
  return (regions ?? []).reduce(
    (counts, region) => {
      if (region?.bodySection === UPPER_BODY_MAP_SECTION) {
        counts.upper += 1;
      }

      if (region?.bodySection === LOWER_BODY_MAP_SECTION) {
        counts.lower += 1;
      }

      return counts;
    },
    { upper: 0, lower: 0 }
  );
}

function chooseBodyMapSection({ primaryRegions, secondaryRegions }) {
  const primaryCounts = countBodyMapSections(primaryRegions);

  if (primaryCounts.lower > primaryCounts.upper) {
    return LOWER_BODY_MAP_SECTION;
  }

  if (primaryCounts.upper > primaryCounts.lower) {
    return UPPER_BODY_MAP_SECTION;
  }

  const secondaryCounts = countBodyMapSections(secondaryRegions);
  const totalLower = primaryCounts.lower + secondaryCounts.lower;
  const totalUpper = primaryCounts.upper + secondaryCounts.upper;

  return totalLower > totalUpper
    ? LOWER_BODY_MAP_SECTION
    : UPPER_BODY_MAP_SECTION;
}

function getBodyMapRegionKeysForView(regions, bodyView) {
  return (regions ?? [])
    .filter((region) => region.bodyView === bodyView)
    .map((region) => region.key);
}

function buildExerciseBodyMapRegionMetadata({
  regionRows,
  regionAssignmentRows,
  activationRows,
}) {
  const regionsById = new Map();
  const musclesToRegions = new Map();
  const exerciseBuckets = new Map();

  for (const region of regionRows ?? []) {
    const regionKey = normalizeBodyMapRegionKey(region?.region_key);
    const bodyView = normalizeBodyMapView(region?.body_view);
    const bodySection =
      normalizeBodyMapSection(region?.body_section) || UPPER_BODY_MAP_SECTION;
    const name =
      typeof region?.name === "string" && region.name.trim() !== ""
        ? region.name.trim()
        : regionKey;

    if (!region?.id || !regionKey || !bodyView || !name) {
      continue;
    }

    regionsById.set(region.id, {
      id: region.id,
      key: regionKey,
      bodyView,
      bodySection,
      name,
    });
  }

  for (const row of regionAssignmentRows ?? []) {
    const region = regionsById.get(row?.body_map_region_id);

    if (!region || !row?.muscle_id) {
      continue;
    }

    const existingRegions = musclesToRegions.get(row.muscle_id) ?? [];
    existingRegions.push(region);
    musclesToRegions.set(row.muscle_id, existingRegions);
  }

  for (const activation of activationRows ?? []) {
    const exerciseId = activation?.exercise_id;
    const muscleRegions = musclesToRegions.get(activation?.muscle_id) ?? [];

    if (!exerciseId || muscleRegions.length === 0) {
      continue;
    }

    const activationLevel = normalizeActivationLevel(
      activation.activation_level
    );
    const bucket = exerciseBuckets.get(exerciseId) ?? {
      primary: new Map(),
      secondary: new Map(),
    };

    for (const region of muscleRegions) {
      const mapKey = `${region.bodyView}:${region.key}`;

      if (activationLevel === PRIMARY_ACTIVATION_LEVEL) {
        bucket.primary.set(mapKey, region);
      }

      if (activationLevel === SECONDARY_ACTIVATION_LEVEL) {
        bucket.secondary.set(mapKey, region);
      }
    }

    exerciseBuckets.set(exerciseId, bucket);
  }

  const exerciseBodyMapRegionMap = new Map();

  for (const [exerciseId, bucket] of exerciseBuckets.entries()) {
    const primaryRegionKeySet = new Set(bucket.primary.keys());
    const primaryRegions = [...bucket.primary.values()].sort(
      sortBodyMapRegions
    );
    const secondaryRegions = [...bucket.secondary.entries()]
      .filter(([regionKey]) => !primaryRegionKeySet.has(regionKey))
      .map(([, region]) => region)
      .sort(sortBodyMapRegions);
    const bodyMapView = chooseBodyMapView({
      primaryRegions,
      secondaryRegions,
    });
    const primaryPreviewRegions = primaryRegions.filter(
      (region) => region.bodyView === bodyMapView
    );
    const secondaryPreviewRegions = secondaryRegions.filter(
      (region) => region.bodyView === bodyMapView
    );
    const bodyMapSection = chooseBodyMapSection({
      primaryRegions: primaryPreviewRegions,
      secondaryRegions: secondaryPreviewRegions,
    });
    const primaryFrontRegionKeys = getBodyMapRegionKeysForView(
      primaryRegions,
      FRONT_BODY_MAP_VIEW
    );
    const primaryBackRegionKeys = getBodyMapRegionKeysForView(
      primaryRegions,
      BACK_BODY_MAP_VIEW
    );
    const secondaryFrontRegionKeys = getBodyMapRegionKeysForView(
      secondaryRegions,
      FRONT_BODY_MAP_VIEW
    );
    const secondaryBackRegionKeys = getBodyMapRegionKeysForView(
      secondaryRegions,
      BACK_BODY_MAP_VIEW
    );

    exerciseBodyMapRegionMap.set(exerciseId, {
      body_map_view: bodyMapView,
      body_map_section: bodyMapSection,
      primary_body_map_region_keys:
        bodyMapView === BACK_BODY_MAP_VIEW
          ? primaryBackRegionKeys
          : primaryFrontRegionKeys,
      secondary_body_map_region_keys:
        bodyMapView === BACK_BODY_MAP_VIEW
          ? secondaryBackRegionKeys
          : secondaryFrontRegionKeys,
      primary_front_body_map_region_keys: primaryFrontRegionKeys,
      secondary_front_body_map_region_keys: secondaryFrontRegionKeys,
      primary_back_body_map_region_keys: primaryBackRegionKeys,
      secondary_back_body_map_region_keys: secondaryBackRegionKeys,
      primary_body_map_regions: primaryRegions,
      secondary_body_map_regions: secondaryRegions,
    });
  }

  return {
    exerciseBodyMapRegionMap,
  };
}

async function getExerciseBodyMapRegionMetadata({
  exerciseIds,
  activationRows,
}) {
  if (exerciseIds.length === 0) {
    return { exerciseBodyMapRegionMap: new Map() };
  }

  try {
    let { data: regionRows, error: regionError } = await supabase
      .from(BODY_MAP_REGION_TABLE)
      .select("id, region_key, body_view, body_section, name")
      .order("body_view", { ascending: true })
      .order("name", { ascending: true });

    if (regionError) {
      const fallbackResult = await supabase
        .from(BODY_MAP_REGION_TABLE)
        .select("id, region_key, body_view, name")
        .order("body_view", { ascending: true })
        .order("name", { ascending: true });

      regionRows = fallbackResult.data;
      regionError = fallbackResult.error;
    }

    if (regionError) {
      throw regionError;
    }

    const regionIds = (regionRows ?? [])
      .map((region) => region?.id)
      .filter((id) => id !== null && id !== undefined);
    const muscleIds = [
      ...new Set(
        (activationRows ?? [])
          .map((activation) => activation?.muscle_id)
          .filter((id) => id !== null && id !== undefined)
      ),
    ];

    if (regionIds.length === 0 || muscleIds.length === 0) {
      return { exerciseBodyMapRegionMap: new Map() };
    }

    const { data: regionAssignmentRows, error: regionAssignmentError } =
      await supabase
        .from(MUSCLE_BODY_MAP_REGION_TABLE)
        .select("muscle_id, body_map_region_id")
        .in("body_map_region_id", regionIds)
        .in("muscle_id", muscleIds);

    if (regionAssignmentError) {
      throw regionAssignmentError;
    }

    return buildExerciseBodyMapRegionMetadata({
      regionRows,
      regionAssignmentRows,
      activationRows,
    });
  } catch (_error) {
    return { exerciseBodyMapRegionMap: new Map() };
  }
}

async function getDefaultMesocycleProgressionWeight(
  db,
  { programId, mesocycleNumber, exerciseName }
) {
  const parsedMesocycleNumber = Number(mesocycleNumber);

  if (!Number.isFinite(parsedMesocycleNumber) || parsedMesocycleNumber <= 1) {
    return 0;
  }

  const previousProgression =
    await weightliftingRepository.getLatestRmProgressionWeightBeforeMesocycle(
      db,
      {
        programId,
        exerciseName,
        mesocycleNumber: parsedMesocycleNumber,
      }
    );

  if (previousProgression?.progression_weight !== undefined) {
    return Number(previousProgression.progression_weight || 0) + 2.5;
  }

  return (parsedMesocycleNumber - 1) * 2.5;
}

async function getEstimatedWeightForSet(db, setId) {
  const estimatedSet = await weightliftingRepository.getEstimatedWeightBySetId(
    db,
    setId
  );
  const baseEstimatedWeight = normalizeOptionalNumber(
    estimatedSet?.estimated_weight
  );
  const progressionWeight =
    normalizeOptionalNumber(estimatedSet?.progression_weight) ?? 0;
  const adjustedEstimatedWeight = normalizeOptionalNumber(
    estimatedSet?.adjusted_estimated_weight
  );
  const estimatedWeight =
    adjustedEstimatedWeight ??
    (baseEstimatedWeight === null
      ? null
      : baseEstimatedWeight + progressionWeight);

  if (!Number.isFinite(estimatedWeight) || estimatedWeight <= 0) {
    return null;
  }

  return estimatedWeight;
}

function mapExerciseCatalogForDisplay(entries) {
  return entries.map((entry) => ({
    cloud_exercise_id: entry.cloud_exercise_id ?? entry.id ?? null,
    exercise_name: entry.name ?? entry.exercise_name,
    nickname: entry.nickname ?? null,
    default_visible_columns: entry.default_visible_columns ?? null,
    official: Boolean(entry.official),
    is_custom: Boolean(entry.is_custom),
    custom_muscle_group_keys: serializeExerciseMuscleSelection(
      entry.custom_muscle_group_keys
    ),
    primary_muscle_count: Number(entry.primary_muscle_count) || 0,
    secondary_muscle_count: Number(entry.secondary_muscle_count) || 0,
    primary_group_key: entry.primary_group_key ?? null,
    primary_group_name: entry.primary_group_name ?? null,
    group_keys: Array.isArray(entry.group_keys) ? entry.group_keys : [],
    group_names: Array.isArray(entry.group_names) ? entry.group_names : [],
    body_map_view:
      normalizeBodyMapView(entry.body_map_view) || FRONT_BODY_MAP_VIEW,
    body_map_section:
      normalizeBodyMapSection(entry.body_map_section) ||
      UPPER_BODY_MAP_SECTION,
    primary_body_map_region_keys: Array.isArray(
      entry.primary_body_map_region_keys
    )
      ? entry.primary_body_map_region_keys
      : [],
    secondary_body_map_region_keys: Array.isArray(
      entry.secondary_body_map_region_keys
    )
      ? entry.secondary_body_map_region_keys
      : [],
    primary_front_body_map_region_keys: Array.isArray(
      entry.primary_front_body_map_region_keys
    )
      ? entry.primary_front_body_map_region_keys
      : [],
    secondary_front_body_map_region_keys: Array.isArray(
      entry.secondary_front_body_map_region_keys
    )
      ? entry.secondary_front_body_map_region_keys
      : [],
    primary_back_body_map_region_keys: Array.isArray(
      entry.primary_back_body_map_region_keys
    )
      ? entry.primary_back_body_map_region_keys
      : [],
    secondary_back_body_map_region_keys: Array.isArray(
      entry.secondary_back_body_map_region_keys
    )
      ? entry.secondary_back_body_map_region_keys
      : [],
  }));
}

export async function getExerciseStorage(db) {
  return weightliftingRepository.getExerciseStorage(db);
}

export async function createExerciseStorage(db, exerciseName) {
  await weightliftingRepository.createExerciseStorage(db, exerciseName);
}

export async function createCustomExercise(
  db,
  { exerciseName, muscleGroupKeys }
) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";
  // Accepts both the legacy plain array (all primary) and the
  // { primary, secondary } selection shape from the muscle picker.
  const normalizedSelection = serializeExerciseMuscleSelection(muscleGroupKeys);
  const { primaryKeys } = normalizeExerciseMuscleSelection(normalizedSelection);

  if (normalizedExerciseName.length < 2) {
    throw new Error(t("workout.errors.exerciseNameTooShort"));
  }

  if (normalizedExerciseName.length > 80) {
    throw new Error(t("workout.errors.exerciseNameTooLong"));
  }

  if (primaryKeys.length === 0) {
    throw new Error(t("workout.errors.primaryMuscleRequired"));
  }

  const existingExercise =
    await weightliftingRepository.getExerciseCatalogEntryByName(
      db,
      normalizedExerciseName
    );

  if (existingExercise) {
    throw new Error(t("workout.errors.exerciseExists"));
  }

  const exercise = await weightliftingRepository.createCustomExerciseStorage(db, {
    exerciseName: normalizedExerciseName,
    muscleGroupKeys: normalizedSelection,
  });

  // Every custom exercise goes to the cloud, private until its owner shares
  // it, so it comes back after a reinstall. In the background: the exercise
  // is usable on this phone already, and offline it goes up on the next sync.
  syncCustomExercisesInBackground(db);

  return mapExerciseCatalogForDisplay([
    {
      ...exercise,
      ...buildCustomExerciseMuscleMetadata(normalizedSelection),
    },
  ])[0];
}

/**
 * Everything the Records screen derives its numbers from, fetched once.
 *
 * The rows are the same ones the personal-record summaries are built from -
 * weight, reps, exercise name, workout id and an ISO-sortable date - which
 * covers gains, weekly volume and every window comparison without new SQL.
 *
 * The muscle-group mapping is the exception. Region keys for built-in
 * exercises come from the cloud catalog, not the local database, so this
 * returns an empty map offline and the section that needs it shows nothing
 * rather than a wrong total.
 */
// The catalog's muscle map comes from the cloud, and Home - which names the
// muscles on its split cards - is opened all the time. So the map is kept for
// ten minutes. Offline the catalog has only your own exercises' muscles, and
// that answer is not kept, so the next visit asks again.
const MUSCLE_CATALOG_TTL_MS = 10 * 60 * 1000;
const muscleCatalogCache = { byName: null, loadedAt: 0, request: null };

async function getMuscleCatalogByName(db) {
  if (muscleCatalogCache.byName && Date.now() - muscleCatalogCache.loadedAt < MUSCLE_CATALOG_TTL_MS) {
    return muscleCatalogCache.byName;
  }

  if (!muscleCatalogCache.request) {
    muscleCatalogCache.request = getExerciseLibraryEntries(db)
      .then((entries) => {
        const byName = new Map();
        let hasCloudMuscles = false;

        for (const entry of entries ?? []) {
          const name =
            typeof entry?.exercise_name === "string"
              ? entry.exercise_name.trim().toLocaleLowerCase()
              : "";

          if (name) {
            byName.set(name, entry);
            hasCloudMuscles ||= !entry.is_custom && entry.cloud_exercise_id != null;
          }
        }

        if (hasCloudMuscles) {
          muscleCatalogCache.byName = byName;
          muscleCatalogCache.loadedAt = Date.now();
        }

        return byName;
      })
      .finally(() => {
        muscleCatalogCache.request = null;
      });
  }

  return muscleCatalogCache.request;
}

/**
 * What each of these workouts trains, for Home's split cards: the top muscle
 * groups, by sets, and the regions to colour on the side of the body that
 * carries the most. A map of workout id -> summarizeWorkoutMuscles().
 */
export async function getWorkoutMuscleSummaries(db, workoutIds) {
  const ids = [...new Set((workoutIds ?? []).filter((id) => id !== null && id !== undefined))];

  if (ids.length === 0) {
    return {};
  }

  const [catalog, exerciseLists] = await Promise.all([
    getMuscleCatalogByName(db),
    Promise.all(ids.map((id) => weightliftingRepository.getExercisesByWorkout(db, id))),
  ]);

  return Object.fromEntries(
    ids.map((id, index) => [
      id,
      summarizeWorkoutMuscles(
        exerciseLists[index].map((exercise) => ({
          name: exercise.exercise_name,
          sets: exercise.sets,
        })),
        catalog
      ),
    ])
  );
}

export async function getRecordsSourceData(db, { sinceIsoDate = null } = {}) {
  const rows =
    await weightliftingRepository.getCompletedStrengthSetsForPersonalRecords(db, {
      sinceIsoDate,
    });
  const groupsByExercise = new Map();

  try {
    const entries = await getExerciseLibraryEntries(db);
    const groupByRegionKey = new Map();

    for (const group of EXERCISE_MUSCLE_GROUPS) {
      for (const region of group.regions) {
        groupByRegionKey.set(region.key, group.label);
      }
    }

    for (const entry of entries) {
      const name =
        typeof entry?.exercise_name === "string"
          ? entry.exercise_name.trim().toLocaleLowerCase()
          : "";

      if (!name) {
        continue;
      }

      const labels = new Set();

      for (const field of [
        "primary_front_body_map_region_keys",
        "primary_back_body_map_region_keys",
        "primary_body_map_region_keys",
      ]) {
        const keys = Array.isArray(entry?.[field]) ? entry[field] : [];

        for (const key of keys) {
          const label = groupByRegionKey.get(key);

          if (label) {
            labels.add(label);
          }
        }
      }

      if (labels.size > 0) {
        groupsByExercise.set(name, [...labels]);
      }
    }
  } catch (error) {
    console.warn("Records muscle grouping unavailable:", error);
  }

  return { rows, groupsByExercise };
}

export async function getPersonalRecordExerciseSummaries(db) {
  const rows = keepRecordEligible(
    await weightliftingRepository.getCompletedStrengthSetsForPersonalRecords(db)
  );
  const rowsByExercise = new Map();

  for (const row of rows) {
    const exerciseName =
      typeof row?.exercise_name === "string" ? row.exercise_name.trim() : "";

    if (!exerciseName) {
      continue;
    }

    const exerciseRows = rowsByExercise.get(exerciseName) ?? [];
    exerciseRows.push(row);
    rowsByExercise.set(exerciseName, exerciseRows);
  }

  return [...rowsByExercise.entries()]
    .map(([exerciseName, exerciseRows]) =>
      buildPersonalRecordExerciseDetail(exerciseName, exerciseRows, {
        includeTrend: false,
      })
    )
    .sort((left, right) =>
      left.exerciseName.localeCompare(right.exerciseName, undefined, {
        sensitivity: "base",
      })
    );
}

/**
 * Whether an exercise has anything on its statistics page (RecordsExercisePage)
 * yet: at least one finished set. The exercise library asks before it offers
 * the way there. One row at most, never the history.
 */
export async function hasCompletedSetsForExercise(db, exerciseName) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";

  if (!normalizedExerciseName) {
    return false;
  }

  return weightliftingRepository.hasCompletedStrengthSetForExercise(
    db,
    normalizedExerciseName
  );
}

export async function getPersonalRecordExerciseDetail(db, exerciseName) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";

  if (!normalizedExerciseName) {
    return null;
  }

  const rows = keepRecordEligible(
    await weightliftingRepository.getCompletedStrengthSetsForPersonalRecords(db, {
      exerciseName: normalizedExerciseName,
    })
  );

  if (rows.length === 0) {
    return null;
  }

  return buildPersonalRecordExerciseDetail(normalizedExerciseName, rows);
}

/**
 * How many personal records the person set today, for the crown on their own
 * friends tile. Read from the phone, so it is right the moment the set is
 * ticked, before any sync.
 */
export async function getPersonalRecordsToday(db) {
  // getTodaysDate() writes dd.mm.yyyy; the query compares ISO.
  return weightliftingRepository.countPersonalRecordsOnDate(
    db,
    normalizeIsoDateString(getTodaysDate())
  );
}

/**
 * The history panel: the last three sessions, one column per set.
 *
 * Returns the table buildExerciseHistoryTable shapes, with each session's two
 * date labels - "Tor 18.9" and how long ago - in the language the person chose.
 */
export async function getExerciseHistoryTable(
  db,
  { exerciseId, exerciseName, limit = 3 }
) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";
  const normalizedExerciseId = normalizeOptionalInteger(exerciseId);

  if (!normalizedExerciseName || normalizedExerciseId === null) {
    return { sessions: [], maxSets: 0 };
  }

  const rows = await weightliftingRepository.getCompletedExerciseHistorySets(db, {
    exerciseId: normalizedExerciseId,
    exerciseName: normalizedExerciseName,
    limit: Math.max(1, normalizeOptionalInteger(limit, 3)),
  });
  const table = buildExerciseHistoryTable(rows);

  return {
    ...table,
    sessions: table.sessions.map((session) => ({
      ...session,
      ...formatHistorySessionDate(session.performedDateSort),
    })),
  };
}

/**
 * The step to suggest for an exercise from its history (see
 * recommendWeightStep), or null when it has no habit yet. Reads the last eight
 * sessions; never throws - no suggestion is the honest answer to a failure.
 */
export async function getRecommendedWeightStep(db, { exerciseId, exerciseName }) {
  const name = typeof exerciseName === "string" ? exerciseName.trim() : "";
  const id = normalizeOptionalInteger(exerciseId);

  if (!name || id === null) {
    return null;
  }

  try {
    const rows = await weightliftingRepository.getCompletedExerciseHistorySets(db, {
      exerciseId: id,
      exerciseName: name,
      limit: 8,
    });

    return recommendWeightStep(rows);
  } catch (error) {
    console.warn("Unable to read the history for a suggested step:", error);
    return null;
  }
}

function formatHistorySessionDate(sortDateValue) {
  const date = parsePersonalRecordSortDate(sortDateValue);

  if (!date) {
    return { dateLabel: "--", relativeLabel: "" };
  }

  const weekday = formatDate(date, { weekday: "short" }).replace(/\.$/, "");

  return {
    // "Tor 18.9": the weekday the person trained on, then the day and month
    // the way the app writes them everywhere else.
    dateLabel: `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${date.getDate()}.${date.getMonth() + 1}`,
    relativeLabel: formatRelativeDay(date.getTime()),
  };
}

/**
 * The note on the previous session of this exercise, or null.
 *
 * Only that one session: a note from further back, shown as "last time", would
 * be about another day. Null when there is no previous session or its note was
 * empty, and the box is not drawn.
 */
export async function getPreviousExerciseNote(db, { exerciseName, beforeWorkoutId }) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";

  if (!normalizedExerciseName) {
    return null;
  }

  const session = await weightliftingRepository.getPreviousExerciseSession(db, {
    exerciseName: normalizedExerciseName,
    beforeWorkoutId: normalizeOptionalInteger(beforeWorkoutId),
  });
  const note = typeof session?.note === "string" ? session.note.trim() : "";

  if (!note) {
    return null;
  }

  return {
    note,
    ...formatHistorySessionDate(session.performed_date_sort),
  };
}

/** The heaviest working or AMRAP set ever done of an exercise, or null. */
export async function getHeaviestLift(db, exerciseName) {
  const normalizedExerciseName =
    typeof exerciseName === "string" ? exerciseName.trim() : "";

  if (!normalizedExerciseName) {
    return null;
  }

  const row = await weightliftingRepository.getHeaviestLiftForExercise(
    db,
    normalizedExerciseName
  );
  const weight = Number(row?.weight);
  const reps = Number(row?.reps);

  // In the exercise's current mode (4d), which `weightMode` names.
  return Number.isFinite(weight) && weight > 0 && Number.isFinite(reps)
    ? { weight, reps, weightMode: weightModeOf(row?.weight_mode) }
    : null;
}

export async function getExerciseLibraryEntries(db) {
  const localExerciseRows = await weightliftingRepository.getExerciseStorage(db);
  const localExercises = normalizeExerciseCatalogEntries(localExerciseRows);
  const sharedExercises = localExercises.filter((exercise) => !exercise.is_custom);
  const exercisesWithCustomMetadata = localExercises.map((exercise) =>
    exercise.is_custom
      ? {
          ...exercise,
          ...buildCustomExerciseMuscleMetadata(
            exercise.custom_muscle_group_keys
          ),
        }
      : exercise
  );

  if (localExercises.length === 0) {
    return [];
  }

  try {
    let exerciseRows = [];

    if (sharedExercises.length > 0) {
      const { data, error } = await supabase
        .from(EXERCISE_LIBRARY_TABLE)
        .select(EXERCISE_LIBRARY_SELECT)
        .in(
          EXERCISE_LIBRARY_NAME_COLUMN,
          sharedExercises.map((exercise) => exercise.name)
        )
        .order(EXERCISE_LIBRARY_NAME_COLUMN, { ascending: true });

      if (error) {
        throw error;
      }

      exerciseRows = data ?? [];
    }

    const exerciseIds = (exerciseRows ?? [])
      .map((row) => row?.[EXERCISE_LIBRARY_ID_COLUMN])
      .filter((id) => id !== null && id !== undefined);
    let activationRows = [];

    if (exerciseIds.length > 0) {
      activationRows = await fetchMuscleActivations(exerciseIds);
    }

    const [groupMetadata, bodyMapRegionMetadata] = await Promise.all([
      getExerciseGroupMetadata({
        exerciseIds,
        activationRows,
      }),
      getExerciseBodyMapRegionMetadata({
        exerciseIds,
        activationRows,
      }),
    ]);
    const roleCountMap = buildExerciseMuscleRoleCounts(activationRows);
    const cloudExerciseMap = new Map(
      (exerciseRows ?? []).map((exercise) => {
        const rawName = exercise?.[EXERCISE_LIBRARY_NAME_COLUMN];
        const name = typeof rawName === "string" ? rawName.trim() : "";
        const nickname =
          typeof exercise?.nickname === "string" &&
          exercise.nickname.trim() !== ""
            ? exercise.nickname.trim()
            : null;
        const groupData =
          groupMetadata.exerciseGroupMap.get(exercise.id) ?? {};
        const bodyMapRegionData =
          bodyMapRegionMetadata.exerciseBodyMapRegionMap.get(exercise.id) ??
          {};
        const roleCountData = roleCountMap.get(exercise.id) ?? {};

        return [
          name.toLocaleLowerCase(),
          {
            ...exercise,
            cloud_exercise_id: normalizeOptionalInteger(
              exercise?.[EXERCISE_LIBRARY_ID_COLUMN],
              null
            ),
            name,
            nickname,
            default_visible_columns: serializeVisibleColumns(
              exercise?.default_visible_columns
            ),
            ...groupData,
            ...bodyMapRegionData,
            ...roleCountData,
          },
        ];
      }).filter(([name]) => name)
    );

    return mapExerciseCatalogForDisplay(
      exercisesWithCustomMetadata.map((exercise) => ({
        ...exercise,
        ...(cloudExerciseMap.get(exercise.name.toLocaleLowerCase()) ?? {}),
      }))
    );
  } catch (_error) {
    return mapExerciseCatalogForDisplay(exercisesWithCustomMetadata);
  }
}

export async function syncExerciseLibraryFromCloud(db) {
  const { data: exerciseRows, error: exerciseError } = await supabase
    .from(EXERCISE_LIBRARY_TABLE)
    .select(EXERCISE_LIBRARY_SELECT)
    .order(EXERCISE_LIBRARY_NAME_COLUMN, { ascending: true });

  if (exerciseError) {
    throw exerciseError;
  }

  const cloudExercises = normalizeExerciseCatalogEntries(exerciseRows ?? []);
  const localExerciseRows = await weightliftingRepository.getExerciseStorage(db);
  const localExercises = normalizeExerciseCatalogEntries(localExerciseRows).filter(
    (exercise) => !exercise.is_custom
  );
  let catalogChanged = false;

  if (!areExerciseCatalogEntriesEqual(localExercises, cloudExercises)) {
    await weightliftingRepository.replaceExerciseCatalog(db, cloudExercises);
    catalogChanged = true;
  }

  let preferenceSyncResult = {
    changed: false,
  };

  try {
    preferenceSyncResult = await syncExerciseColumnPreferencesWithCloud(db);
  } catch (error) {
    console.warn("Exercise column preference cloud sync failed:", error);
  }

  let favouriteSyncResult = { changed: false };

  try {
    favouriteSyncResult = await syncExerciseFavouritesWithCloud(db);
  } catch (error) {
    console.warn("Exercise favourite cloud sync failed:", error);
  }

  return {
    changed:
      catalogChanged ||
      Boolean(preferenceSyncResult.changed) ||
      Boolean(favouriteSyncResult.changed),
    exerciseCount: cloudExercises.length,
  };
}

/** The exercises this user has starred, as a Set of lower-cased names. */
/**
 * The exercises used in the last few workouts, as a Set of lower-cased names.
 *
 * @param excludeWorkoutId The workout being added to, so the exercises already
 *   in it do not count as "recent" and crowd out the ones before it.
 */
export async function getRecentlyUsedExerciseNames(
  db,
  { workoutLimit = 4, excludeWorkoutId = null } = {}
) {
  const names = await programRepository.getRecentlyUsedExerciseNames(db, {
    workoutLimit,
    excludeWorkoutId: normalizeOptionalInteger(excludeWorkoutId, null),
  });

  return new Set(names.map((name) => name.toLocaleLowerCase()));
}

export async function getFavouriteExerciseNames(db) {
  const userId = await getCurrentExerciseColumnPreferenceUserId();
  const names = await weightliftingRepository.getExerciseFavouriteNames(
    db,
    userId
  );

  return new Set(names.map((name) => name.toLocaleLowerCase()));
}

/**
 * Stars or un-stars one exercise.
 *
 * Un-starring keeps the row and sets the flag to 0, so the change reaches the
 * user's other devices. A missing row means "never starred here", which is a
 * different thing from "starred and then un-starred".
 */
export async function setExerciseFavourite(
  db,
  { exerciseName, isFavourite }
) {
  const name = normalizeOptionalText(exerciseName);

  if (!name) {
    return;
  }

  const userId = await getCurrentExerciseColumnPreferenceUserId();
  const exercise = await weightliftingRepository.getExerciseCatalogEntryByName(
    db,
    name
  );

  await weightliftingRepository.upsertExerciseFavourite(db, {
    userId,
    cloudExerciseId: normalizeOptionalInteger(
      exercise?.cloud_exercise_id,
      null
    ),
    exerciseName: name,
    isFavourite,
  });

  syncExerciseFavouritesInBackground(db);
}

/**
 * Pushes a starred exercise up when there is a chance to.
 *
 * Warns rather than errors, because the star is already stored on the device
 * and a failure here means the sync will carry it next time - not that the tap
 * was lost. An error would raise a red box over a screen where nothing is
 * wrong.
 */
function syncExerciseFavouritesInBackground(db) {
  void enqueueSync(async () => {
    await syncExerciseFavouritesWithCloud(db);
  }).catch((error) => {
    console.warn("Exercise favourite cloud sync failed:", error);
  });
}

/**
 * Favourites, both ways.
 *
 * Built on the same shape as the column preferences below it: the cloud row is
 * keyed on the shared exercise id, so a favourite can only travel once the
 * catalog entry it points at has one.
 */
export async function syncExerciseFavouritesWithCloud(db) {
  const userId = await getAuthenticatedUserId();

  if (!userId) {
    return { changed: false, downloadedCount: 0, uploadedCount: 0 };
  }

  const favouriteUserId = getExerciseColumnPreferenceUserId(userId);
  const localExercises = normalizeExerciseCatalogEntries(
    await weightliftingRepository.getExerciseStorage(db)
  );
  const localExercisesByName = new Map(
    localExercises.map((exercise) => [
      exercise.name.toLocaleLowerCase(),
      exercise,
    ])
  );
  const localExercisesByCloudId = new Map(
    localExercises
      .filter((exercise) => exercise.cloud_exercise_id !== null)
      .map((exercise) => [Number(exercise.cloud_exercise_id), exercise])
  );
  const dirtyFavourites =
    await weightliftingRepository.getDirtyExerciseFavourites(
      db,
      favouriteUserId
    );
  let uploadedCount = 0;
  let downloadedCount = 0;

  for (const favourite of dirtyFavourites) {
    const localExercise =
      localExercisesByCloudId.get(Number(favourite.cloud_exercise_id)) ??
      localExercisesByName.get(
        String(favourite.exercise_name ?? "").toLocaleLowerCase()
      );
    const cloudExerciseId = normalizeOptionalInteger(
      localExercise?.cloud_exercise_id ?? favourite.cloud_exercise_id,
      null
    );

    if (cloudExerciseId === null) {
      continue;
    }

    const { error } = await supabase
      .from(EXERCISE_FAVOURITE_CLOUD_TABLE)
      .upsert(
        {
          user_id: userId,
          exercise_id: cloudExerciseId,
          is_favourite: Number(favourite.is_favourite) === 1,
          updated_at: favourite.updated_at ?? new Date().toISOString(),
        },
        { onConflict: "user_id,exercise_id" }
      );

    if (error) {
      throw error;
    }

    await weightliftingRepository.markExerciseFavouriteSynced(db, {
      userId: favouriteUserId,
      exerciseName: favourite.exercise_name,
      updatedAt: favourite.updated_at,
    });
    uploadedCount += 1;
  }

  const cloudExerciseIds = [...localExercisesByCloudId.keys()];

  if (cloudExerciseIds.length === 0) {
    return { changed: uploadedCount > 0, downloadedCount, uploadedCount };
  }

  const { data: cloudFavourites, error: cloudFavouritesError } = await supabase
    .from(EXERCISE_FAVOURITE_CLOUD_TABLE)
    .select(EXERCISE_FAVOURITE_CLOUD_SELECT)
    .eq("user_id", userId)
    .in("exercise_id", cloudExerciseIds);

  if (cloudFavouritesError) {
    throw cloudFavouritesError;
  }

  for (const cloudFavourite of cloudFavourites ?? []) {
    const cloudExerciseId = normalizeOptionalInteger(
      cloudFavourite?.exercise_id,
      null
    );
    const localExercise = localExercisesByCloudId.get(Number(cloudExerciseId));

    if (!localExercise) {
      continue;
    }

    await weightliftingRepository.upsertExerciseFavourite(db, {
      userId: favouriteUserId,
      cloudExerciseId,
      exerciseName: localExercise.name,
      isFavourite: Boolean(cloudFavourite?.is_favourite),
      needsSync: 0,
      updatedAt:
        normalizeOptionalText(cloudFavourite?.updated_at) ??
        new Date().toISOString(),
    });
    downloadedCount += 1;
  }

  return {
    changed: uploadedCount > 0 || downloadedCount > 0,
    downloadedCount,
    uploadedCount,
  };
}

export async function getEstimatedSets(db, programId) {
  return weightliftingRepository.getEstimatedSets(db, programId);
}

export async function createEstimatedSet(
  db,
  { programId, exerciseName, estimatedWeight }
) {
  await withTransaction(db, async () => {
    await weightliftingRepository.createEstimatedSet(db, {
      programId,
      exerciseName,
      estimatedWeight,
    });

    const mesocycles = await programRepository.getMesocyclesByProgram(db, programId);

    for (const mesocycle of mesocycles) {
      const progressionWeight = await getDefaultMesocycleProgressionWeight(db, {
        programId,
        mesocycleNumber: mesocycle.mesocycle_number,
        exerciseName,
      });

      await weightliftingRepository.insertRmWeightProgression(db, {
        mesocycleId: mesocycle.mesocycle_id,
        exerciseName,
        progressionWeight,
      });
    }
  });
}

export async function updateEstimatedSetWeight(
  db,
  { estimatedSetId, estimatedWeight }
) {
  await weightliftingRepository.updateEstimatedSetWeight(db, {
    estimatedSetId,
    estimatedWeight,
  });
}

export async function deleteEstimatedSet(db, estimatedSetId) {
  await withTransaction(db, async () => {
    const estimatedSet = await weightliftingRepository.getEstimatedSetById(
      db,
      estimatedSetId
    );

    if (!estimatedSet) {
      return;
    }

    await weightliftingRepository.deleteEstimatedSet(db, estimatedSetId);
    await weightliftingRepository.deleteRmWeightProgressionsByProgramExercise(db, {
      programId: estimatedSet.program_id,
      exerciseName: estimatedSet.exercise_name,
    });
  });
}

export async function getStrengthWorkoutSummary(db, workoutId) {
  const total = await weightliftingRepository.getTotalPlannedSetsByWorkout(
    db,
    workoutId
  );
  const done = await weightliftingRepository.getDoneSetCountByWorkout(
    db,
    workoutId
  );

  return {
    totalSets: total?.count ?? 0,
    doneSets: done?.done_sets ?? 0,
  };
}

export async function getProgramExerciseNames(db, programId) {
  return weightliftingRepository.getProgramExerciseNames(db, programId);
}

export async function getProgramWeeklyMuscleLoad(db, programId) {
  const resolvedProgramId = normalizeRequiredId(programId, "programId");
  const [exercises, weekCountRow] = await Promise.all([
    weightliftingRepository.getProgramMuscleLoadExercises(
      db,
      resolvedProgramId
    ),
    weightliftingRepository.getProgramMuscleLoadWeekCount(
      db,
      resolvedProgramId
    ),
  ]);
  let officialSignalsByExerciseId = new Map();

  try {
    officialSignalsByExerciseId =
      await getOfficialClassificationGroupSignals(exercises);
  } catch (error) {
    console.warn("Unable to load official muscle load metadata:", error);
  }

  return buildProgramWeeklyMuscleLoadSummary({
    exercises,
    weekCount: weekCountRow?.week_count ?? 0,
    officialSignalsByExerciseId,
  });
}

// Was supabase.auth.getUser(), which is an HTTP request, on a path that runs
// once a second for the whole of a strength workout. See getCurrentUserId in
// supaBaseClient.js for what that cost and why a local read is enough here.
async function getAuthenticatedUserId() {
  try {
    return await getCurrentUserId();
  } catch (error) {
    const errorMessage = String(error?.message ?? "");

    if (errorMessage.toLowerCase().includes("auth session missing")) {
      return null;
    }

    throw error;
  }
}

function getExerciseColumnPreferenceUserId(userId) {
  return userId ?? LOCAL_EXERCISE_COLUMN_PREFERENCE_USER_ID;
}

async function getCurrentExerciseColumnPreferenceUserId() {
  try {
    return getExerciseColumnPreferenceUserId(await getAuthenticatedUserId());
  } catch (error) {
    console.warn("Unable to resolve authenticated exercise preferences:", error);
    return LOCAL_EXERCISE_COLUMN_PREFERENCE_USER_ID;
  }
}

function deserializeVisibleColumns(value) {
  const serializedValue = serializeVisibleColumns(value);

  if (!serializedValue) {
    return null;
  }

  try {
    return JSON.parse(serializedValue);
  } catch {
    return null;
  }
}

function getSerializedDefaultVisibleColumns() {
  return JSON.stringify(DEFAULT_VISIBLE_COLUMNS);
}

// Note, RPE and 1RM% are a per-exercise user choice, made in the exercise
// settings panel. The shared catalog default must not switch them on for
// everyone, so they are stripped from whatever the catalog carries.
const OPT_IN_VISIBLE_COLUMN_KEYS = ["note", "rpe", "rm_percentage"];

function withoutOptInColumns(serializedColumns) {
  const normalizedColumns = deserializeVisibleColumns(serializedColumns);

  if (!normalizedColumns) {
    return null;
  }

  for (const key of OPT_IN_VISIBLE_COLUMN_KEYS) {
    normalizedColumns[key] = false;
  }

  return serializeVisibleColumns(normalizedColumns);
}

async function resolveExerciseVisibleColumnsForNewExercise(db, exerciseName) {
  const normalizedExerciseName = normalizeOptionalText(exerciseName);

  if (!normalizedExerciseName) {
    return getSerializedDefaultVisibleColumns();
  }

  const preferenceUserId = await getCurrentExerciseColumnPreferenceUserId();
  const preference = await weightliftingRepository.getExerciseColumnPreference(
    db,
    {
      userId: preferenceUserId,
      exerciseName: normalizedExerciseName,
    }
  );
  const preferredVisibleColumns = serializeVisibleColumns(
    preference?.visible_columns
  );

  if (preferredVisibleColumns) {
    return preferredVisibleColumns;
  }

  const exerciseCatalogEntry =
    await weightliftingRepository.getExerciseCatalogEntryByName(
      db,
      normalizedExerciseName
    );
  const defaultVisibleColumns = serializeVisibleColumns(
    exerciseCatalogEntry?.default_visible_columns
  );

  return (
    withoutOptInColumns(defaultVisibleColumns) ??
    getSerializedDefaultVisibleColumns()
  );
}

async function saveExerciseColumnPreference(
  db,
  { exerciseName, columns, needsSync = 1 }
) {
  const normalizedExerciseName = normalizeOptionalText(exerciseName);
  const visibleColumns =
    serializeVisibleColumns(columns) ?? getSerializedDefaultVisibleColumns();

  if (!normalizedExerciseName) {
    return null;
  }

  const [preferenceUserId, exerciseCatalogEntry] = await Promise.all([
    getCurrentExerciseColumnPreferenceUserId(),
    weightliftingRepository.getExerciseCatalogEntryByName(
      db,
      normalizedExerciseName
    ),
  ]);
  const updatedAt = new Date().toISOString();

  await weightliftingRepository.upsertExerciseColumnPreference(db, {
    userId: preferenceUserId,
    cloudExerciseId: normalizeOptionalInteger(
      exerciseCatalogEntry?.cloud_exercise_id,
      null
    ),
    exerciseName: normalizedExerciseName,
    visibleColumns,
    needsSync,
    updatedAt,
  });

  return {
    preferenceUserId,
    exerciseName: normalizedExerciseName,
    updatedAt,
  };
}

// A step as stored or as the cloud has it: a number, 0 included, or null for
// "not known".
function normalizeStoredWeightStep(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numeric = Number(value);

  return Number.isFinite(numeric) && numeric >= 0 ? numeric : null;
}

/**
 * The step + and - move this exercise's weight by, from the weight bar: kept
 * for the exercise and the user, marked for upload, and read by the lock
 * screen too. `step` is in kg, or 0 for automatic again. A custom exercise's
 * stays on this phone: only catalog exercises have a cloud row to sync.
 */
export async function setExerciseWeightStep(db, { exerciseId, step }) {
  const resolvedExerciseId = normalizeRequiredId(exerciseId, "exerciseId");
  const preferenceUserId = await getCurrentExerciseColumnPreferenceUserId();
  const context = await weightliftingRepository.getExerciseWeightModeContext(db, {
    exerciseId: resolvedExerciseId,
    preferenceUserId,
  });

  if (!context?.exercise_name) {
    return null;
  }

  const stored = storedWeightStep(step) ?? 0;

  await weightliftingRepository.upsertExerciseWeightStepPreference(db, {
    userId: preferenceUserId,
    cloudExerciseId: normalizeOptionalInteger(context.cloud_exercise_id, null),
    exerciseName: context.exercise_name,
    weightStep: stored,
    visibleColumns: visibleColumnsForNewPreference(context),
  });

  syncExerciseColumnPreferencesInBackground(db);
  // The lock screen card steps by it too: it reads the sets again.
  notifyWorkoutDataChanged("exercises");

  return { step: stored > 0 ? stored : null };
}

function syncExerciseColumnPreferencesInBackground(db) {
  startBackgroundSync(
    () => syncExerciseColumnPreferencesWithCloud(db),
    "Exercise column preference cloud sync failed:"
  );
}

export async function syncExerciseColumnPreferencesWithCloud(db) {
  const userId = await getAuthenticatedUserId();

  if (!userId) {
    return {
      changed: false,
      downloadedCount: 0,
      uploadedCount: 0,
    };
  }

  const preferenceUserId = getExerciseColumnPreferenceUserId(userId);
  const localExerciseRows = await weightliftingRepository.getExerciseStorage(db);
  const localExercises = normalizeExerciseCatalogEntries(localExerciseRows);
  const localExercisesByName = new Map(
    localExercises.map((exercise) => [
      exercise.name.toLocaleLowerCase(),
      exercise,
    ])
  );
  const localExercisesByCloudId = new Map(
    localExercises
      .filter((exercise) => exercise.cloud_exercise_id !== null)
      .map((exercise) => [Number(exercise.cloud_exercise_id), exercise])
  );
  const dirtyPreferences =
    await weightliftingRepository.getDirtyExerciseColumnPreferences(
      db,
      preferenceUserId
    );
  let uploadedCount = 0;
  let downloadedCount = 0;

  for (const preference of dirtyPreferences) {
    const localExercise =
      localExercisesByCloudId.get(Number(preference.cloud_exercise_id)) ??
      localExercisesByName.get(
        String(preference.exercise_name ?? "").toLocaleLowerCase()
      );
    const cloudExerciseId = normalizeOptionalInteger(
      localExercise?.cloud_exercise_id ?? preference.cloud_exercise_id,
      null
    );
    const visibleColumns = deserializeVisibleColumns(
      preference.visible_columns
    );

    if (cloudExerciseId === null || !visibleColumns) {
      continue;
    }

    await preferenceWeightModeColumn.withFallback(() =>
      preferenceWeightStepColumn.withFallback(async () => {
        const { error } = await supabase
          .from(EXERCISE_COLUMN_PREFERENCE_CLOUD_TABLE)
          .upsert(
            preferenceWeightStepColumn.sendablePayload(
              preferenceWeightModeColumn.sendablePayload({
                user_id: userId,
                exercise_id: cloudExerciseId,
                visible_columns: visibleColumns,
                weight_mode: normalizeInstanceWeightMode(preference.weight_mode),
                // null never chosen (left out), 0 automatic (sent).
                weight_step: normalizeStoredWeightStep(preference.weight_step),
                updated_at: preference.updated_at ?? new Date().toISOString(),
              })
            ),
            { onConflict: "user_id,exercise_id" }
          );

        if (error) {
          throw error;
        }
      })
    );

    await weightliftingRepository.markExerciseColumnPreferenceSynced(db, {
      userId: preferenceUserId,
      exerciseName: preference.exercise_name,
      updatedAt: preference.updated_at,
    });
    uploadedCount += 1;
  }

  const cloudExerciseIds = [...localExercisesByCloudId.keys()];

  if (cloudExerciseIds.length === 0) {
    return {
      changed: uploadedCount > 0,
      downloadedCount,
      uploadedCount,
    };
  }

  const cloudPreferences = await preferenceWeightModeColumn.withFallback(() =>
    preferenceWeightStepColumn.withFallback(async () => {
      const { data, error } = await supabase
        .from(EXERCISE_COLUMN_PREFERENCE_CLOUD_TABLE)
        .select(
          preferenceWeightStepColumn.selectColumns(
            preferenceWeightModeColumn.selectColumns(
              EXERCISE_COLUMN_PREFERENCE_CLOUD_SELECT
            )
          )
        )
        .eq("user_id", userId)
        .in("exercise_id", cloudExerciseIds);

      if (error) {
        throw error;
      }

      return data;
    })
  );

  for (const cloudPreference of cloudPreferences ?? []) {
    const cloudExerciseId = normalizeOptionalInteger(
      cloudPreference?.exercise_id,
      null
    );
    const localExercise = localExercisesByCloudId.get(Number(cloudExerciseId));
    const visibleColumns = serializeVisibleColumns(
      cloudPreference?.visible_columns
    );

    if (!localExercise || !visibleColumns) {
      continue;
    }

    // Null - no column yet, or a row an older app wrote - keeps ours.
    const weightMode = normalizeInstanceWeightMode(cloudPreference?.weight_mode);
    // The same for the step. 0 is a value - automatic - and is kept.
    const weightStep = normalizeStoredWeightStep(cloudPreference?.weight_step);

    await weightliftingRepository.upsertExerciseColumnPreference(db, {
      userId: preferenceUserId,
      cloudExerciseId,
      exerciseName: localExercise.name,
      visibleColumns,
      weightMode,
      weightStep,
      needsSync: 0,
      updatedAt:
        normalizeOptionalText(cloudPreference?.updated_at) ??
        new Date().toISOString(),
    });

    // The exercise's own mode is what the next workout copies, so the choice
    // made on another phone is the one this phone uses from now on.
    if (weightMode !== null) {
      await weightliftingRepository.updateExerciseWeightMode(db, {
        exerciseName: localExercise.name,
        weightMode,
      });
    }
    downloadedCount += 1;
  }

  return {
    changed: uploadedCount > 0 || downloadedCount > 0,
    downloadedCount,
    uploadedCount,
  };
}

async function loadWorkoutExercisesFromLocal(db, workoutId) {
  const resolvedWorkoutId = normalizeRequiredId(workoutId, "workoutId");
  const preferenceUserId = await getCurrentExerciseColumnPreferenceUserId();
  const exercises = await weightliftingRepository.getExercisesByWorkout(
    db,
    resolvedWorkoutId
  );
  const [sets, preferences] = await Promise.all([
    weightliftingRepository.getSetsByWorkout(db, resolvedWorkoutId),
    weightliftingRepository.getExerciseColumnPreferencesForUser(
      db,
      preferenceUserId
    ),
  ]);
  const preferencesByExerciseName = new Map(
    preferences.map((preference) => [
      String(preference.exercise_name ?? "").toLocaleLowerCase(),
      preference,
    ])
  );

  const setsByExercise = {};
  for (const set of sets) {
    if (!setsByExercise[set.exercise_instance_id]) {
      setsByExercise[set.exercise_instance_id] = [];
    }
    setsByExercise[set.exercise_instance_id].push(set);
  }

  return exercises.map((exercise) => {
    const exerciseSets = setsByExercise[exercise.exercise_id] ?? [];
    const preference = preferencesByExerciseName.get(
      String(exercise.exercise_name ?? "").toLocaleLowerCase()
    );
    const instanceVisibleColumns = isAppDefaultVisibleColumns(
      exercise.visible_columns
    )
      ? null
      : exercise.visible_columns;
    const plannedSetCount = Number(exercise.sets) || 0;
    // How this workout's weights are written (4d), and whether the card
    // offers the switch: always once it is per side, so there is a way back.
    const weightMode = resolveWeightMode(
      exercise.weight_mode,
      exercise.exercise_weight_mode
    );
    const hasPersonalRecord = exerciseSets.some(
      (set) =>
        normalizeBooleanFlag(set?.personal_record) &&
        normalizeBooleanFlag(set?.done) &&
        !normalizeBooleanFlag(set?.failed)
    );

    return {
      ...exercise,
      hasPersonalRecord,
      plannedSetCount,
      sets: exerciseSets,
      setCount: exerciseSets.length,
      weightMode,
      // The step the person chose in the weight bar; null for the automatic one.
      weightStep: storedWeightStep(preference?.weight_step),
      canSwitchWeightMode: canLogWeightPerSide({
        name: exercise.exercise_name,
        equipment: exercise.exercise_equipment,
        weightMode:
          weightMode === PER_SIDE ? PER_SIDE : exercise.exercise_weight_mode,
      }),
      visibleColumns: resolveVisibleColumns(
        preference?.visible_columns,
        instanceVisibleColumns,
        exercise.default_visible_columns
      ),
    };
  });
}

function shouldHydrateWorkoutExerciseData(exercises) {
  if (exercises.length === 0) {
    return true;
  }

  return exercises.some((exercise) => {
    const expectedSetCount = Number(exercise.plannedSetCount) || 0;
    return expectedSetCount > 0 && exercise.setCount === 0;
  });
}

async function hydrateWorkoutStrengthDataFromCloud(db, workoutId) {
  const [userId, workoutSyncMetadata, localExercises] = await Promise.all([
    getAuthenticatedUserId(),
    programRepository.getWorkoutSyncMetadata(db, workoutId),
    weightliftingRepository.getExercisesForCloudSync(db),
  ]);
  const cloudWorkoutTypeInstanceId = normalizeOptionalInteger(
    resolveSideBySideCloudId(
      workoutSyncMetadata,
      "cloud_workout_type_instance_id"
    ),
    null
  );

  if (!userId || cloudWorkoutTypeInstanceId === null) {
    return false;
  }

  const cloudExercises = await hydrateWeightModeColumn.withFallback(async () => {
    const { data, error } = await supabase
      .from(EXERCISE_INSTANCE_CLOUD_TABLE)
      .select(hydrateWeightModeColumn.selectColumns(EXERCISE_INSTANCE_CLOUD_SELECT))
      .eq("user_id", userId)
      .eq("cloud_workout_type_instance_id", cloudWorkoutTypeInstanceId)
      .order("exercise_order", { ascending: true })
      .order("id", { ascending: true });

    if (error) {
      throw error;
    }

    return data;
  });

  const localExercisesForWorkout = localExercises.filter(
    (exercise) => Number(exercise.workout_type_instance_id) === Number(workoutId)
  );
  const localExercisesByCloudId = new Map();
  const localExercisesBySyncId = new Map();
  const localExercisesByRemoteLocalId = new Map();
  const localExercisesByLocalId = new Map();
  // Exercises this phone already has under another workout. An older build let
  // a new workout take over an old one's cloud row, so two workouts here can
  // point at the same row; the old one's exercises are not this one's.
  const otherWorkoutsCloudIds = new Set();
  const otherWorkoutsSyncIds = new Set();

  for (const exercise of localExercises) {
    if (Number(exercise.workout_type_instance_id) === Number(workoutId)) {
      continue;
    }

    otherWorkoutsCloudIds.add(
      normalizeOptionalInteger(
        resolveSideBySideCloudId(exercise, "cloud_exercise_instance_id"),
        null
      )
    );
    otherWorkoutsSyncIds.add(normalizeSyncId(exercise.sync_id));
  }

  for (const exercise of localExercisesForWorkout) {
    const cloudExerciseInstanceId = normalizeOptionalInteger(
      resolveSideBySideCloudId(exercise, "cloud_exercise_instance_id"),
      null
    );
    const remoteLocalExerciseInstanceId = normalizeOptionalInteger(
      exercise.remote_local_exercise_instance_id,
      null
    );
    const exerciseSyncId = normalizeSyncId(exercise.sync_id);

    if (cloudExerciseInstanceId !== null) {
      localExercisesByCloudId.set(cloudExerciseInstanceId, exercise);
    }

    if (exerciseSyncId) {
      localExercisesBySyncId.set(exerciseSyncId, exercise);
    }

    if (remoteLocalExerciseInstanceId !== null) {
      localExercisesByRemoteLocalId.set(remoteLocalExerciseInstanceId, exercise);
    }

    localExercisesByLocalId.set(exercise.exercise_instance_id, exercise);
  }

  const foreignWorkoutIds = await findForeignParentIds({
    tableName: WORKOUT_TYPE_INSTANCE_CLOUD_TABLE,
    userId,
    childRows: (cloudExercises ?? []).filter(
      (row) => !localExercisesBySyncId.has(normalizeSyncId(row?.sync_id))
    ),
    localParents: new Map([[cloudWorkoutTypeInstanceId, workoutSyncMetadata]]),
  });
  let didHydrate = false;

  await withTransaction(db, async () => {
    // Opening a workout fetches its cloud rows, and the user may delete one
    // before this writes. Read the queue here, inside the transaction, or a
    // snapshot older than the delete puts the row straight back.
    const pendingExerciseDeletes = createPendingDeleteIndex(
      await weightliftingRepository.getQueuedExerciseInstanceDeletes(db),
      {
        cloudIdColumn: "cloud_exercise_instance_id",
        localIdColumn: "remote_local_exercise_instance_id",
      }
    );

    for (const cloudExercise of cloudExercises ?? []) {
      const cloudExerciseInstanceId = normalizeOptionalInteger(
        cloudExercise?.id,
        null
      );
      const remoteLocalExerciseInstanceId = normalizeOptionalInteger(
        cloudExercise?.local_exercise_instance_id,
        null
      );
      const exerciseName = normalizeOptionalText(cloudExercise?.exercise_name);

      if (cloudExerciseInstanceId === null || !exerciseName) {
        continue;
      }

      if (
        pendingExerciseDeletes.has({
          cloudId: cloudExerciseInstanceId,
          syncId: normalizeSyncId(cloudExercise?.sync_id),
          localId: remoteLocalExerciseInstanceId,
        })
      ) {
        continue;
      }

      // By the sync id, then the cloud id, and only then by a local id - and a
      // local id only when the sync ids agree (acceptLocalIdMatch): a phone
      // that started over reuses the numbers of the old phone's rows.
      const cloudExerciseSyncId = normalizeSyncId(cloudExercise?.sync_id);
      const localExercise =
        localExercisesBySyncId.get(cloudExerciseSyncId) ??
        localExercisesByCloudId.get(cloudExerciseInstanceId) ??
        acceptLocalIdMatch(
          localExercisesByRemoteLocalId.get(remoteLocalExerciseInstanceId),
          cloudExerciseSyncId
        ) ??
        acceptLocalIdMatch(
          localExercisesByLocalId.get(remoteLocalExerciseInstanceId),
          cloudExerciseSyncId
        ) ??
        null;

      if (
        (cloudExerciseSyncId && otherWorkoutsSyncIds.has(cloudExerciseSyncId)) ||
        (!localExercise && otherWorkoutsCloudIds.has(cloudExerciseInstanceId))
      ) {
        continue;
      }

      if (isCloudSnapshotDeleting(cloudExercise)) {
        if (
          !localExercise ||
          !syncIdsAllowSameRecord(localExercise.sync_id, cloudExerciseSyncId) ||
          // Marked only because of what it lies under.
          !isConfirmedCloudDelete(cloudExercise)
        ) {
          continue;
        }

        await weightliftingRepository.deleteSetsByExercise(
          db,
          localExercise.exercise_instance_id
        );
        await weightliftingRepository.deleteExerciseById(
          db,
          localExercise.exercise_instance_id
        );
        didHydrate = true;
        continue;
      }

      const exercisePayload = {
        cloudExerciseInstanceId,
        remoteLocalExerciseInstanceId,
        syncId: normalizeSyncId(cloudExercise?.sync_id),
        syncVersion: normalizeOptionalInteger(cloudExercise?.sync_version, 0),
        deletedAt: normalizeOptionalText(cloudExercise?.deleted_at),
        workoutId,
        exerciseName,
        exerciseOrder: normalizeExerciseOrder(cloudExercise?.exercise_order),
        sets: Math.max(0, normalizeOptionalInteger(cloudExercise?.sets, 0) ?? 0),
        visibleColumns: serializeVisibleColumns(cloudExercise?.visible_columns),
        note: normalizeOptionalText(cloudExercise?.note),
        done: normalizeBooleanFlag(cloudExercise?.done),
        // Null - no column yet, or an older app - keeps what the phone has.
        weightMode: normalizeInstanceWeightMode(cloudExercise?.weight_mode),
      };

      if (!localExercise && foreignWorkoutIds.has(cloudWorkoutTypeInstanceId)) {
        continue;
      }

      if (!localExercise) {
        const createdExerciseResult =
          await weightliftingRepository.createExerciseFromCloud(
            db,
            exercisePayload
          );
        const createdExercise = {
          exercise_instance_id: createdExerciseResult.lastInsertRowId,
          cloud_exercise_instance_id: cloudExerciseInstanceId,
          remote_local_exercise_instance_id: remoteLocalExerciseInstanceId,
          sync_id: exercisePayload.syncId,
          sync_version: exercisePayload.syncVersion,
          workout_type_instance_id: workoutId,
        };

        localExercisesByCloudId.set(cloudExerciseInstanceId, createdExercise);
        if (exercisePayload.syncId) {
          localExercisesBySyncId.set(exercisePayload.syncId, createdExercise);
        }
        if (remoteLocalExerciseInstanceId !== null) {
          localExercisesByRemoteLocalId.set(
            remoteLocalExerciseInstanceId,
            createdExercise
          );
          localExercisesByLocalId.set(
            remoteLocalExerciseInstanceId,
            createdExercise
          );
        }
        localExercisesByLocalId.set(
          createdExercise.exercise_instance_id,
          createdExercise
        );
        didHydrate = true;
        continue;
      }

      // An edit still waiting to upload is kept unless the cloud's copy is
      // newer - the exercise sync's rule (reconcileExerciseInstancesFromCloud).
      // Opening or copying a workout must not put the cloud's older note or
      // weight mode over one changed offline.
      if (
        Number(localExercise.needs_sync) === 1 &&
        compareEntitySyncVersions(localExercise, cloudExercise) >= 0
      ) {
        continue;
      }

      // A write since the read above keeps its flag, and goes up.
      const applied = await weightliftingRepository.updateExerciseFromCloud(db, {
        exerciseId: localExercise.exercise_instance_id,
        expectedSyncVersion: localExercise.sync_version,
        ...exercisePayload,
      });
      didHydrate = didHydrate || applied;
    }
  });

  const refreshedExercises = (
    await weightliftingRepository.getExercisesForCloudSync(db)
  ).filter(
    (exercise) => Number(exercise.workout_type_instance_id) === Number(workoutId)
  );
  const localExerciseIds = new Set(
    refreshedExercises.map((exercise) => exercise.exercise_instance_id)
  );
  const localExercisesByCloudExerciseId = new Map();

  for (const exercise of refreshedExercises) {
    const cloudExerciseInstanceId = normalizeOptionalInteger(
      resolveSideBySideCloudId(exercise, "cloud_exercise_instance_id"),
      null
    );

    if (cloudExerciseInstanceId !== null) {
      localExercisesByCloudExerciseId.set(cloudExerciseInstanceId, exercise);
    }
  }

  const cloudExerciseIds = [...localExercisesByCloudExerciseId.keys()];

  if (cloudExerciseIds.length === 0) {
    return didHydrate;
  }

  // The set sync's own column list, so a field added to the set (the
  // checklist in Services/AGENTS.md) is read here too. The hydration once had
  // a list of its own without set_type and amrap_target, and every warm-up it
  // wrote came back as a working set.
  const cloudSets = await restCountedColumn.withFallback(async () => {
    const { data, error: cloudSetsError } = await supabase
      .from(SET_CLOUD_TABLE)
      .select(restCountedColumn.selectColumns(SET_CLOUD_SYNC_SELECT))
      .eq("user_id", userId)
      .in("cloud_exercise_instance_id", cloudExerciseIds)
      .order("cloud_exercise_instance_id", { ascending: true })
      .order("id", { ascending: true });

    if (cloudSetsError) {
      throw cloudSetsError;
    }

    return data;
  });

  setDecimalColumns.learnFrom(cloudSets);

  const allLocalSets = await weightliftingRepository.getSetsForCloudSync(db);
  const localSets = allLocalSets.filter((set) =>
    localExerciseIds.has(set.exercise_instance_id)
  );
  // Sets this phone already has in another workout, for the same reason as the
  // exercises above. Without this a quick start got the old workout's weights:
  // they were fetched into the workout it copies, and copied from there.
  const otherWorkoutsCloudSetIds = new Set();
  const otherWorkoutsSetSyncIds = new Set();

  for (const set of allLocalSets) {
    if (localExerciseIds.has(set.exercise_instance_id)) {
      continue;
    }

    otherWorkoutsCloudSetIds.add(
      normalizeOptionalInteger(resolveSideBySideCloudId(set, "cloud_set_id"), null)
    );
    otherWorkoutsSetSyncIds.add(normalizeSyncId(set.sync_id));
  }

  // Whether a cloud 102 against this phone's 102.5 is the old integer
  // column's cut, or a copy to send up again, depends on what the column is
  // now. Asked as the set sync asks it (reconcileSetsFromCloud): once a
  // session, only with decimals to lose, and outside the transaction below,
  // because it is a request.
  if (
    setDecimalColumns.cloudKeepsDecimals() === null &&
    localSets.some(hasSetDecimals)
  ) {
    await setDecimalColumns.resolve(() => probeSetDecimalColumns(userId));
  }

  const localSetsByCloudId = new Map();
  const localSetsBySyncId = new Map();
  const localSetsByRemoteLocalId = new Map();
  const localSetsByLocalId = new Map();

  for (const localSet of localSets) {
    const cloudSetId = normalizeOptionalInteger(
      resolveSideBySideCloudId(localSet, "cloud_set_id"),
      null
    );
    const remoteLocalSetId = normalizeOptionalInteger(
      localSet.remote_local_set_id,
      null
    );
    const setSyncId = normalizeSyncId(localSet.sync_id);

    if (cloudSetId !== null) {
      localSetsByCloudId.set(cloudSetId, localSet);
    }

    if (setSyncId) {
      localSetsBySyncId.set(setSyncId, localSet);
    }

    if (remoteLocalSetId !== null) {
      localSetsByRemoteLocalId.set(remoteLocalSetId, localSet);
    }

    localSetsByLocalId.set(localSet.sets_id, localSet);
  }

  const foreignExerciseIds = await findForeignParentIds({
    tableName: EXERCISE_INSTANCE_CLOUD_TABLE,
    userId,
    childRows: (cloudSets ?? []).filter(
      (row) => !localSetsBySyncId.has(normalizeSyncId(row?.sync_id))
    ),
    localParents: localExercisesByCloudExerciseId,
  });

  await withTransaction(db, async () => {
    // Same reason as the exercises above.
    const pendingSetDeletes = createPendingDeleteIndex(
      await weightliftingRepository.getQueuedSetDeletes(db),
      { cloudIdColumn: "cloud_set_id", localIdColumn: "remote_local_set_id" }
    );

    for (const cloudSet of cloudSets ?? []) {
      const cloudSetId = normalizeOptionalInteger(cloudSet?.id, null);
      const remoteLocalSetId = normalizeOptionalInteger(
        cloudSet?.local_set_id,
        null
      );
      const cloudExerciseInstanceId = normalizeOptionalInteger(
        cloudSet?.cloud_exercise_instance_id,
        null
      );
      const parentExercise =
        localExercisesByCloudExerciseId.get(cloudExerciseInstanceId) ?? null;

      if (
        cloudSetId === null ||
        cloudExerciseInstanceId === null ||
        !parentExercise
      ) {
        continue;
      }

      if (
        pendingSetDeletes.has({
          cloudId: cloudSetId,
          syncId: normalizeSyncId(cloudSet?.sync_id),
          localId: remoteLocalSetId,
        })
      ) {
        continue;
      }

      // In the order the exercises above are matched, for the same reason.
      const cloudSetSyncId = normalizeSyncId(cloudSet?.sync_id);
      const localSet =
        localSetsBySyncId.get(cloudSetSyncId) ??
        localSetsByCloudId.get(cloudSetId) ??
        acceptLocalIdMatch(localSetsByRemoteLocalId.get(remoteLocalSetId), cloudSetSyncId) ??
        acceptLocalIdMatch(localSetsByLocalId.get(remoteLocalSetId), cloudSetSyncId) ??
        null;

      if (
        (cloudSetSyncId && otherWorkoutsSetSyncIds.has(cloudSetSyncId)) ||
        (!localSet && otherWorkoutsCloudSetIds.has(cloudSetId))
      ) {
        continue;
      }

      if (isCloudSnapshotDeleting(cloudSet)) {
        if (
          !localSet ||
          !syncIdsAllowSameRecord(localSet.sync_id, cloudSetSyncId) ||
          !isConfirmedCloudDelete(cloudSet)
        ) {
          continue;
        }

        await weightliftingRepository.deleteSetById(db, localSet.sets_id);
        didHydrate = true;
        continue;
      }

      const versionOrder = localSet
        ? compareEntitySyncVersions(localSet, cloudSet)
        : 0;

      // An edit still waiting to upload is kept unless the cloud's copy is
      // newer - the set sync's rule. Opening or copying a workout must not
      // put the cloud's older weight over one typed offline.
      if (localSet && Number(localSet.needs_sync) === 1 && versionOrder >= 0) {
        continue;
      }

      // Every field read the way the set sync reads it (SYNCED_FIELDS.Set).
      // Weight and RPE keep their decimals, and a cut-off copy in the cloud
      // (102 for this phone's 102.5, from before the column kept them) does
      // not overwrite the phone's. Once the column keeps decimals, such a set
      // is sent up again (reupload), as reconcileSetsFromCloud does it.
      // A cloud row that does not say whether its rest was counted keeps the
      // phone's flag, as the set sync reads it.
      const knownCloudSet = withKnownRestCounted(cloudSet, localSet);
      const decimals = localSet
        ? resolveCloudSetDecimals({
            localSnapshot: getComparableSetSnapshot(localSet),
            cloudSnapshot: getComparableSetSnapshot(knownCloudSet),
            cloudKeepsDecimals: setDecimalColumns.cloudKeepsDecimals(),
            versionOrder,
          })
        : { cloudSnapshot: getComparableSetSnapshot(knownCloudSet), reupload: false };
      const cloudValues = decimals.cloudSnapshot;

      const setPayload = {
        cloudSetId,
        remoteLocalSetId,
        syncId: normalizeSyncId(cloudSet?.sync_id),
        syncVersion: normalizeOptionalInteger(cloudSet?.sync_version, 0),
        deletedAt: normalizeOptionalText(cloudSet?.deleted_at),
        exerciseId: parentExercise.exercise_instance_id,
        setNumber: cloudValues.set_number ?? 1,
        personalRecord: cloudValues.personal_record,
        pause: cloudValues.pause,
        rpe: cloudValues.rpe,
        weight: cloudValues.weight,
        rmPercentage: cloudValues.rm_percentage,
        reps: cloudValues.reps,
        done: cloudValues.done,
        failed: cloudValues.failed,
        amrap: cloudValues.amrap,
        setType: cloudValues.set_type,
        amrapTarget: cloudValues.amrap_target,
        note: cloudValues.note,
        restCounted: cloudValues.rest_counted,
      };

      if (!localSet && foreignExerciseIds.has(cloudExerciseInstanceId)) {
        continue;
      }

      if (!localSet) {
        await weightliftingRepository.createSetFromCloud(db, setPayload);
        didHydrate = true;
        continue;
      }

      const applied = await weightliftingRepository.updateSetFromCloud(db, {
        setId: localSet.sets_id,
        expectedSyncVersion: localSet.sync_version,
        ...setPayload,
      });
      didHydrate = didHydrate || applied;

      if (applied && decimals.reupload) {
        // updateSetFromCloud marks the set clean, and the cloud still holds
        // it cut off: without this it stays 102 there, and the next phone
        // restores 102. The same edit goes up once more, with its decimals.
        await weightliftingRepository.markSetForUpload(db, {
          setId: localSet.sets_id,
        });
      }
    }

    await weightliftingRepository.refreshExerciseDerivedFieldsFromSets(db);
  });

  return didHydrate;
}

export async function syncStrengthWorkoutDataFromCloud(db) {
  const programServiceModule = await import("./programService");
  return enqueueSync(() => programServiceModule.syncSetsWithCloud(db));
}

export async function hydrateStrengthWorkoutDataForWorkout(
  db,
  workoutId,
  { forceTargetedHydration = false } = {}
) {
  let exercises = await loadWorkoutExercisesFromLocal(db, workoutId);

  if (
    !forceTargetedHydration &&
    !shouldHydrateWorkoutExerciseData(exercises)
  ) {
    return exercises;
  }

  let targetedHydrationError = null;

  try {
    await hydrateWorkoutStrengthDataFromCloud(db, workoutId);
    exercises = await loadWorkoutExercisesFromLocal(db, workoutId);
  } catch (hydrateError) {
    targetedHydrationError = hydrateError;
  }

  if (!shouldHydrateWorkoutExerciseData(exercises)) {
    return exercises;
  }

  let syncError = null;

  try {
    await syncStrengthWorkoutDataFromCloud(db);
    exercises = await loadWorkoutExercisesFromLocal(db, workoutId);
  } catch (error) {
    syncError = error;
  }

  if (shouldHydrateWorkoutExerciseData(exercises)) {
    if (targetedHydrationError || syncError) {
      throw new Error(
        t("workout.errors.hydrationFailed", {
          targeted:
            targetedHydrationError?.message ??
            t("workout.errors.unknownTargetedHydration"),
          global:
            syncError?.message ?? t("workout.errors.unknownGlobalSync"),
        })
      );
    }

    console.warn(
      "Workout hydration completed, but the workout is still missing exercise or set data.",
      { workoutId }
    );
  }

  return exercises;
}

export async function getWorkoutExercises(
  db,
  workoutId,
  { ensureHydrated = false } = {}
) {
  let exercises = await loadWorkoutExercisesFromLocal(db, workoutId);

  if (ensureHydrated && shouldHydrateWorkoutExerciseData(exercises)) {
    try {
      exercises = await hydrateStrengthWorkoutDataForWorkout(db, workoutId);
    } catch (error) {
      console.warn(
        "Unable to hydrate strength workout exercises from cloud:",
        error
      );
    }
  }

  if (ensureHydrated) {
    reclassifyWorkoutLabelInBackground(db, workoutId);
  }

  return exercises;
}

export async function reclassifyWorkoutLabel(db, workoutId, options = {}) {
  const resolvedWorkoutId = normalizeRequiredId(workoutId, "workoutId");
  const metadata = await workoutService.getWorkoutPageMetadata(
    db,
    resolvedWorkoutId
  );

  if (!metadata) {
    return {
      changed: false,
      label: null,
      skippedReason: "missing_workout",
    };
  }

  if (!isClassifiableWorkoutType(metadata.workout_type)) {
    return {
      changed: false,
      label: metadata.workout_instance_label ?? null,
      skippedReason: "unsupported_workout_type",
    };
  }

  if (
    !options.force &&
    !isWorkoutLabelAutoAssignable({
      label: metadata.workout_instance_label,
      workoutType: metadata.workout_type,
    })
  ) {
    return {
      changed: false,
      label: metadata.workout_instance_label ?? null,
      skippedReason: "manual_label",
    };
  }

  const exercises = await weightliftingRepository.getWorkoutClassificationExercises(
    db,
    resolvedWorkoutId
  );

  if (exercises.length === 0) {
    return {
      changed: false,
      label: metadata.workout_instance_label ?? null,
      skippedReason: "missing_exercises",
    };
  }

  let officialSignalsByExerciseId = new Map();

  try {
    officialSignalsByExerciseId =
      await getOfficialClassificationGroupSignals(exercises);
  } catch (error) {
    console.warn("Unable to load official exercise classification metadata:", error);
  }

  const classificationInput = buildClassificationInput(
    exercises,
    officialSignalsByExerciseId
  );
  const classification = classifyWorkoutFromMuscleGroups(classificationInput);
  const nextLabel = classification.label;

  if (!nextLabel) {
    return {
      changed: false,
      label: metadata.workout_instance_label ?? null,
      skippedReason: classification.skippedReason ?? "missing_metadata",
    };
  }

  if (
    normalizeClassificationNameKey(metadata.workout_instance_label) ===
    normalizeClassificationNameKey(nextLabel)
  ) {
    return {
      changed: false,
      label: nextLabel,
      skippedReason: "unchanged",
    };
  }

  await workoutService.updateWorkoutLabel(db, {
    workoutId: resolvedWorkoutId,
    label: nextLabel,
  });

  return {
    changed: true,
    label: nextLabel,
  };
}

/**
 * Adds one exercise, with its first set, to the end of a workout. Returns the
 * new exercise's id, so the "Add exercise" picker can take it out again when
 * its + is pressed a second time.
 */
export async function addExerciseToWorkout(db, { workoutId, exerciseName }) {
  const [visibleColumns, catalogEntry] = await Promise.all([
    resolveExerciseVisibleColumnsForNewExercise(db, exerciseName),
    weightliftingRepository.getExerciseCatalogEntryByName(db, exerciseName),
  ]);
  // The exercise's current choice (4d): per side if that is how the person
  // writes it now, for this workout too. A custom exercise's is its own
  // setting; a catalog exercise's is kept in sync by the column preference.
  const weightMode = resolveWeightMode(null, catalogEntry?.weight_mode);
  let exerciseId = null;

  await withTransaction(db, async () => {
    const nextExerciseOrder =
      await weightliftingRepository.getNextExerciseOrderForWorkout(
        db,
        workoutId
      );

    const created = await weightliftingRepository.createExercise(db, {
      workoutId,
      exerciseName,
      sets: 1,
      visibleColumns,
      exerciseOrder: normalizeExerciseOrder(
        nextExerciseOrder?.exercise_order,
        1
      ),
      weightMode,
    });

    // The exercise arrives with its first set already there. Adding an exercise
    // and then adding a set to it were always the same intention, and the empty
    // exercise in between was a state nobody wanted to be in.
    //
    // Its values come from the last time this exercise was done, so the common
    // case - same weight, same reps, same rest as last week - needs no typing
    // at all. If it has never been done, the fields are empty as before.
    const previousSet =
      await weightliftingRepository.getLastSetValuesForExerciseName(db, {
        exerciseName,
        excludeExerciseId: created?.lastInsertRowId ?? null,
      });

    await weightliftingRepository.createSet(db, {
      setNumber: 1,
      exerciseId: created.lastInsertRowId,
      ...carriedSetValues(previousSet, weightMode),
    });

    exerciseId = created.lastInsertRowId ?? null;

    await workoutRepository.updateWorkoutDone(db, {
      workoutId,
      done: false,
    });

    await workoutService.refreshWorkoutHierarchyCompletion(db, workoutId);
  });

  reclassifyWorkoutLabelInBackground(db, workoutId);
  syncExerciseInstancesInBackground(db);
  // Adding an exercise now creates a row in "Set" as well, so that table has to
  // be pushed too. Without this the set exists on this phone only.
  syncSetsInBackground(db);

  return { exerciseId };
}

/**
 * The exercises in a workout right now, as `{ exerciseId, exerciseName }` in
 * their order - what the "Add exercise" picker snapshots when it opens.
 */
export async function getWorkoutExerciseEntries(db, workoutId) {
  const rows = await weightliftingRepository.getExercisesByWorkoutId(db, workoutId);

  return (rows ?? [])
    .filter((row) => row?.exercise_id !== null && row?.exercise_id !== undefined && row?.exercise_name)
    .map((row) => ({ exerciseId: Number(row.exercise_id), exerciseName: row.exercise_name }));
}

async function resequenceWorkoutExerciseOrder(db, workoutId) {
  const exercises = await weightliftingRepository.getExerciseOrderByWorkout(
    db,
    workoutId
  );
  let didChange = false;

  for (let index = 0; index < exercises.length; index += 1) {
    const exercise = exercises[index];
    const exerciseOrder = index + 1;

    if (Number(exercise.exercise_order) === exerciseOrder) {
      continue;
    }

    await weightliftingRepository.updateExerciseOrder(db, {
      exerciseId: exercise.exercise_instance_id,
      exerciseOrder,
    });
    didChange = true;
  }

  return didChange;
}

export async function reorderWorkoutExercises(db, { workoutId, exerciseIds }) {
  const resolvedWorkoutId = normalizeRequiredId(workoutId, "workoutId");
  const orderedExerciseIds = [...new Set(
    (exerciseIds ?? [])
      .map((exerciseId) => Number(exerciseId))
      .filter((exerciseId) => Number.isFinite(exerciseId))
  )];
  let didChange = false;

  if (orderedExerciseIds.length !== (exerciseIds ?? []).length) {
    throw new Error(t("workout.errors.reorderInvalidId"));
  }

  await withTransaction(db, async () => {
    const currentExercises =
      await weightliftingRepository.getExerciseOrderByWorkout(
        db,
        resolvedWorkoutId
      );
    const currentExerciseIds = currentExercises.map((exercise) =>
      Number(exercise.exercise_instance_id)
    );
    const currentExerciseIdSet = new Set(currentExerciseIds);

    if (
      orderedExerciseIds.length !== currentExerciseIds.length ||
      orderedExerciseIds.some(
        (exerciseId) => !currentExerciseIdSet.has(exerciseId)
      )
    ) {
      throw new Error(t("workout.errors.reorderMismatch"));
    }

    const currentOrdersById = new Map(
      currentExercises.map((exercise) => [
        Number(exercise.exercise_instance_id),
        Number(exercise.exercise_order),
      ])
    );

    for (let index = 0; index < orderedExerciseIds.length; index += 1) {
      const exerciseId = orderedExerciseIds[index];
      const exerciseOrder = index + 1;

      if (currentOrdersById.get(exerciseId) === exerciseOrder) {
        continue;
      }

      await weightliftingRepository.updateExerciseOrder(db, {
        exerciseId,
        exerciseOrder,
      });
      didChange = true;
    }
  });

  if (didChange) {
    syncExerciseInstancesInBackground(db);
  }

  return didChange;
}

export async function deleteExercise(db, exerciseId) {
  let workoutId = null;

  await withTransaction(db, async () => {
    const exercise = await weightliftingRepository.getWorkoutIdByExercise(
      db,
      exerciseId
    );
    const syncMetadata = await weightliftingRepository.getExerciseSyncMetadata(
      db,
      exerciseId
    );
    const remoteLocalExerciseInstanceId =
      Number(syncMetadata?.remote_local_exercise_instance_id) ||
      Number(syncMetadata?.exercise_instance_id) ||
      Number(exerciseId) ||
      null;
    const deleteSyncVersion = createNextSyncVersion(syncMetadata?.sync_version);

    const cloudExerciseInstanceId = resolveSideBySideCloudId(
      syncMetadata,
      "cloud_exercise_instance_id"
    );

    if (cloudExerciseInstanceId !== null || remoteLocalExerciseInstanceId !== null) {
      await weightliftingRepository.queueExerciseInstanceDeleteSync(db, {
        cloudExerciseInstanceId,
        remoteLocalExerciseInstanceId,
        syncId: normalizeSyncId(syncMetadata?.sync_id),
        syncVersion: deleteSyncVersion,
        deletedAt: new Date().toISOString(),
      });
    }

    await queueCloudDeletesForExerciseSets(db, exerciseId);
    await weightliftingRepository.deleteSetsByExercise(db, exerciseId);
    await weightliftingRepository.deleteExerciseById(db, exerciseId);

    if (exercise?.workout_id) {
      workoutId = exercise.workout_id;
      await resequenceWorkoutExerciseOrder(db, exercise.workout_id);
      await workoutService.refreshWorkoutHierarchyCompletion(
        db,
        exercise.workout_id
      );
    }
  });

  reclassifyWorkoutLabelInBackground(db, workoutId);

  syncExerciseInstancesInBackground(db);
}

/**
 * The three fields a new set inherits: rest, reps and weight.
 *
 * Deliberately not RPE, AMRAP or the note. Those describe what happened on one
 * particular set, and carrying them forward would put a claim in the row that
 * nobody made.
 */
function carriedSetValues(previousSet, weightMode = null) {
  // From another workout written the other way (4d), the weight comes over
  // converted, the way a switch converts it: 45 for both sides is 22,5 per
  // side. Within one exercise the mode is the same and nothing changes.
  const weight =
    weightMode && previousSet?.weight_mode
      ? toggleWeight(previousSet?.weight, previousSet.weight_mode, weightMode)
      : previousSet?.weight ?? null;

  return {
    // Never a rest the app counted: the queries already leave one out, and
    // this says so for any caller handing in a whole row.
    pause: carriedRestOf(previousSet),
    reps: previousSet?.reps ?? null,
    weight,
  };
}

export async function addSetToExercise(db, exerciseId) {
  let workoutId = null;

  await withTransaction(db, async () => {
    const exercise = await weightliftingRepository.getWorkoutIdByExercise(
      db,
      exerciseId
    );
    const row = await weightliftingRepository.countSetsByExercise(db, exerciseId);
    // Set two starts where set one left off, and so on. A working set almost
    // always repeats the one before it, and typing the same three numbers again
    // is the most repeated action in the app.
    const previousSet = await weightliftingRepository.getLastSetValuesForExercise(
      db,
      exerciseId
    );

    await weightliftingRepository.createSet(db, {
      setNumber: (row?.count ?? 0) + 1,
      exerciseId,
      ...carriedSetValues(previousSet),
    });

    await weightliftingRepository.updateExerciseSetCount(db, exerciseId);
    await weightliftingRepository.updateExerciseDoneFromSets(db, exerciseId);

    if (exercise?.workout_id) {
      workoutId = exercise.workout_id;
      await workoutService.refreshWorkoutHierarchyCompletion(
        db,
        exercise.workout_id
      );
    }
  });

  reclassifyWorkoutLabelInBackground(db, workoutId);

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);
}

export async function updateExerciseVisibleColumns(
  db,
  { exerciseId, columns }
) {
  const exercise = await weightliftingRepository.getExerciseInstanceById(
    db,
    exerciseId
  );

  await weightliftingRepository.updateExerciseVisibleColumns(db, {
    exerciseId,
    columns,
  });

  if (exercise?.exercise_name) {
    await saveExerciseColumnPreference(db, {
      exerciseName: exercise.exercise_name,
      columns,
    });
    syncExerciseColumnPreferencesInBackground(db);
  }

  syncExerciseInstancesInBackground(db);
}

export async function updateExerciseNote(db, { exerciseId, note }) {
  await weightliftingRepository.updateExerciseNote(db, {
    exerciseId,
    note,
  });
  syncExerciseInstancesInBackground(db);
}

// The columns a preference row starts with when the first thing it records
// is a weight mode: the ones this card shows now, so writing the row changes
// nothing about the columns.
function visibleColumnsForNewPreference(context) {
  const instanceColumns = isAppDefaultVisibleColumns(context?.visible_columns)
    ? null
    : context?.visible_columns;

  return JSON.stringify(
    resolveVisibleColumns(
      context?.preference_visible_columns,
      instanceColumns,
      context?.default_visible_columns
    )
  );
}

/**
 * Switches one workout's exercise between per side and both sides (4d).
 *
 * Every set of the exercise in this workout is converted - ticked off or
 * not, reps untouched, an empty weight left empty - and rounded to 0.25 kg.
 * The workout's exercise and the exercise itself both take the new mode, so
 * the next workout is written the same way; for a catalog exercise the choice
 * is kept in the column preference so it follows the person to a new phone,
 * for a custom one in its own row. Earlier workouts are not touched, and
 * neither are the record flags: a switch changes the unit, not the lift.
 * The %1RM is of the weight as written (rmPercentageOf), so it is worked out
 * again from the converted weight, as writeSetWeight would: per side it
 * halves with the number, both sides it doubles. A %1RM typed with no
 * estimate to work from is left as it was.
 *
 * Returns what `undoExerciseWeightModeSwitch` needs to put everything back
 * exactly - the weights as they were, not converted back through the
 * rounding - and the numbers for the message. Null when nothing changed.
 */
export async function switchExerciseWeightMode(db, { exerciseId, weightMode }) {
  const resolvedExerciseId = normalizeRequiredId(exerciseId, "exerciseId");
  const nextMode = weightModeOf(weightMode);
  const preferenceUserId = await getCurrentExerciseColumnPreferenceUserId();
  let undo = null;

  await withTransaction(db, async () => {
    const context = await weightliftingRepository.getExerciseWeightModeContext(db, {
      exerciseId: resolvedExerciseId,
      preferenceUserId,
    });

    // A bodyweight exercise has no switch: its owner said the weight is the
    // body's, and writing per side over that would lose it.
    if (!context?.exercise_name || context.exercise_weight_mode === "bodyweight") {
      return;
    }

    const previousMode = resolveWeightMode(
      context.weight_mode,
      context.exercise_weight_mode
    );

    if (previousMode === nextMode) {
      return;
    }

    const sets = await weightliftingRepository.getSetsByExercise(
      db,
      resolvedExerciseId
    );
    const changes = planWeightModeSwitch(sets, previousMode, nextMode);
    const estimateFor = createExerciseEstimateLookup(db);
    const rmPercentageBySetId = new Map(
      sets.map((set) => [Number(set.sets_id), set.rm_percentage ?? null])
    );
    const undoSets = [];

    for (const change of changes) {
      if (change.next === change.previous) {
        continue;
      }

      await weightliftingRepository.updateSetField(db, {
        field: "weight",
        value: change.next,
        setId: change.setId,
      });

      const rmPercentageRewritten = await rewriteSetRmPercentage(db, {
        setId: change.setId,
        weight: change.next,
        estimatedWeight: await estimateFor(change.setId),
      });

      undoSets.push({
        setId: change.setId,
        weight: change.previous,
        // What the switch wrote: the undo only puts back a set still at it.
        switchedWeight: change.next,
        rmPercentage: rmPercentageBySetId.get(Number(change.setId)) ?? null,
        rmPercentageRewritten,
      });
    }

    await weightliftingRepository.updateExerciseInstanceWeightMode(db, {
      exerciseId: resolvedExerciseId,
      weightMode: nextMode,
    });

    const hasExerciseRow = context.exercise_weight_mode !== null &&
      context.exercise_weight_mode !== undefined;
    const isCatalogExercise = Number(context.is_custom) !== 1;

    if (hasExerciseRow) {
      await weightliftingRepository.updateExerciseWeightMode(db, {
        exerciseName: context.exercise_name,
        weightMode: nextMode,
      });
    }

    if (isCatalogExercise) {
      await weightliftingRepository.upsertExerciseWeightModePreference(db, {
        userId: preferenceUserId,
        cloudExerciseId: normalizeOptionalInteger(context.cloud_exercise_id, null),
        exerciseName: context.exercise_name,
        weightMode: nextMode,
        visibleColumns: visibleColumnsForNewPreference(context),
      });
    }

    // The number the tabs showed, before and after: the message quotes it.
    const shownWeight = pickTabWeight(orderSetsForDisplay(sets));

    undo = {
      exerciseId: resolvedExerciseId,
      exerciseName: context.exercise_name,
      workoutId: context.workout_id ?? null,
      from: previousMode,
      to: nextMode,
      // Written back exactly. Never null: a null is not sent to the cloud,
      // so the undo of a switch that already went up would not follow it.
      previousInstanceMode: normalizeInstanceWeightMode(context.weight_mode) ?? previousMode,
      previousExerciseMode: hasExerciseRow ? context.exercise_weight_mode : null,
      previousPreferenceMode:
        normalizeInstanceWeightMode(context.preference_weight_mode) ??
        weightModeOf(context.exercise_weight_mode),
      isCatalogExercise,
      sets: undoSets,
      shown: {
        from: shownWeight,
        to: toggleWeight(shownWeight, previousMode, nextMode),
      },
    };
  });

  if (!undo) {
    return null;
  }

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);

  if (undo.isCatalogExercise) {
    syncExerciseColumnPreferencesInBackground(db);
  } else {
    syncCustomExercisesInBackground(db);
  }

  // The lock-screen card and Home read the workout's weights.
  notifyWorkoutDataChanged("sets");

  return undo;
}

// The 1RM estimate for the sets of one exercise in one workout. It comes from
// the exercise's name and the program the workout is in, never from the set,
// so a switch or its undo asks for it once instead of once per set - a join
// over eight tables each time (PR #294's review).
function createExerciseEstimateLookup(db) {
  let estimate;

  return async (setId) => {
    if (estimate === undefined) {
      estimate = await getEstimatedWeightForSet(db, setId);
    }

    return estimate;
  };
}

// A set's %1RM worked out again for a weight a switch or its undo wrote, when
// there is an estimate to work it out from. True when it was written.
async function rewriteSetRmPercentage(db, { setId, weight, estimatedWeight }) {
  if (weight === null || estimatedWeight === null || estimatedWeight === undefined) {
    return false;
  }

  await weightliftingRepository.updateSetField(db, {
    field: "rm_percentage",
    value: rmPercentageOf(weight, estimatedWeight),
    setId,
  });

  return true;
}

function isSameWeight(left, right) {
  const a = normalizeOptionalNumber(left);
  const b = normalizeOptionalNumber(right);

  return a === null || b === null ? a === b : Math.abs(a - b) < 1e-9;
}

/**
 * Puts a switch back, from what `switchExerciseWeightMode` returned, and
 * both modes and the preference as they were.
 *
 * Every set goes back to the mode it was in. One still at the weight the
 * switch gave it gets its old weight exactly (and its old %1RM). One changed
 * since - the undo waits five seconds, long enough to fix a set - or added
 * since keeps what the person wrote, converted back like the switch converts;
 * putting the old weight over it lost the change. A set deleted in the
 * meantime is simply not there to put back.
 */
export async function undoExerciseWeightModeSwitch(db, undo) {
  const exerciseId = normalizeOptionalInteger(undo?.exerciseId, null);

  if (exerciseId === null) {
    return false;
  }

  const preferenceUserId = await getCurrentExerciseColumnPreferenceUserId();
  const restoreMode = weightModeOf(undo.from);

  await withTransaction(db, async () => {
    const switchedBySetId = new Map(
      (undo.sets ?? []).map((set) => [Number(set.setId), set])
    );
    const current = await weightliftingRepository.getSetsByExercise(db, exerciseId);
    const estimateFor = createExerciseEstimateLookup(db);

    for (const change of planWeightModeSwitch(current, undo.to, restoreMode)) {
      const switched = switchedBySetId.get(Number(change.setId));

      if (switched && isSameWeight(change.previous, switched.switchedWeight)) {
        await weightliftingRepository.updateSetField(db, {
          field: "weight",
          value: switched.weight,
          setId: change.setId,
        });

        if (switched.rmPercentageRewritten) {
          await weightliftingRepository.updateSetField(db, {
            field: "rm_percentage",
            value: switched.rmPercentage,
            setId: change.setId,
          });
        }

        continue;
      }

      if (change.next === change.previous) {
        continue;
      }

      await weightliftingRepository.updateSetField(db, {
        field: "weight",
        value: change.next,
        setId: change.setId,
      });
      await rewriteSetRmPercentage(db, {
        setId: change.setId,
        weight: change.next,
        estimatedWeight: await estimateFor(change.setId),
      });
    }

    await weightliftingRepository.updateExerciseInstanceWeightMode(db, {
      exerciseId,
      weightMode: weightModeOf(undo.previousInstanceMode),
    });

    if (undo.previousExerciseMode) {
      await weightliftingRepository.updateExerciseWeightMode(db, {
        exerciseName: undo.exerciseName,
        weightMode: undo.previousExerciseMode,
      });
    }

    if (undo.isCatalogExercise) {
      const context = await weightliftingRepository.getExerciseWeightModeContext(db, {
        exerciseId,
        preferenceUserId,
      });

      await weightliftingRepository.upsertExerciseWeightModePreference(db, {
        userId: preferenceUserId,
        cloudExerciseId: normalizeOptionalInteger(context?.cloud_exercise_id, null),
        exerciseName: undo.exerciseName,
        weightMode: weightModeOf(undo.previousPreferenceMode),
        visibleColumns: visibleColumnsForNewPreference(context),
      });
    }
  });

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);

  if (undo.isCatalogExercise) {
    syncExerciseColumnPreferencesInBackground(db);
  } else {
    syncCustomExercisesInBackground(db);
  }

  notifyWorkoutDataChanged("sets");

  return true;
}

export async function updateStrengthSetDone(
  db,
  { workoutId, setId, done, failed = 0, source = null, at = null }
) {
  let personalRecordSetIds = [];

  await withTransaction(db, async () => {
    await weightliftingRepository.updateSetDone(db, { setId, done, failed });
    personalRecordSetIds = await refreshPersonalRecordsForSet(db, setId);
    await weightliftingRepository.updateExerciseDoneBySet(db, setId);
    await workoutService.refreshWorkoutHierarchyCompletion(db, workoutId);
  });

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);

  // Home's Quick start panel is waiting under the workout screen: it moves on
  // to the next set, and celebrates if this one was a record.
  const isDone = Boolean(done);
  const isFailed = isDone && Boolean(failed);

  // The rest counted up after the set before ends here and is written; this
  // set gets one if it has no rest of its own (Utils/restCountUp.js). `at` is
  // the tap, for one on the lock screen handled later. Never fails the tick.
  try {
    await restCountUpService.handleSetCompletion(db, {
      workoutId,
      setId,
      done: isDone,
      failed: isFailed,
      ...(at !== null && Number.isFinite(Number(at)) ? { at: Number(at) } : {}),
    });
  } catch (error) {
    console.error("Could not count the rest after the set:", error);
  }

  notifyWorkoutSetChanged({
    workoutId,
    setId,
    done: isDone,
    failed: isFailed,
    personalRecord:
      isDone &&
      !isFailed &&
      personalRecordSetIds.some((recordSetId) => Number(recordSetId) === Number(setId)),
    source,
  });

  return { personalRecordSetIds };
}

/**
 * Restart, for a strength workout: back to before it was started.
 *
 * Every set ticked off - done or failed - goes back to not done, written the
 * way unticking it on the workout screen writes it (updateStrengthSetDone), so
 * the records go back to the sets that held them before and the exercises are
 * no longer done; and the workout's timer and completion go to nothing, as
 * workoutService.resetWorkoutState writes them. Then the day, week and block
 * above it follow.
 *
 * All of it is one transaction. Two used to commit one after the other, so a
 * failure in the second left sets unticked - and uploaded - under a workout
 * still finished and timed. Now a failure changes nothing, and throws.
 * One upload and one notice for Home and the lock-screen card, rather than
 * one of each per set. Resolves with how many sets were ticked off.
 */
export async function restartStrengthWorkout(db, workoutId) {
  const resolvedWorkoutId = normalizeRequiredId(workoutId, "workoutId");
  let resetSetCount = 0;

  // Every set goes back to not done, so there is no rest to keep.
  restCountUpService.cancelRestCountUp({ workoutId: resolvedWorkoutId });

  await withTransaction(db, async () => {
    const rows = await weightliftingRepository.getLiveWorkoutSets(
      db,
      resolvedWorkoutId
    );
    const tickedSets = rows.filter(
      (row) =>
        row.sets_id !== null &&
        row.sets_id !== undefined &&
        (Number(row.done) === 1 || Number(row.failed) === 1)
    );

    for (const set of tickedSets) {
      await weightliftingRepository.updateSetDone(db, {
        setId: set.sets_id,
        done: 0,
      });
    }

    for (const exerciseId of new Set(
      tickedSets.map((set) => set.exercise_instance_id)
    )) {
      await weightliftingRepository.updateExerciseDoneFromSets(db, exerciseId);
    }

    for (const exerciseName of new Set(
      tickedSets.map((set) => set.exercise_name)
    )) {
      await refreshPersonalRecordsForExerciseName(db, exerciseName);
    }

    await workoutRepository.resetWorkoutStateFields(db, resolvedWorkoutId);
    await workoutService.refreshWorkoutHierarchyCompletion(db, resolvedWorkoutId);
    resetSetCount = tickedSets.length;
  });

  // The workout row changed either way: the lock-screen card and the square
  // in the bottom navigation are rebuilt on this, as after resetWorkoutState.
  notifyWorkoutDataChanged("workouts");
  pushDirtyStrengthHierarchyInBackground(db);

  if (resetSetCount > 0) {
    notifyWorkoutSetChanged({
      workoutId: resolvedWorkoutId,
      setId: null,
      done: false,
      failed: false,
      personalRecord: false,
    });
  }

  return resetSetCount;
}

/**
 * The running workout, for the Quick start panel on Home: its next set, the
 * set finished last and whether that was a record, the latest set for a
 * workout filled as you go, and how many sets are done of how many. The
 * reasoning is in Utils/liveQuickStart, where it is tested.
 *
 * `recentSetId` is the set the workout screen reported last, so "finished
 * last" means finished last even when sets are done out of order.
 */
export async function getLiveWorkoutProgress(db, { workoutId, recentSetId = null }) {
  const resolvedWorkoutId = normalizeRequiredId(workoutId, "workoutId");
  const rows = await weightliftingRepository.getLiveWorkoutSets(db, resolvedWorkoutId);

  return buildLiveWorkoutProgress(rows, { recentSetId });
}

export async function deleteSet(db, setId) {
  let workoutId = null;

  await withTransaction(db, async () => {
    const set = await weightliftingRepository.getExerciseAndWorkoutBySetId(
      db,
      setId
    );

    if (!set) {
      return;
    }

    workoutId = set.workout_id;
    const syncMetadata = await weightliftingRepository.getSetSyncMetadata(
      db,
      setId
    );
    const remoteLocalSetId =
      Number(syncMetadata?.remote_local_set_id) ||
      Number(syncMetadata?.sets_id) ||
      Number(setId) ||
      null;
    const deleteSyncVersion = createNextSyncVersion(syncMetadata?.sync_version);

    const cloudSetId = resolveSideBySideCloudId(syncMetadata, "cloud_set_id");

    if (cloudSetId !== null || remoteLocalSetId !== null) {
      await weightliftingRepository.queueSetDeleteSync(db, {
        cloudSetId,
        remoteLocalSetId,
        syncId: normalizeSyncId(syncMetadata?.sync_id),
        syncVersion: deleteSyncVersion,
        deletedAt: new Date().toISOString(),
      });
    }

    await weightliftingRepository.deleteSetById(db, setId);
    await refreshPersonalRecordsForExerciseName(db, set.exercise_name);

    const sets = await weightliftingRepository.getSetIdsByExercise(
      db,
      set.exercise_instance_id
    );
    let setNumber = 1;
    for (const row of sets) {
      await weightliftingRepository.updateSetNumber(db, {
        setId: row.sets_id,
        setNumber,
      });
      setNumber += 1;
    }

    await weightliftingRepository.updateExerciseSetCount(db, set.exercise_instance_id);
    await weightliftingRepository.updateExerciseDoneFromSets(db, set.exercise_instance_id);
    await workoutService.refreshWorkoutHierarchyCompletion(db, set.workout_id);
  });

  reclassifyWorkoutLabelInBackground(db, workoutId);

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);
}

/**
 * Changes what kind of set a set is.
 *
 * A type change moves a set in or out of the records - a done set turned into
 * a warm-up loses its record straight away, and one turned back can win it -
 * so the records for the exercise are worked out again in the same
 * transaction, the way a changed weight or rep count does.
 */
export async function setSetType(db, { setId, setType, amrapTarget = null }) {
  const result = await withTransaction(db, async () => {
    await weightliftingRepository.updateSetType(db, {
      setId,
      setType,
      amrapTarget,
      // A warm-up starts empty: the numbers a new set copies from the one
      // above are working weights, and a warm-up is not done at those. What
      // the person types in afterwards stays.
      clearUnfinishedLoad: setType === "warmup",
    });

    return {
      personalRecordSetIds: await refreshPersonalRecordsForSet(db, setId),
    };
  });

  syncSetsInBackground(db);
  return result;
}

export async function updateSetField(db, { field, value, setId }) {
  // set_type and its amrap mirror are written together or not at all, and
  // this writes one column. Routed, not refused, so the screens that still say
  // updateField("amrap", 1) keep working while they are moved across.
  if (field === "amrap" || field === "set_type") {
    const setType =
      field === "set_type" ? value : Number(value) === 1 ? "amrap" : "working";

    return { ...(await setSetType(db, { setId, setType })), value };
  }

  // The service is the only way a set reaches the database, so the ceiling
  // sits here rather than on each of the screens that can edit one.
  const storedValue = isClampedSetField(field)
    ? clampSetValue(field, value)
    : value;

  const result = await withTransaction(db, async () => {
    // A rest typed by hand is planned, whatever the app counted there before.
    if (field === "pause") {
      await weightliftingRepository.updateSetRest(db, {
        setId,
        pause: storedValue,
      });
      return null;
    }

    await weightliftingRepository.updateSetField(db, {
      field,
      value: storedValue,
      setId,
    });

    if (field !== "weight" && field !== "reps") {
      return null;
    }

    return {
      personalRecordSetIds: await refreshPersonalRecordsForSet(db, setId),
    };
  });

  syncSetsInBackground(db);
  return { ...(result ?? {}), value: storedValue };
}

export async function updateSetRmPercentage(db, { setId, rmPercentage }) {
  const nextRmPercentage = clampSetValue("rm_percentage", rmPercentage);

  const result = await withTransaction(db, async () => {
    await weightliftingRepository.updateSetField(db, {
      field: "rm_percentage",
      value: nextRmPercentage,
      setId,
    });

    if (nextRmPercentage === null) {
      return {
        rmPercentage: null,
        weightUpdated: false,
        weight: null,
      };
    }

    const estimatedWeight = await getEstimatedWeightForSet(db, setId);

    if (estimatedWeight === null) {
      return {
        rmPercentage: nextRmPercentage,
        weightUpdated: false,
        weight: null,
      };
    }

    // Written as it stands: per side, the number for one side.
    const calculatedWeight = clampSetValue(
      "weight",
      weightAtRmPercentage(nextRmPercentage, estimatedWeight)
    );

    await weightliftingRepository.updateSetField(db, {
      field: "weight",
      value: calculatedWeight,
      setId,
    });

    return {
      rmPercentage: nextRmPercentage,
      weightUpdated: true,
      weight: calculatedWeight,
      personalRecordSetIds: await refreshPersonalRecordsForSet(db, setId),
    };
  });

  syncSetsInBackground(db);
  return result;
}

// A set's weight and the 1RM % that follows from it - the records are the
// caller's, once for everything it wrote. The % is of the weight as written
// (rmPercentageOf): 22,5 kg per side is 22,5 against the estimate.
async function writeSetWeight(db, setId, weight) {
  const nextWeight = clampSetValue("weight", weight);

  await weightliftingRepository.updateSetField(db, {
    field: "weight",
    value: nextWeight,
    setId,
  });

  const estimatedWeight =
    nextWeight === null ? null : await getEstimatedWeightForSet(db, setId);
  const nextRmPercentage =
    nextWeight === null || estimatedWeight === null
      ? null
      : rmPercentageOf(nextWeight, estimatedWeight);

  await weightliftingRepository.updateSetField(db, {
    field: "rm_percentage",
    value: nextRmPercentage,
    setId,
  });

  return { weight: nextWeight, rmPercentage: nextRmPercentage };
}

export async function updateSetWeight(db, { setId, weight }) {
  const result = await withTransaction(db, async () => ({
    ...(await writeSetWeight(db, setId, weight)),
    personalRecordSetIds: await refreshPersonalRecordsForSet(db, setId),
  }));

  syncSetsInBackground(db);
  return result;
}

/**
 * Several sets' weights in one transaction - the header steppers move every
 * unfinished set at once (1e). Each gets its 1RM % as updateSetWeight gives
 * it, and the records are worked out once per exercise afterwards rather
 * than once per set. -> { sets: [{ setId, weight, rmPercentage }],
 * personalRecordSetIds }
 */
export async function updateSetWeights(db, changes = []) {
  const list = (Array.isArray(changes) ? changes : []).filter(
    (change) => change && Number.isFinite(Number(change.setId))
  );

  if (list.length === 0) {
    return { sets: [], personalRecordSetIds: [] };
  }

  const result = await withTransaction(db, async () => {
    const sets = [];
    const exerciseNames = new Map();

    for (const change of list) {
      const setId = Number(change.setId);

      sets.push({ setId, ...(await writeSetWeight(db, setId, change.weight)) });

      const exercise = await weightliftingRepository.getExerciseNameBySetId(db, setId);
      const name =
        typeof exercise?.exercise_name === "string" ? exercise.exercise_name.trim() : "";

      if (name) {
        exerciseNames.set(name.toLocaleLowerCase(), name);
      }
    }

    const personalRecordSetIds = new Set();

    for (const name of exerciseNames.values()) {
      for (const recordSetId of await refreshPersonalRecordsForExerciseName(db, name)) {
        personalRecordSetIds.add(recordSetId);
      }
    }

    return { sets, personalRecordSetIds: [...personalRecordSetIds] };
  });

  syncSetsInBackground(db);
  return result;
}

export async function getExerciseSets(db, exerciseId) {
  return weightliftingRepository.getExerciseSets(db, exerciseId);
}

export async function getExerciseSetCount(db, exerciseId) {
  return weightliftingRepository.getExerciseSetCount(db, exerciseId);
}

export async function initializeExerciseSets(db, { exerciseId, count }) {
  let workoutId = null;

  await withTransaction(db, async () => {
    const exercise = await weightliftingRepository.getWorkoutIdByExercise(
      db,
      exerciseId
    );
    workoutId = exercise?.workout_id ?? null;

    for (let index = 1; index <= count; index += 1) {
      await weightliftingRepository.createSet(db, {
        setNumber: index,
        exerciseId,
      });
    }

    await weightliftingRepository.updateExerciseSetCount(db, exerciseId);
  });

  reclassifyWorkoutLabelInBackground(db, workoutId);

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);
}

export async function saveExerciseSets(db, { exerciseId, sets }) {
  let workoutId = null;

  await withTransaction(db, async () => {
    const exercise = await weightliftingRepository.getWorkoutIdByExercise(
      db,
      exerciseId
    );
    const exerciseRecord =
      await weightliftingRepository.getExerciseNameByExerciseId(db, exerciseId);

    for (const set of sets) {
      await weightliftingRepository.updateSetByExerciseAndNumber(db, {
        exerciseId,
        setNumber: set.set_number,
        pause: set.pause,
        rpe: set.rpe,
        weight: set.weight,
        rmPercentage: set.rm_percentage,
        reps: set.reps,
        done: set.done ? 1 : 0,
        failed: set.failed ? 1 : 0,
        amrap: set.amrap ? 1 : 0,
        setType: set.set_type ?? null,
        amrapTarget: set.amrap_target ?? null,
        note: set.note,
      });
    }

    await refreshPersonalRecordsForExerciseName(
      db,
      exerciseRecord?.exercise_name
    );
    await weightliftingRepository.updateExerciseDoneFromSets(db, exerciseId);

    if (exercise?.workout_id) {
      workoutId = exercise.workout_id;
      await workoutService.refreshWorkoutHierarchyCompletion(
        db,
        exercise.workout_id
      );
    }
  });

  reclassifyWorkoutLabelInBackground(db, workoutId);

  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);
}

export async function updateExerciseDone(db, { exerciseId, done }) {
  await withTransaction(db, async () => {
    const exercise = await weightliftingRepository.getWorkoutIdByExercise(
      db,
      exerciseId
    );

    await weightliftingRepository.updateExerciseDone(db, { exerciseId, done });

    if (exercise?.workout_id) {
      await workoutService.refreshWorkoutHierarchyCompletion(
        db,
        exercise.workout_id
      );
    }
  });

  syncExerciseInstancesInBackground(db);
}
