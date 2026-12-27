// The program domain: programs, blocks, weeks, days, sickness, workout copying
// and the calendar.
//
// The cloud sync engine used to live in the top of this file - roughly 5,300 of
// its 7,400 lines, seven near-identical entity pipelines deep. It is
// src/Services/cloudSync/ now, and re-exported below so no caller changed.
import {
  dateToIsoDate,
  formatDate,
  normalizeIsoDateString,
  normalizeLocalDateString,
  parseCustomDate,
} from "@utils/dateUtils";
import { normalizeWorkoutLabel } from "@utils/askSuggestion";
import { TREADMILL_WORKOUT_TYPE } from "@utils/treadmillPlan";
import { getProgramEndDate } from "@utils/programUtils";
import { buildProgramCard, pickCardProgram } from "@utils/programCard";
import { t } from "@localization";
import {
  programRepository,
  runningRepository,
  weightliftingRepository,
  workoutRepository,
} from "@repository";
import * as workoutService from "@services/workoutService";
import { withTransaction } from "@services/shared";
import {
  createNextSyncVersion,
  normalizeSyncId,
} from "@utils/syncUtils";
import { calculateBrzyckiOneRepMax } from "@utils/oneRepMaxUtils";
import { formatDisplayNumber } from "@utils/numberUtils";
import { STARTED_FROM } from "@utils/startedFrom";
import { carriedRestOf } from "@utils/restCountUp";
import { isPerSide, resolveWeightMode, toggleWeight } from "@utils/weightMode";
import { filterReleasedWorkoutTypes } from "@utils/workoutTypeAvailability";
import {
  WEEK_DAYS,
  formatElapsedWorkoutDetail,
  getWeekdayLabel,
  getWeeksBeforeMesocycle,
  isWorkoutLive,
  normalizeExerciseOrder,
  normalizeOptionalInteger,
  normalizeProgramStatus,
  queueCloudDeletesForWorkoutChildren,
  resolveSideBySideCloudId,
  resolveWorkoutTypeInstanceCloudLocalId,
} from "./cloudSync/cloudSyncShared";
import { queueCloudDeletesUnder } from "./cloudSync/ownDeletes";
import { syncDaysInBackground } from "./cloudSync/daySync";
import { syncExerciseInstancesInBackground } from "./cloudSync/exerciseInstanceSync";
import { syncMesocyclesInBackground } from "./cloudSync/mesocycleSync";
import {
  syncMicrocyclesInBackground,
  syncMicrocyclesWithCloud,
} from "./cloudSync/microcycleSync";
import {
  syncProgramsInBackground,
  syncProgramsWithCloud,
} from "./cloudSync/programSync";
import { syncSetsInBackground } from "./cloudSync/setSync";
import { syncWorkoutTypeInstancesInBackground } from "./cloudSync/workoutTypeInstanceSync";
import { LOCATION_WORKOUT_TYPES } from "./cloudSync/workoutTypes";
// Re-exported so every existing import of programService still works.
export {
  getSelectableWorkoutTypes,
  getWeeksBeforeMesocycle,
  pushDirtyStrengthHierarchyWithCloud,
  refreshSelectableWorkoutTypes,
  syncDaysWithCloud,
  syncExerciseInstancesWithCloud,
  syncMesocyclesWithCloud,
  syncMicrocyclesWithCloud,
  syncProgramsWithCloud,
  syncSetsWithCloud,
  syncWorkoutTypeInstancesWithCloud,
  syncWorkoutTypesWithCloud,
} from "./cloudSync";

/**
 * How many workout types can be started today, for the Workout types tile on
 * Profile: the catalog's active ones, less those not released yet - the same
 * rule the start sheet offers types by.
 */
export async function countActiveWorkoutTypes(db) {
  const workoutTypes = await programRepository.getSelectableWorkoutTypes(db);

  return filterReleasedWorkoutTypes(
    workoutTypes,
    (workoutType) => workoutType.name
  ).length;
}

function formatProgramBestDisplay({ weight, reps, estimatedOneRepMax, weightMode = null }) {
  // "pr. side" after the unit when the exercise is written per side (4d).
  const unit = isPerSide(weightMode) ? `kg ${t("workout.weightMode.suffix")}` : "kg";
  const setText = `${reps} x ${formatDisplayNumber(weight)} ${unit}`;

  if (reps === 1) {
    return {
      setDisplayValue: setText,
      rmDisplayValue: `${formatDisplayNumber(weight)} ${unit}`,
      isEstimated: false,
      estimatedLabel: null,
    };
  }

  return {
    setDisplayValue: setText,
    rmDisplayValue: `${formatDisplayNumber(Math.round(estimatedOneRepMax))} ${unit}`,
    isEstimated: true,
    estimatedLabel: "estimated",
  };
}

async function cloneWorkoutContents(
  db,
  { sourceWorkoutId, targetWorkoutId, resetPersonalRecords = false }
) {
  const exercises = await weightliftingRepository.getExercisesByWorkoutId(
    db,
    sourceWorkoutId
  );
  // A copy is written the way each exercise is written now (4d): somebody
  // who has since switched it to per side gets the copied weights per side,
  // converted like a switch converts them. Same mode, no change. Looked up
  // for the whole workout at once: copying a week of four days with six
  // exercises each asked the catalog 24 times, one after the other.
  const catalogWeightModes = new Map(
    (
      await weightliftingRepository.getExerciseCatalogWeightModes(
        db,
        exercises.map((exercise) => exercise.exercise_name)
      )
    ).map((row) => [row.exercise_name, row.weight_mode])
  );

  for (const exercise of exercises) {
    const sourceMode = resolveWeightMode(exercise.weight_mode, null);
    const targetMode = resolveWeightMode(
      catalogWeightModes.get(exercise.exercise_name) ?? null,
      sourceMode
    );
    const exerciseResult = await weightliftingRepository.createExercise(db, {
      workoutId: targetWorkoutId,
      exerciseName: exercise.exercise_name,
      sets: exercise.sets,
      visibleColumns: exercise.visible_columns,
      note: exercise.note,
      done: 0,
      exerciseOrder: normalizeExerciseOrder(exercise.exercise_order),
      weightMode: targetMode,
    });

    const sets = await weightliftingRepository.getSetsByExercise(
      db,
      exercise.exercise_id
    );

    for (const set of sets) {
      await weightliftingRepository.createSet(db, {
        setNumber: set.set_number,
        exerciseId: exerciseResult.lastInsertRowId,
        personalRecord: resetPersonalRecords ? 0 : set.personal_record,
        // A rest the app counted is a record of that workout, not a plan for
        // this one: the copy starts without it (@utils/restCountUp).
        pause: carriedRestOf(set),
        rpe: set.rpe,
        weight: toggleWeight(set.weight, sourceMode, targetMode),
        rmPercentage: set.rm_percentage,
        reps: set.reps,
        done: 0,
        failed: 0,
        amrap: set.amrap,
        // A copied warm-up stays a warm-up, the way amrap always travelled.
        setType: set.set_type ?? null,
        amrapTarget: set.amrap_target ?? null,
        note: set.note,
      });
    }
  }

  const runSets = await runningRepository.getOrderedRunSetsForWorkout(
    db,
    sourceWorkoutId
  );

  for (const runSet of runSets) {
    await runningRepository.createRunSet(db, {
      workoutId: targetWorkoutId,
      type: runSet.type,
      setNumber: runSet.set_number,
      isPause: runSet.is_pause,
      distance: runSet.distance,
      pace: runSet.pace,
      time: runSet.time,
      heartrate: runSet.heartrate,
      statPriority: runSet.stat_priority,
      done: 0,
    });
  }

  // A treadmill plan goes to the cloud like the one it was copied from
  // (cloudSync/treadmillPlanSync.js). Any other workout is not marked.
  if (runSets.length > 0) {
    await runningRepository.markTreadmillPlanForSync(db, targetWorkoutId);
  }
}

function formatSetCountLabel(count) {
  return t("common.sets", { count });
}

// Focus values as stored in Mesocycle.focus and Microcycle.focus, including
// the two defaults the schema writes. They stay English in the database and
// the cloud; what is shown is the translation. A focus typed by hand has no
// key and is shown as typed.
const FOCUS_LABEL_KEYS = {
  "No focus set": "programs.focus.noFocusSet",
  "No focus": "programs.focus.noFocus",
  Strength: "programs.focus.strength",
  Bodybuilding: "programs.focus.bodybuilding",
  Technique: "programs.focus.technique",
  "Speed / Power": "programs.focus.speedPower",
  "Easy / Recovery": "programs.focus.easyRecovery",
  "Max Test": "programs.focus.maxTest",
  "Progressive Overload": "programs.focus.progressiveOverload",
  Volume: "programs.focus.volume",
  Intensity: "programs.focus.intensity",
  Deload: "programs.focus.deload",
};

/** The focus values a block can be given from the picker (stored values). */
export const BLOCK_FOCUS_OPTIONS = [
  "Strength",
  "Bodybuilding",
  "Technique",
  "Speed / Power",
  "Easy / Recovery",
  "Max Test",
];

/** The focus values a week can be given from the picker (stored values). */
export const WEEK_FOCUS_OPTIONS = [
  "Progressive Overload",
  "Volume",
  "Intensity",
  "Technique",
  "Speed / Power",
  "Easy / Recovery",
  "Deload",
  "Max Test",
];

/** True for an empty focus or one of the stored "no focus" defaults. */
export function isDefaultFocus(focus) {
  const value = String(focus ?? "").trim();

  return value === "" || value === "No focus set" || value === "No focus";
}

/** A stored focus as it should read on screen, in the current language. */
export function getFocusLabel(focus, translate = t) {
  const value = String(focus ?? "").trim();
  const key = FOCUS_LABEL_KEYS[value];

  return key ? translate(key) : value;
}

// Day.Weekday is stored as the English name ("Monday") and compared on, so it
// stays that way; this is only what is shown.
const WEEKDAY_NAME_KEYS = {
  Monday: "programs.weekdays.monday",
  Tuesday: "programs.weekdays.tuesday",
  Wednesday: "programs.weekdays.wednesday",
  Thursday: "programs.weekdays.thursday",
  Friday: "programs.weekdays.friday",
  Saturday: "programs.weekdays.saturday",
  Sunday: "programs.weekdays.sunday",
};

/** A stored weekday name ("Monday") in the current language. */
export function getWeekdayName(weekday, translate = t) {
  const key = WEEKDAY_NAME_KEYS[weekday];

  return key ? translate(key) : weekday ?? "";
}

/** Picker items for a list of stored focus values: shown translated, saved as is. */
export function getFocusPickerItems(values, translate = t) {
  return values.map((value) => ({
    value,
    label: getFocusLabel(value, translate),
  }));
}

function formatExerciseRepSummary(exercise, exerciseSets) {
  const numericSetCount = Number(exercise.sets);
  const setCount =
    Number.isFinite(numericSetCount) && numericSetCount > 0
      ? numericSetCount
      : exerciseSets.length;
  const validReps = exerciseSets
    .map((set) => Number(set.reps))
    .filter((reps) => Number.isFinite(reps) && reps > 0);

  if (validReps.length === 0) {
    return setCount > 0 ? formatSetCountLabel(setCount) : null;
  }

  const firstReps = validReps[0];
  const allSame = validReps.every((reps) => reps === firstReps);

  if (allSame && setCount > 0) {
    return `${setCount} x ${firstReps}`;
  }

  const preview = validReps.slice(0, 4).join("/");
  return validReps.length > 4 ? `${preview}/...` : preview;
}

function buildRunPreviewItems(runSets) {
  const activeCounts = {
    WARMUP: 0,
    WORKING_SET: 0,
    COOLDOWN: 0,
  };
  const activeDoneCounts = {
    WARMUP: 0,
    WORKING_SET: 0,
    COOLDOWN: 0,
  };

  for (const runSet of runSets) {
    if (Number(runSet.is_pause) === 1) {
      continue;
    }

    if (activeCounts[runSet.type] !== undefined) {
      activeCounts[runSet.type] += 1;
      if (Number(runSet.done) === 1) {
        activeDoneCounts[runSet.type] += 1;
      }
    }
  }

  const previewItems = [];

  if (activeCounts.WARMUP > 0) {
    previewItems.push({
      label: t("programs.preview.warmup"),
      detail: formatSetCountLabel(activeCounts.WARMUP),
      done: activeDoneCounts.WARMUP === activeCounts.WARMUP,
    });
  }

  if (activeCounts.WORKING_SET > 0) {
    previewItems.push({
      label: t("programs.preview.workingSets"),
      detail: formatSetCountLabel(activeCounts.WORKING_SET),
      done: activeDoneCounts.WORKING_SET === activeCounts.WORKING_SET,
    });
  }

  if (activeCounts.COOLDOWN > 0) {
    previewItems.push({
      label: t("programs.preview.cooldown"),
      detail: formatSetCountLabel(activeCounts.COOLDOWN),
      done: activeDoneCounts.COOLDOWN === activeCounts.COOLDOWN,
    });
  }

  if (previewItems.length > 0) {
    return previewItems;
  }

  if (runSets.length > 0) {
    return [
      {
        label: t("programs.preview.runningSession"),
        detail: formatSetCountLabel(runSets.length),
        done: runSets.every((runSet) => Number(runSet.done) === 1),
      },
    ];
  }

  return [];
}

async function buildWorkoutPreview(db, workout) {
  const exercises = await weightliftingRepository.getExercisesByWorkout(
    db,
    workout.workout_id
  );

  if (exercises.length > 0) {
    const sets = await weightliftingRepository.getSetsByWorkout(db, workout.workout_id);
    const setsByExerciseId = {};

    for (const set of sets) {
      if (!setsByExerciseId[set.exercise_instance_id]) {
        setsByExerciseId[set.exercise_instance_id] = [];
      }

      setsByExerciseId[set.exercise_instance_id].push(set);
    }

    return {
      ...workout,
      previewItems: exercises.map((exercise) => ({
        label: exercise.exercise_name,
        detail: formatExerciseRepSummary(
          exercise,
          setsByExerciseId[exercise.exercise_id] ?? []
        ),
        done: Number(exercise.done) === 1,
      })),
    };
  }

  const runSets = await runningRepository.getOrderedRunSetsForWorkout(
    db,
    workout.workout_id
  );

  return {
    ...workout,
    previewItems: buildRunPreviewItems(runSets),
  };
}

export async function createProgram(db, { programName, startDate, status }) {
  await programRepository.createProgram(db, { programName, startDate, status });
  syncProgramsInBackground(db);
}

export async function getProgramsOverview(db) {
  return programRepository.getProgramsOverview(db);
}

export async function getProgramOptions(db) {
  return programRepository.getProgramOptions(db);
}

export async function getActiveProgram(db) {
  return programRepository.getActiveProgram(db);
}

export async function getProgramStatus(db, programId) {
  return programRepository.getProgramStatus(db, programId);
}

export async function getProgramName(db, programId) {
  return programRepository.getProgramName(db, programId);
}

export async function getProgramBestExerciseOptions(db, programId) {
  const exercises = await weightliftingRepository.getProgramExerciseNames(
    db,
    programId
  );
  const selections = await programRepository.getProgramBestExerciseSelections(
    db,
    programId
  );
  const selectionMap = new Map(
    selections.map((selection) => [
      selection.exercise_name,
      Number(selection.is_selected) === 1,
    ])
  );

  for (const exercise of exercises) {
    if (!selectionMap.has(exercise.exercise_name)) {
      await programRepository.insertProgramBestExerciseSelection(db, {
        programId,
        exerciseName: exercise.exercise_name,
        isSelected: true,
      });
    }
  }

  return exercises.map((exercise) => ({
    exercise_name: exercise.exercise_name,
    is_selected: selectionMap.get(exercise.exercise_name) ?? true,
  }));
}

export async function setProgramBestExerciseSelection(
  db,
  { programId, exerciseName, isSelected }
) {
  await programRepository.upsertProgramBestExerciseSelection(db, {
    programId,
    exerciseName,
    isSelected,
  });
}

export async function updateProgramStatus(db, { programId, status }) {
  await programRepository.updateProgramStatus(db, { programId, status });
  syncProgramsInBackground(db);
}

// SPM-3 and SPM-4: the home screen says "the active program", in the singular,
// and links to whichever one comes first. Two at once is a state that should
// not exist, and a program whose last day was ten weeks ago should not be one
// of them.
//
// So: expired programs finish themselves, and starting a second one while one
// is genuinely still running is refused with the name of the one in the way.
export async function completeExpiredPrograms(db) {
  const programs = await programRepository.getProgramsOverview(db);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const completedNames = [];

  for (const program of programs) {
    if (normalizeProgramStatus(program.status) !== "ACTIVE") {
      continue;
    }

    // Program stores only a start date; the end is the last day it plans.
    const endDateString = getProgramEndDate(
      program.start_date,
      program.day_count
    );

    if (!endDateString) {
      continue;
    }

    const endDate = parseCustomDate(endDateString);

    if (Number.isNaN(endDate.getTime()) || endDate >= today) {
      continue;
    }

    await programRepository.updateProgramStatus(db, {
      programId: program.program_id,
      status: "COMPLETE",
    });
    completedNames.push(program.program_name ?? "Program");
  }

  if (completedNames.length) {
    syncProgramsInBackground(db);
  }

  return completedNames;
}

export async function getBlockingActiveProgram(db, { excludeProgramId } = {}) {
  await completeExpiredPrograms(db);

  const programs = await programRepository.getProgramsOverview(db);

  return (
    programs.find(
      (program) =>
        normalizeProgramStatus(program.status) === "ACTIVE" &&
        program.program_id !== excludeProgramId
    ) ?? null
  );
}

export async function startProgram(db, { programId, startDate }) {
  const normalizedStartDate = normalizeLocalDateString(startDate);

  if (!normalizedStartDate) {
    throw new Error(t("programs.errors.startDateRequired"));
  }

  const blockingProgram = await getBlockingActiveProgram(db, {
    excludeProgramId: programId,
  });

  if (blockingProgram) {
    throw new Error(
      t("programs.errors.anotherProgramRunning", {
        name:
          blockingProgram.program_name ?? t("programs.errors.anotherProgram"),
      })
    );
  }

  await withTransaction(db, async () => {
    const programMetadata = await programRepository.getProgramMetadata(
      db,
      programId
    );
    const previousStartDate = normalizeLocalDateString(
      programMetadata?.start_date
    );

    if (normalizeProgramStatus(programMetadata?.status) !== "NOT_STARTED") {
      throw new Error(t("programs.errors.onlyDraftsCanStart"));
    }

    if (!previousStartDate) {
      throw new Error(t("programs.errors.invalidDraftStartDate"));
    }

    const previousStart = parseCustomDate(previousStartDate);
    const nextStart = parseCustomDate(normalizedStartDate);
    if (nextStart.getDay() !== 1) {
      throw new Error(t("programs.errors.mustStartOnMonday"));
    }

    const dayOffset = Math.round(
      (Date.UTC(
        nextStart.getFullYear(),
        nextStart.getMonth(),
        nextStart.getDate()
      ) -
        Date.UTC(
          previousStart.getFullYear(),
          previousStart.getMonth(),
          previousStart.getDate()
        )) /
        (24 * 60 * 60 * 1000)
    );

    await programRepository.updateProgramStartAndStatus(db, {
      programId,
      startDate: normalizedStartDate,
      status: "ACTIVE",
    });

    if (dayOffset === 0) {
      return;
    }

    const days = await programRepository.getProgramDaysForScheduleShift(
      db,
      programId
    );

    for (const day of days) {
      const shiftedDate = parseCustomDate(day.date);
      shiftedDate.setDate(shiftedDate.getDate() + dayOffset);

      await programRepository.updateProgramDayDate(db, {
        dayId: day.day_id,
        date: formatDate(shiftedDate),
      });
    }

    await programRepository.alignProgramWorkoutDates(db, programId);
  });

  syncProgramsInBackground(db);
  syncDaysInBackground(db);
  syncWorkoutTypeInstancesInBackground(db);
}

export async function updateProgramName(db, { programId, programName }) {
  await programRepository.updateProgramName(db, { programId, programName });
  syncProgramsInBackground(db);
}

export async function getProgramDayCount(db, programId) {
  return programRepository.getProgramDayCount(db, programId);
}

/**
 * @param status The program's status, if the caller already knows it. The
 *   overview query returns it, and the only caller that loops over programs
 *   has already filtered on it - so re-reading it here was a query per
 *   program to confirm what was just checked.
 */
export async function getTodayProgramSnapshot(db, { programId, date, status }) {
  const knownStatus =
    status === undefined
      ? (await programRepository.getProgramStatus(db, programId))?.status
      : status;

  if (normalizeProgramStatus(knownStatus) === "NOT_STARTED") {
    return null;
  }

  const day = await programRepository.getDayByProgramAndDate(db, {
    programId,
    date,
  });

  if (!day) {
    return null;
  }

  const workouts = await programRepository.getWorkoutsByDayId(db, day.day_id);
  const sets = await programRepository.getSetDoneStatesByDayId(db, day.day_id);
  const workoutsWithPreview = await Promise.all(
    workouts.map((workout) => buildWorkoutPreview(db, workout))
  );

  return {
    day,
    workouts: workoutsWithPreview,
    counts: {
      total: sets.length,
      done: sets.filter((set) => set.done === 1).length,
    },
  };
}

/**
 * @param snapshots Today's snapshots, if the caller already has them. Home
 *   builds them for its own hero card in the same pass, and building them is
 *   the expensive part of this function.
 */
// A strength set takes about this long, rest included, for "~{min} min".
// The same estimate as the feed's hero card.
const CARD_MINUTES_PER_SET = 2.5;
const CARD_MINUTES_STEP = 5;

/**
 * The Train tab's program card: the active program with a workout today, or
 * else the one trained in most recently - its block and week, the week's
 * progress and seven days, and today's next workout to start. Null without an
 * active program. `activeCount` is how many there are.
 */
export async function getActiveProgramCard(db, { date }) {
  const active = (await programRepository.getProgramsOverview(db)).filter(
    (program) => normalizeProgramStatus(program.status) === "ACTIVE"
  );

  if (active.length === 0) {
    return null;
  }

  const todayIso = normalizeIsoDateString(date);
  const candidates = await Promise.all(
    active.map(async (program) => {
      const [rows, snapshot] = await Promise.all([
        programRepository.getProgramCardRows(db, { programId: program.program_id }),
        getTodayProgramSnapshot(db, {
          programId: program.program_id,
          date,
          status: program.status,
        }),
      ]);
      const card = buildProgramCard(rows, { todayIso });

      return {
        program,
        card,
        snapshot,
        hasWorkoutToday: (snapshot?.workouts?.length ?? 0) > 0,
        lastDoneIso: card?.lastDoneIso ?? null,
      };
    })
  );
  const chosen = pickCardProgram(candidates.filter((candidate) => candidate.card));

  if (!chosen) {
    return null;
  }

  // The next workout of today still to do. None left - or none at all - and
  // the card leaves its Today row out.
  const next = (chosen.snapshot?.workouts ?? []).find((workout) => Number(workout.done) !== 1) ?? null;
  let today = null;

  if (next) {
    const planned = await weightliftingRepository.getTotalPlannedSetsByWorkout(db, next.workout_id);
    const totalSets = Number(planned?.count) || 0;

    today = {
      workoutId: next.workout_id,
      label: next.label ?? next.workout_type ?? null,
      workoutType: next.workout_type ?? null,
      weekday: chosen.snapshot?.day?.Weekday ?? null,
      date,
      programId: chosen.program.program_id,
      exerciseCount: next.previewItems?.length ?? 0,
      estimatedMinutes:
        Math.round((totalSets * CARD_MINUTES_PER_SET) / CARD_MINUTES_STEP) * CARD_MINUTES_STEP,
    };
  }

  return {
    programId: chosen.program.program_id,
    programName: chosen.program.program_name ?? null,
    programStartDate: chosen.program.start_date ?? null,
    activeCount: active.length,
    ...chosen.card,
    today,
  };
}

export async function getTodayActivitySummary(db, { date, snapshots }) {
  const todaySnapshots =
    snapshots ?? (await getTodayWorkoutSnapshots(db, { date }));
  const todaysWorkouts = todaySnapshots.flatMap((snapshot) => snapshot.workouts);

  if (!todaysWorkouts.length) {
    return {
      activityState: "rest",
      detail: t("friends.status.restDay"),
      workoutType: null,
      workoutLabel: null,
      workoutId: null,
      gymId: null,
    };
  }

  const liveWorkout = todaysWorkouts.find((workout) => isWorkoutLive(workout));

  if (liveWorkout) {
    return {
      activityState: "live",
      detail: formatElapsedWorkoutDetail(liveWorkout),
      workoutType: liveWorkout.workout_type ?? null,
      workoutLabel: liveWorkout.label ?? liveWorkout.workout_type ?? null,
      workoutId: liveWorkout.workout_id ?? null,
      gymId: liveWorkout.gym_id ?? null,
    };
  }

  const plannedWorkouts = todaysWorkouts.filter(
    (workout) => Number(workout.done) !== 1
  );

  if (plannedWorkouts.length > 0) {
    const nextPlannedWorkout = plannedWorkouts[0];

    return {
      activityState: "planned",
      detail:
        plannedWorkouts.length > 1
          ? t("friends.status.plannedCount", { count: plannedWorkouts.length })
          : t("friends.status.planned"),
      workoutType: nextPlannedWorkout.workout_type ?? null,
      workoutLabel:
        nextPlannedWorkout.label ?? nextPlannedWorkout.workout_type ?? null,
      workoutId: nextPlannedWorkout.workout_id ?? null,
      gymId: nextPlannedWorkout.gym_id ?? null,
    };
  }

  const completedWorkout = todaysWorkouts[todaysWorkouts.length - 1];

  return {
    activityState: "done",
    detail:
      todaysWorkouts.length > 1
        ? t("friends.status.doneCount", { count: todaysWorkouts.length })
        : t("friends.status.doneToday"),
    workoutType: completedWorkout?.workout_type ?? null,
    workoutLabel: completedWorkout?.label ?? completedWorkout?.workout_type ?? null,
    workoutId: completedWorkout?.workout_id ?? null,
    gymId: completedWorkout?.gym_id ?? null,
  };
}

export async function getTodayProgramSnapshots(db, { date }) {
  const programs = (await programRepository.getProgramsOverview(db)).filter(
    (program) => normalizeProgramStatus(program.status) !== "NOT_STARTED"
  );
  const snapshots = await Promise.all(
    programs.map(async (program) => {
      const snapshot = await getTodayProgramSnapshot(db, {
        programId: program.program_id,
        date,
        status: program.status,
      });

      if (!snapshot || snapshot.workouts.length === 0) {
        return null;
      }

      return {
        ...snapshot,
        program,
      };
    })
  );

  return snapshots.filter(Boolean);
}

export async function getTodayWorkoutSnapshots(db, { date }) {
  const programSnapshots = await getTodayProgramSnapshots(db, { date });
  const normalizedLocalDate = normalizeLocalDateString(date);
  const normalizedIsoDate = normalizeIsoDateString(date);

  if (!normalizedLocalDate || !normalizedIsoDate) {
    return programSnapshots;
  }

  const calendarWorkouts = await programRepository.getWorkoutsBetweenDates(db, {
    startIsoDate: normalizedIsoDate,
    endIsoDate: normalizedIsoDate,
  });
  const standaloneWorkouts = calendarWorkouts.filter(
    (workout) => workout.program_id == null
  );

  if (standaloneWorkouts.length === 0) {
    return programSnapshots;
  }

  const workoutsWithPreview = await Promise.all(
    standaloneWorkouts.map((workout) => buildWorkoutPreview(db, workout))
  );
  const standaloneDay = {
    day_id: standaloneWorkouts[0]?.day_id ?? null,
    date: normalizedLocalDate,
    Weekday: standaloneWorkouts[0]?.weekday ?? null,
    program_id: null,
  };

  return [
    ...programSnapshots,
    {
      day: standaloneDay,
      workouts: workoutsWithPreview,
      program: null,
    },
  ];
}

export async function getRecentWorkouts(
  db,
  { date = formatDate(new Date()), limit = 2, offset = 0 } = {}
) {
  const localDate = normalizeLocalDateString(date) ?? formatDate(new Date());
  const maxIsoDate =
    normalizeIsoDateString(localDate) ??
    normalizeIsoDateString(formatDate(new Date()));
  const workouts = await programRepository.getRecentWorkouts(db, {
    maxIsoDate,
    limit,
    offset,
  });

  return Promise.all(workouts.map((workout) => buildWorkoutPreview(db, workout)));
}

export async function getWorkoutLibrary(db, { limit = 500, offset = 0 } = {}) {
  const rows = await programRepository.getWorkoutLibrary(db, { limit, offset });

  return rows.map((row) => ({
    ...row,
    exerciseCount: Number(row.exercise_count) || 0,
    setCount: Number(row.set_count) || 0,
    completedSetCount: Number(row.completed_set_count) || 0,
    hasPersonalRecord: Number(row.has_personal_record) === 1,
    isCompleted: Number(row.done) === 1,
    isFavorite: Number(row.is_favorite) === 1,
  }));
}

export async function setWorkoutFavorite(db, { workoutId, isFavorite }) {
  await programRepository.setWorkoutFavorite(db, { workoutId, isFavorite });
}

export async function getDaysByMicrocycle(db, microcycleId) {
  return programRepository.getDaysByMicrocycle(db, microcycleId);
}

/**
 * The newest workout of each name in the library's window, without the rest
 * of it - what Home resolves a chosen split by name from
 * (programRepository.getNewestWorkoutOfEachName).
 */
export async function getNewestWorkoutOfEachName(db, { limit = 500 } = {}) {
  return programRepository.getNewestWorkoutOfEachName(db, { limit });
}

/** The split's pinned workouts and their copies, by sync_id (programRepository.getWorkoutsBySyncIds). */
export async function getWorkoutsBySyncIds(db, syncIds) {
  return programRepository.getWorkoutsBySyncIds(db, syncIds);
}

export async function getWorkoutLibraryCounts(db) {
  return programRepository.getWorkoutLibraryCounts(db);
}

export async function getWorkoutExercisePreview(db, workoutId) {
  const preview = await buildWorkoutPreview(db, { workout_id: workoutId });

  return preview.previewItems ?? [];
}

function normalizeUsualExerciseName(exerciseName) {
  return String(exerciseName ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase();
}

function buildWorkoutTypeLabel(workoutType) {
  if (workoutType === "StrengthTraining" || workoutType === "Resistance") {
    return t("workoutStart.types.resistance");
  }

  if (workoutType === "Run") {
    return t("workoutStart.types.run");
  }

  if (workoutType === "Walk") {
    return t("workoutStart.types.walk");
  }

  if (workoutType === "Treadmill") {
    return t("workoutTypes.treadmill");
  }

  return workoutType ?? t("workoutStart.types.workout");
}

function compareUsualWorkoutGroups(left, right, todayWeekday) {
  const leftMatchesToday = left.weekdays.has(todayWeekday) ? 1 : 0;
  const rightMatchesToday = right.weekdays.has(todayWeekday) ? 1 : 0;

  if (leftMatchesToday !== rightMatchesToday) {
    return rightMatchesToday - leftMatchesToday;
  }

  if (left.occurrenceCount !== right.occurrenceCount) {
    return right.occurrenceCount - left.occurrenceCount;
  }

  return right.latestWorkout.date_iso.localeCompare(left.latestWorkout.date_iso);
}

export async function getUsualWorkouts(
  db,
  {
    date = formatDate(new Date()),
    limit = 2,
    historyLimit = 120,
    minOccurrences = 2,
  } = {}
) {
  const localDate = normalizeLocalDateString(date) ?? formatDate(new Date());
  const maxIsoDate =
    normalizeIsoDateString(localDate) ??
    normalizeIsoDateString(formatDate(new Date()));
  const todayWeekday = getWeekdayLabel(parseCustomDate(localDate));
  const rows = await programRepository.getCompletedWorkoutExerciseHistory(db, {
    maxIsoDate,
    limit: historyLimit,
  });
  const workoutsById = new Map();

  for (const row of rows) {
    if (!workoutsById.has(row.workout_id)) {
      workoutsById.set(row.workout_id, {
        workout_id: row.workout_id,
        workout_type: row.workout_type,
        label: row.label,
        date: row.date,
        date_iso: row.date_iso,
        weekday: row.weekday,
        program_id: row.program_id,
        program_name: row.program_name,
        exerciseNames: new Map(),
      });
    }

    const workout = workoutsById.get(row.workout_id);
    const normalizedExerciseName = normalizeUsualExerciseName(row.exercise_name);

    if (normalizedExerciseName) {
      workout.exerciseNames.set(
        normalizedExerciseName,
        String(row.exercise_name).trim()
      );
    }
  }

  const groups = new Map();

  for (const workout of workoutsById.values()) {
    const exerciseSignature = [...workout.exerciseNames.keys()].sort();

    if (exerciseSignature.length === 0) {
      continue;
    }

    const signatureKey = `${workout.workout_type}::${exerciseSignature.join("|")}`;

    if (!groups.has(signatureKey)) {
      groups.set(signatureKey, {
        id: signatureKey,
        workoutType: workout.workout_type,
        title: workout.label ?? buildWorkoutTypeLabel(workout.workout_type),
        exerciseCount: exerciseSignature.length,
        occurrenceCount: 0,
        latestWorkout: workout,
        weekdays: new Set(),
      });
    }

    const group = groups.get(signatureKey);
    group.occurrenceCount += 1;
    group.weekdays.add(workout.weekday);

    if (workout.date_iso > group.latestWorkout.date_iso) {
      group.latestWorkout = workout;
      group.title = workout.label ?? buildWorkoutTypeLabel(workout.workout_type);
    }
  }

  return [...groups.values()]
    .filter((group) => group.occurrenceCount >= minOccurrences)
    .sort((left, right) => compareUsualWorkoutGroups(left, right, todayWeekday))
    .slice(0, limit)
    .map((group) => ({
      id: group.id,
      workout_id: group.latestWorkout.workout_id,
      title: group.title,
      label: group.title,
      workout_type: group.workoutType,
      exerciseCount: group.exerciseCount,
      occurrenceCount: group.occurrenceCount,
      date: group.latestWorkout.date,
      date_iso: group.latestWorkout.date_iso,
      latestDate: group.latestWorkout.date,
      latestDateIso: group.latestWorkout.date_iso,
      suggested: group.weekdays.has(todayWeekday),
      previewItems: [...group.latestWorkout.exerciseNames.values()].map(
        (exerciseName) => ({ label: exerciseName })
      ),
    }));
}

export async function getWorkoutCalendarWorkouts(
  db,
  { startIsoDate, endIsoDate }
) {
  const normalizedStartDate = normalizeIsoDateString(startIsoDate);
  const normalizedEndDate = normalizeIsoDateString(endIsoDate);

  if (!normalizedStartDate || !normalizedEndDate) {
    return [];
  }

  return programRepository.getWorkoutsBetweenDates(db, {
    startIsoDate: normalizedStartDate,
    endIsoDate: normalizedEndDate,
  });
}

export async function getNextUnfinishedCalendarWorkout(
  db,
  { startIsoDate, endIsoDate }
) {
  const normalizedStartDate = normalizeIsoDateString(startIsoDate);
  const normalizedEndDate = normalizeIsoDateString(endIsoDate);

  if (!normalizedStartDate || !normalizedEndDate) {
    return null;
  }

  return programRepository.getNextUnfinishedWorkoutBetweenDates(db, {
    startIsoDate: normalizedStartDate,
    endIsoDate: normalizedEndDate,
  });
}

/**
 * The next planned strength workout with this label - not done, not begun, on
 * today or later, the nearest first. Null when there is none. Ask FitVen's
 * "Add to next Push A" is applied to this one. The label is compared without
 * regard to case, spacing or accents.
 */
export async function getNextPlannedWorkoutByLabel(db, { label, today = new Date() }) {
  const wanted = normalizeWorkoutLabel(label);
  const fromIsoDate = dateToIsoDate(today);

  if (!wanted || !fromIsoDate) {
    return null;
  }

  const rows = await programRepository.getPlannedStrengthWorkoutsFrom(db, {
    fromIsoDate,
  });

  return rows.find((row) => normalizeWorkoutLabel(row.label) === wanted) ?? null;
}

export async function getWorkoutCalendarProgramDays(
  db,
  { startIsoDate, endIsoDate }
) {
  const normalizedStartDate = normalizeIsoDateString(startIsoDate);
  const normalizedEndDate = normalizeIsoDateString(endIsoDate);

  if (!normalizedStartDate || !normalizedEndDate) {
    return [];
  }

  return programRepository.getProgramDaysBetweenDates(db, {
    startIsoDate: normalizedStartDate,
    endIsoDate: normalizedEndDate,
  });
}

export async function getProgramExerciseBests(db, programId) {
  const sets = await programRepository.getCompletedStrengthSetsByProgram(
    db,
    programId
  );
  const bestsByExercise = {};

  for (const set of sets) {
    const weight = Number(set.weight);
    const reps = Number(set.reps);

    if (!Number.isFinite(weight) || !Number.isFinite(reps) || reps < 1) {
      continue;
    }

    const estimatedOneRepMax = calculateBrzyckiOneRepMax(weight, reps);

    if (estimatedOneRepMax === null) {
      continue;
    }

    const currentBest = bestsByExercise[set.exercise_name];

    if (
      !currentBest ||
      estimatedOneRepMax > currentBest.estimatedOneRepMax
    ) {
      bestsByExercise[set.exercise_name] = {
        exercise_name: set.exercise_name,
        weight,
        reps,
        performedDate: set.performed_date ?? null,
        estimatedOneRepMax,
        weightMode: set.weight_mode ?? null,
        ...formatProgramBestDisplay({
          weight,
          reps,
          estimatedOneRepMax,
          weightMode: set.weight_mode ?? null,
        }),
      };
    }
  }

  return Object.values(bestsByExercise).sort((left, right) =>
    left.exercise_name.localeCompare(right.exercise_name)
  );
}

export async function deleteProgram(db, programId) {
  await withTransaction(db, async () => {
    const syncMetadata = await programRepository.getProgramSyncMetadata(
      db,
      programId
    );

    const cloudProgramId = resolveSideBySideCloudId(
      syncMetadata,
      "cloud_program_id"
    );

    if (cloudProgramId !== null) {
      await programRepository.queueProgramDeleteSync(db, {
        cloudProgramId,
        syncId: normalizeSyncId(syncMetadata?.sync_id),
        syncVersion: createNextSyncVersion(syncMetadata?.sync_version),
        deletedAt: new Date().toISOString(),
      });
    }

    // While the rows can still be read.
    await queueCloudDeletesUnder(db, "program", programId);
    await programRepository.deleteSetsByProgram(db, programId);
    await programRepository.deleteExercisesByProgram(db, programId);
    await programRepository.deleteRunsByProgram(db, programId);
    await programRepository.deleteWorkoutsByProgram(db, programId);
    await programRepository.deleteDaysByProgram(db, programId);
    await programRepository.deleteMicrocyclesByProgram(db, programId);
    await programRepository.deleteEstimatedSetsByProgram(db, programId);
    await weightliftingRepository.deleteRmWeightProgressionsByProgram(
      db,
      programId
    );
    await programRepository.deleteProgramBestExercisesByProgram(db, programId);
    await programRepository.deleteMesocyclesByProgram(db, programId);
    await programRepository.deleteProgramById(db, programId);
  });

  try {
    await syncProgramsWithCloud(db);
  } catch (error) {
    console.error(
      "Program cloud delete sync failed after local delete; the delete remains queued for retry:",
      error
    );
  }
}

export async function createMesocycle(
  db,
  { programId, startDate, weeks = 0, focus }
) {
  const mesocycleId = await withTransaction(db, async () => {
    const weekTotal = Math.max(0, Number(weeks) || 0);
    const mesocycleCount = await programRepository.countMesocyclesByProgram(
      db,
      programId
    );
    const weekCount = await programRepository.countMicrocyclesByProgram(
      db,
      programId
    );

    const mesocycleResult = await programRepository.insertMesocycle(db, {
      programId,
      mesocycleNumber: (mesocycleCount?.count ?? 0) + 1,
      weeks: weekTotal,
      focus,
    });
    const mesocycleNumber = (mesocycleCount?.count ?? 0) + 1;
    const estimatedSets = await weightliftingRepository.getEstimatedSets(
      db,
      programId
    );

    for (const estimatedSet of estimatedSets) {
      const previousProgression =
        await weightliftingRepository.getLatestRmProgressionWeightBeforeMesocycle(
          db,
          {
            programId,
            exerciseName: estimatedSet.exercise_name,
            mesocycleNumber,
          }
        );

      await weightliftingRepository.insertRmWeightProgression(db, {
        mesocycleId: mesocycleResult.lastInsertRowId,
        exerciseName: estimatedSet.exercise_name,
        progressionWeight:
          mesocycleNumber > 1
            ? Number(previousProgression?.progression_weight || 0) + 2.5
            : 0,
      });
    }

    for (let week = 1; week <= weekTotal; week += 1) {
      const microcycleResult = await programRepository.insertMicrocycle(db, {
        mesocycleId: mesocycleResult.lastInsertRowId,
        microcycleNumber: week,
      });

      for (let dayIndex = 0; dayIndex < WEEK_DAYS.length; dayIndex += 1) {
        const currentDay =
          (weekCount?.count ?? 0) * 7 +
          (week * 7 - 7) +
          dayIndex;

        const date = parseCustomDate(startDate);
        date.setDate(date.getDate() + currentDay);

        await programRepository.insertDay(db, {
          microcycleId: microcycleResult.lastInsertRowId,
          programId,
          weekday: WEEK_DAYS[dayIndex],
          date: formatDate(date),
        });
      }
    }

    return mesocycleResult.lastInsertRowId;
  });

  syncMesocyclesInBackground(db);
  syncMicrocyclesInBackground(db);
  syncDaysInBackground(db);
  return mesocycleId;
}

export async function getMesocyclesByProgram(db, programId) {
  return programRepository.getMesocyclesByProgram(db, programId);
}

export async function getMesocycleWorkoutCountsByProgram(db, programId) {
  return programRepository.getMesocycleWorkoutCountsByProgram(db, programId);
}

export async function getProgramStats(db, programId) {
  const [overview, weekRows] = await Promise.all([
    programRepository.getProgramOverviewStats(db, programId),
    programRepository.getProgramWeekCompletionStats(db, programId),
  ]);
  const totalWorkouts = Number(overview?.total_workouts) || 0;
  const completedWorkouts = Number(overview?.completed_workouts) || 0;
  const today = parseCustomDate(formatDate(new Date()));
  let streakWeeks = 0;

  const activeWeekRows = weekRows.filter((week) => {
    if (!week.period_start) {
      return false;
    }

    const weekStart = parseCustomDate(week.period_start);
    return !Number.isNaN(weekStart.getTime()) && weekStart <= today;
  });

  for (let index = activeWeekRows.length - 1; index >= 0; index -= 1) {
    const week = activeWeekRows[index];
    const weekWorkoutCount = Number(week.total_workouts) || 0;
    const weekCompletedWorkoutCount = Number(week.completed_workouts) || 0;
    const maintainsStreak =
      weekWorkoutCount === 0 || weekCompletedWorkoutCount >= weekWorkoutCount;

    if (!maintainsStreak) {
      break;
    }

    streakWeeks += 1;
  }

  // A program whose workouts were ticked off without logging anything has no
  // volume and no session length. That is not zero kilos - it is no
  // measurement, and printing "0 kg" next to "12 of 12 workouts completed"
  // reads as a broken counter rather than as missing data.
  const loggedSetCount = Number(overview?.logged_set_count) || 0;
  const timedWorkoutCount = Number(overview?.timed_workout_count) || 0;

  return {
    totalVolume:
      loggedSetCount > 0
        ? Math.round(Number(overview?.total_volume) || 0)
        : null,
    avgSessionMinutes:
      timedWorkoutCount > 0
        ? Math.round((Number(overview?.avg_session_seconds) || 0) / 60)
        : null,
    completionPercent:
      totalWorkouts > 0
        ? Math.round((completedWorkouts / totalWorkouts) * 100)
        : 0,
    completedWorkouts,
    totalWorkouts,
    streakWeeks,
  };
}

export async function updateMesocycleFocus(db, { mesocycleId, focus }) {
  await programRepository.updateMesocycleFocus(db, { mesocycleId, focus });
  syncMesocyclesInBackground(db);
}

export async function addWeekToMesocycle(db, { mesocycleId, programId }) {
  const insertedMicrocycleId = await withTransaction(db, async () => {
    const weeks = await programRepository.getMicrocyclesByMesocycleForInsert(
      db,
      mesocycleId
    );
    const lastWeek = weeks[weeks.length - 1];
    const lastDay = lastWeek
      ? await programRepository.getLastSundayByMicrocycle(
          db,
          lastWeek.microcycle_id
        )
      : null;
    const mesocycleMetadata =
      !lastDay?.date
        ? await programRepository.getMesocycleMetadata(db, {
            mesocycleId,
            programId,
          })
        : null;
    const programMetadata =
      !lastDay?.date
        ? await programRepository.getProgramMetadata(db, programId)
        : null;
    const weeksBefore =
      !lastDay?.date && mesocycleMetadata
        ? await getWeeksBeforeMesocycle(db, {
            programId,
            mesocycleNumber: mesocycleMetadata.mesocycle_number,
          })
        : 0;

    if (!lastDay?.date && !mesocycleMetadata) {
      throw new Error(t("programs.errors.blockNotFound"));
    }

    if (!lastDay?.date && !programMetadata?.start_date) {
      throw new Error(t("programs.errors.startDateNotFound"));
    }

    const microcycleResult = await programRepository.insertMicrocycle(db, {
      mesocycleId,
      microcycleNumber: weeks.length + 1,
    });

    for (let dayIndex = 0; dayIndex < WEEK_DAYS.length; dayIndex += 1) {
      const date = parseCustomDate(lastDay?.date ?? programMetadata?.start_date);

      if (!lastDay?.date) {
        date.setDate(
          date.getDate() + (weeksBefore + weeks.length) * 7 + dayIndex
        );
      } else {
        date.setDate(date.getDate() + dayIndex + 1);
      }

      await programRepository.insertDay(db, {
        microcycleId: microcycleResult.lastInsertRowId,
        programId,
        weekday: WEEK_DAYS[dayIndex],
        date: formatDate(date),
      });
    }

    await programRepository.incrementMesocycleWeeks(db, mesocycleId);

    return microcycleResult.lastInsertRowId;
  });

  syncMesocyclesInBackground(db);
  syncMicrocyclesInBackground(db);
  syncDaysInBackground(db);
  return insertedMicrocycleId;
}

export async function deleteMesocycle(db, mesocycleId) {
  await withTransaction(db, async () => {
    const syncMetadata = await programRepository.getMesocycleSyncMetadata(
      db,
      mesocycleId
    );

    const cloudMesocycleId = resolveSideBySideCloudId(
      syncMetadata,
      "cloud_mesocycle_id"
    );

    if (cloudMesocycleId !== null) {
      await programRepository.queueMesocycleDeleteSync(db, {
        cloudMesocycleId,
        syncId: normalizeSyncId(syncMetadata?.sync_id),
        syncVersion: createNextSyncVersion(syncMetadata?.sync_version),
        deletedAt: new Date().toISOString(),
      });
    }

    // While the rows can still be read.
    await queueCloudDeletesUnder(db, "mesocycle", mesocycleId);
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
  });

  syncMesocyclesInBackground(db);
}

export async function getMesocycleOptions(db, programId) {
  return programRepository.getMesocycleOptions(db, programId);
}

export async function getGlobalWeekIndexFromMicrocycle(
  db,
  { programId, microcycleId }
) {
  const microcycle = await programRepository.getMicrocycleNumberAndMesocycleNumber(
    db,
    {
      programId,
      microcycleId,
    }
  );

  if (!microcycle) {
    throw new Error(t("programs.errors.weekNotFound"));
  }

  const weeksBefore = await getWeeksBeforeMesocycle(db, {
    programId,
    mesocycleNumber: microcycle.mesocycle_number,
  });

  return weeksBefore + (microcycle.microcycle_number - 1);
}

export async function getMicrocyclesByMesocycle(db, mesocycleId) {
  return programRepository.getMicrocyclesByMesocycle(db, mesocycleId);
}

export async function updateMicrocycleFocus(db, { microcycleId, focus }) {
  await programRepository.updateMicrocycleFocus(db, { microcycleId, focus });
  syncMicrocyclesInBackground(db);
}

export async function getMicrocycleWorkoutCounts(db, microcycleId) {
  const total = await programRepository.getTotalWorkoutCountByMicrocycle(
    db,
    microcycleId
  );
  const done = await programRepository.getDoneWorkoutCountByMicrocycle(
    db,
    microcycleId
  );

  return {
    total: total?.count ?? 0,
    done: done?.count ?? 0,
  };
}

export async function getDayByMicrocycleAndDate(
  db,
  { microcycleId, date }
) {
  return programRepository.getDayByMicrocycleAndDate(db, {
    microcycleId,
    date,
  });
}

export async function getWorkoutLabelsByDay(db, dayId) {
  return programRepository.getWorkoutLabelsByDay(db, dayId);
}

export async function getMicrocycleOptions(db, programId) {
  const mesocycles = await programRepository.getMesocycleOptions(db, programId);
  const microcycles = await programRepository.getAllMicrocyclesByProgram(
    db,
    programId
  );

  return { mesocycles, microcycles };
}

export async function copyMicrocycleWorkouts(
  db,
  { sourceMicrocycleId, targetMicrocycleId }
) {
  await withTransaction(db, async () => {
    const sourceDays = await programRepository.getDaysByMicrocycle(
      db,
      sourceMicrocycleId
    );
    const targetDays = await programRepository.getDaysByMicrocycle(
      db,
      targetMicrocycleId
    );

    const targetDayMap = {};
    for (const day of targetDays) {
      targetDayMap[day.Weekday] = day;
    }

    for (const sourceDay of sourceDays) {
      const targetDay = targetDayMap[sourceDay.Weekday];
      if (!targetDay) {
        continue;
      }

      const workouts = await programRepository.getWorkoutsByDay(
        db,
        sourceDay.day_id
      );

      for (const workout of workouts) {
        // Copying a week is building the program, whatever the week's
        // workouts were started from.
        const workoutResult = await programRepository.createWorkout(db, {
          date: targetDay.date,
          dayId: targetDay.day_id,
          workoutType: workout.workout_type,
          label: workout.label,
          startedFrom: STARTED_FROM.PROGRAM,
        });

        await cloneWorkoutContents(db, {
          sourceWorkoutId: workout.workout_id,
          targetWorkoutId: workoutResult.lastInsertRowId,
        });
      }

      const hierarchy = await workoutRepository.getDayHierarchyIds(
        db,
        targetDay.day_id
      );
      await workoutService.refreshWorkoutHierarchyCompletionByIds(db, {
        dayId: hierarchy?.day_id,
        microcycleId: hierarchy?.microcycle_id,
        mesocycleId: hierarchy?.mesocycle_id,
      });
    }
  });

  syncWorkoutTypeInstancesInBackground(db);
  syncExerciseInstancesInBackground(db);
  syncSetsInBackground(db);
}

export async function deleteMicrocycle(db, microcycleId) {
  let mesocycleId = null;

  await withTransaction(db, async () => {
    const syncMetadata = await programRepository.getMicrocycleSyncMetadata(
      db,
      microcycleId
    );
    const metadata = await programRepository.getMicrocycleMetadata(db, microcycleId);
    mesocycleId = metadata?.mesocycle_id ?? null;

    const cloudMicrocycleId = resolveSideBySideCloudId(
      syncMetadata,
      "cloud_microcycle_id"
    );

    if (cloudMicrocycleId !== null) {
      await programRepository.queueMicrocycleDeleteSync(db, {
        cloudMicrocycleId,
        syncId: normalizeSyncId(syncMetadata?.sync_id),
        syncVersion: createNextSyncVersion(syncMetadata?.sync_version),
        deletedAt: new Date().toISOString(),
      });
    }

    // While the rows can still be read.
    await queueCloudDeletesUnder(db, "microcycle", microcycleId);
    await programRepository.deleteSetsByMicrocycle(db, microcycleId);
    await programRepository.deleteExercisesByMicrocycle(db, microcycleId);
    await programRepository.deleteRunsByMicrocycle(db, microcycleId);
    await programRepository.deleteWorkoutsByMicrocycle(db, microcycleId);
    await programRepository.deleteDaysByMicrocycle(db, microcycleId);
    await programRepository.deleteMicrocycleById(db, microcycleId);

    if (mesocycleId) {
      await programRepository.syncMesocycleWeeksFromMicrocycles(db, mesocycleId);
      await workoutRepository.updateMesocycleDoneFromMicrocycles(db, mesocycleId);
    }
  });

  syncMesocyclesInBackground(db);

  try {
    await syncMicrocyclesWithCloud(db);
  } catch (error) {
    console.error(
      "Microcycle cloud delete sync failed after local delete; the delete remains queued for retry:",
      error
    );
  }
}

export async function getDayDetails(db, { microcycleId, weekday }) {
  const day = await programRepository.getDayByWeekdayAndMicrocycle(db, {
    weekday,
    microcycleId,
  });

  if (!day?.day_id) {
    return null;
  }

  const workouts = await programRepository.getWorkoutsByDayId(db, day.day_id);
  const workoutExercises = [];

  for (const workout of workouts) {
    const exercises = await weightliftingRepository.getExerciseSummariesByWorkout(
      db,
      workout.workout_id
    );

    workoutExercises.push({
      workout_id: workout.workout_id,
      label: workout.label,
      exercises,
    });
  }

  return {
    ...day,
    workouts,
    workoutExercises,
    workoutsDone: day.done === 1,
  };
}

/**
 * Every day of every given microcycle, in three queries.
 *
 * getDayDetails answers for one weekday of one microcycle, and the microcycle
 * list wanted all seven of several - so it asked in a loop, and each answer
 * fetched its own workouts, and each workout its own exercises. Around 135
 * round trips to draw one screen.
 *
 * Returns a Map keyed `${microcycleId}:${weekday}`, which is how the caller
 * looks them up.
 */
export async function getMicrocycleDayDetails(db, { microcycleIds }) {
  const detailsByKey = new Map();
  const ids = [...new Set((microcycleIds ?? []).filter(Boolean))];

  if (!ids.length) {
    return detailsByKey;
  }

  const days = await programRepository.getDaysByMicrocycleIds(db, ids);

  if (!days.length) {
    return detailsByKey;
  }

  const workouts = await programRepository.getWorkoutsByDayIds(
    db,
    days.map((day) => day.day_id)
  );
  const exercises =
    await weightliftingRepository.getExerciseSummariesByWorkoutIds(
      db,
      workouts.map((workout) => workout.workout_id)
    );

  const exercisesByWorkoutId = new Map();
  for (const exercise of exercises) {
    const workoutId = exercise.workout_type_instance_id;
    const list = exercisesByWorkoutId.get(workoutId) ?? [];

    list.push({
      exercise_name: exercise.exercise_name,
      sets: exercise.sets,
    });
    exercisesByWorkoutId.set(workoutId, list);
  }

  const workoutsByDayId = new Map();
  for (const workout of workouts) {
    const list = workoutsByDayId.get(workout.day_id) ?? [];

    list.push(workout);
    workoutsByDayId.set(workout.day_id, list);
  }

  for (const day of days) {
    const key = `${day.microcycle_id}:${day.weekday}`;

    // getDayByWeekdayAndMicrocycle took the first row, so a duplicate weekday
    // must not overwrite it here either.
    if (detailsByKey.has(key)) {
      continue;
    }

    const dayWorkouts = workoutsByDayId.get(day.day_id) ?? [];

    detailsByKey.set(key, {
      ...day,
      workouts: dayWorkouts,
      workoutExercises: dayWorkouts.map((workout) => ({
        workout_id: workout.workout_id,
        label: workout.label,
        exercises: exercisesByWorkoutId.get(workout.workout_id) ?? [],
      })),
      workoutsDone: day.done === 1,
    });
  }

  return detailsByKey;
}

async function persistSicknessPeriodForDay(
  db,
  {
    date,
    previousDate = null,
    continuesPrevious = false,
    sicknessType = null,
    note = null,
  }
) {
  if (!date) {
    return;
  }

  if (!continuesPrevious && previousDate) {
    const previousPeriod =
      await programRepository.getSicknessPeriodCoveringDate(db, {
        date: previousDate,
      });
    const previousPeriodEndDate =
      previousPeriod?.end_date ?? previousPeriod?.start_date ?? null;
    const previousPeriodAlreadyCoversDate =
      !previousPeriod?.end_date ||
      (previousPeriodEndDate &&
        parseCustomDate(previousPeriodEndDate) >= parseCustomDate(date));

    if (previousPeriod?.sickness_id && previousPeriodAlreadyCoversDate) {
      await programRepository.trimSicknessPeriodEndDate(db, {
        sicknessId: previousPeriod.sickness_id,
        endDate: previousDate,
      });
    }
  }

  if (continuesPrevious && previousDate) {
    let previousPeriod =
      await programRepository.getSicknessPeriodEndingOnDate(db, {
        date: previousDate,
      });

    if (!previousPeriod?.sickness_id) {
      previousPeriod =
        await programRepository.getSicknessPeriodCoveringDate(db, {
          date: previousDate,
        });
    }

    if (previousPeriod?.sickness_id) {
      if (
        !previousPeriod.end_date ||
        parseCustomDate(previousPeriod.end_date) >= parseCustomDate(date)
      ) {
        return;
      }

      await programRepository.extendSicknessPeriod(db, {
        sicknessId: previousPeriod.sickness_id,
        endDate: date,
      });
      return;
    }

    await programRepository.createSicknessPeriod(db, {
      startDate: previousDate,
      endDate: date,
    });
    return;
  }

  const existingPeriod =
    await programRepository.getSicknessPeriodStartingOnDate(db, { date });

  if (existingPeriod?.sickness_id) {
    return;
  }

  await programRepository.createSicknessPeriod(db, {
    startDate: date,
    endDate: date,
    sicknessType,
    note,
  });
}

export async function markDaySick(
  db,
  {
    dayId,
    isSick,
    date = null,
    previousDate = null,
    continuesPrevious = false,
    sicknessType = null,
    note = null,
  }
) {
  if (!dayId) {
    return;
  }

  await withTransaction(db, async () => {
    await programRepository.updateDaySick(db, { dayId, isSick });

    if (isSick) {
      await persistSicknessPeriodForDay(db, {
        date,
        previousDate,
        continuesPrevious,
        sicknessType,
        note,
      });
    } else {
      await removeDateFromSicknessPeriods(db, { date });
    }
  });

  syncDaysInBackground(db);
}

function getNextLocalDate(date) {
  const nextDate = parseCustomDate(date);
  nextDate.setDate(nextDate.getDate() + 1);
  return formatDate(nextDate);
}

function getPreviousLocalDate(date) {
  const previousDate = parseCustomDate(date);
  previousDate.setDate(previousDate.getDate() - 1);
  return formatDate(previousDate);
}

function compareLocalDates(leftDate, rightDate) {
  return parseCustomDate(leftDate) - parseCustomDate(rightDate);
}

function getSicknessPeriodRebuildRange(periods) {
  let startDate = null;
  let endDate = null;
  let hasOpenEnd = false;

  for (const period of periods) {
    if (!period?.start_date) {
      continue;
    }

    if (!startDate || compareLocalDates(period.start_date, startDate) < 0) {
      startDate = period.start_date;
    }

    if (!period.end_date) {
      hasOpenEnd = true;
      continue;
    }

    if (!endDate || compareLocalDates(period.end_date, endDate) > 0) {
      endDate = period.end_date;
    }
  }

  if (!startDate) {
    return null;
  }

  return {
    startDate,
    endDate: hasOpenEnd ? null : endDate ?? startDate,
  };
}

async function rebuildDaySicknessFlags(db, { previousPeriods = [] } = {}) {
  const activePeriods = await programRepository.getSicknessPeriods(db);
  const rebuildRange = getSicknessPeriodRebuildRange([
    ...previousPeriods,
    ...activePeriods,
  ]);

  if (!rebuildRange) {
    return;
  }

  await programRepository.updateDaysSickBetweenDates(db, {
    startDate: rebuildRange.startDate,
    endDate: rebuildRange.endDate,
    isSick: false,
  });

  for (const period of activePeriods) {
    await programRepository.updateDaysSickBetweenDates(db, {
      startDate: period.start_date,
      endDate: period.end_date,
      isSick: true,
    });
  }
}

async function removeDateFromSicknessPeriods(db, { date }) {
  if (!date) {
    return;
  }

  const sicknessPeriods =
    await programRepository.getSicknessPeriodsCoveringDate(db, { date });

  for (const period of sicknessPeriods) {
    const startsOnDate = compareLocalDates(period.start_date, date) === 0;
    const endsOnDate = period.end_date
      ? compareLocalDates(period.end_date, date) === 0
      : false;
    const singleDayPeriod =
      startsOnDate &&
      (endsOnDate || (!period.end_date && period.start_date === date));

    if (singleDayPeriod) {
      await programRepository.markSicknessPeriodDeleted(db, {
        sicknessId: period.sickness_id,
        deletedAt: new Date().toISOString(),
      });
      continue;
    }

    if (startsOnDate) {
      await programRepository.updateSicknessPeriodStartDate(db, {
        sicknessId: period.sickness_id,
        startDate: getNextLocalDate(date),
      });
      continue;
    }

    if (endsOnDate) {
      await programRepository.trimSicknessPeriodEndDate(db, {
        sicknessId: period.sickness_id,
        endDate: getPreviousLocalDate(date),
      });
      continue;
    }

    await programRepository.trimSicknessPeriodEndDate(db, {
      sicknessId: period.sickness_id,
      endDate: getPreviousLocalDate(date),
    });
    await programRepository.createSicknessPeriod(db, {
      startDate: getNextLocalDate(date),
      endDate: period.end_date,
      sicknessType: period.sickness_type,
      note: period.note,
    });
  }
}

async function trimOverlappingSicknessPeriods(db) {
  const sicknessPeriods = await programRepository.getSicknessPeriods(db);
  const sortedPeriods = [...sicknessPeriods].sort((leftPeriod, rightPeriod) => {
    const dateComparison = compareLocalDates(
      leftPeriod.start_date,
      rightPeriod.start_date
    );

    if (dateComparison !== 0) {
      return dateComparison;
    }

    return leftPeriod.sickness_id - rightPeriod.sickness_id;
  });

  for (const period of sortedPeriods) {
    const overlappingNextPeriod = sortedPeriods.find((candidatePeriod) => {
      if (candidatePeriod.sickness_id === period.sickness_id) {
        return false;
      }

      if (compareLocalDates(candidatePeriod.start_date, period.start_date) <= 0) {
        return false;
      }

      return (
        !period.end_date ||
        compareLocalDates(candidatePeriod.start_date, period.end_date) <= 0
      );
    });

    if (!overlappingNextPeriod) {
      continue;
    }

    await programRepository.trimSicknessPeriodEndDate(db, {
      sicknessId: period.sickness_id,
      endDate: getPreviousLocalDate(overlappingNextPeriod.start_date),
    });
  }
}

export async function createSicknessPeriod(
  db,
  { startDate, endDate = null, sicknessType = null, note = null }
) {
  const sicknessPeriod = await withTransaction(db, async () => {
    const createdSicknessPeriod = await programRepository.createSicknessPeriod(db, {
      startDate,
      endDate,
      sicknessType,
      note,
    });

    await programRepository.updateDaysSickBetweenDates(db, {
      startDate,
      endDate,
      isSick: true,
    });

    return createdSicknessPeriod;
  });

  syncDaysInBackground(db);
  return sicknessPeriod;
}

export async function updateSicknessPeriod(
  db,
  { sicknessId, startDate, endDate = null, sicknessType = null, note = null }
) {
  let didUpdate = false;

  await withTransaction(db, async () => {
    const previousPeriods = await programRepository.getSicknessPeriods(db);
    const previousPeriod = previousPeriods.find(
      (period) => Number(period.sickness_id) === Number(sicknessId)
    );

    if (!previousPeriod?.sickness_id) {
      return;
    }

    await programRepository.updateSicknessPeriod(db, {
      sicknessId,
      startDate,
      endDate,
      sicknessType,
      note,
    });
    await trimOverlappingSicknessPeriods(db);
    await rebuildDaySicknessFlags(db, {
      previousPeriods,
    });
    didUpdate = true;
  });

  if (didUpdate) {
    syncDaysInBackground(db);
  }
}

export async function deleteSicknessPeriod(db, { sicknessId }) {
  let didDelete = false;

  await withTransaction(db, async () => {
    const previousPeriods = await programRepository.getSicknessPeriods(db);
    const previousPeriod = previousPeriods.find(
      (period) => Number(period.sickness_id) === Number(sicknessId)
    );

    if (!previousPeriod?.sickness_id) {
      return;
    }

    await programRepository.markSicknessPeriodDeleted(db, {
      sicknessId,
      deletedAt: new Date().toISOString(),
    });
    await rebuildDaySicknessFlags(db, {
      previousPeriods,
    });
    didDelete = true;
  });

  if (didDelete) {
    syncDaysInBackground(db);
  }
}

export async function getSicknessPeriods(db) {
  await withTransaction(db, async () => {
    await trimOverlappingSicknessPeriods(db);
  });

  return programRepository.getSicknessPeriods(db);
}

export async function getDayByDate(db, { programId, date }) {
  return programRepository.getDayByDate(db, { programId, date });
}

export async function getWorkoutCopyProgramTargets(db, { date }) {
  const normalizedDate =
    date instanceof Date ? formatDate(date) : normalizeLocalDateString(date);
  const normalizedIsoDate = normalizeIsoDateString(normalizedDate);

  if (!normalizedIsoDate) {
    return [];
  }

  return programRepository.getActiveProgramDaysByIsoDate(db, {
    isoDate: normalizedIsoDate,
  });
}

/*
 * Every function below that creates a workout takes `startedFrom`, one of
 * STARTED_FROM (@utils/startedFrom), from the screen that knows how the
 * workout was started. A caller that does not say gets OTHER.
 */

export async function createWorkoutForDay(
  db,
  { date, dayId, workoutType, label, startedFrom = STARTED_FROM.OTHER }
) {
  const workout = await withTransaction(db, async () => {
    const workout = await programRepository.createWorkout(db, {
      date,
      dayId,
      workoutType,
      label,
      startedFrom,
    });

    const hierarchy = await workoutRepository.getDayHierarchyIds(db, dayId);
    await workoutService.refreshWorkoutHierarchyCompletionByIds(db, {
      dayId: hierarchy?.day_id,
      microcycleId: hierarchy?.microcycle_id,
      mesocycleId: hierarchy?.mesocycle_id,
    });

    return workout;
  });

  syncWorkoutTypeInstancesInBackground(db);
  return workout;
}

export async function createQuickWorkout(
  db,
  { date = new Date(), workoutType, label, startedFrom = STARTED_FROM.OTHER }
) {
  const workoutDate = date instanceof Date ? date : parseCustomDate(date);
  const normalizedDate = formatDate(workoutDate);
  const weekday = getWeekdayLabel(workoutDate);

  const createdWorkout = await withTransaction(db, async () => {
    const existingDay = await programRepository.getStandaloneDayByDate(db, {
      date: normalizedDate,
    });
    let dayId = existingDay?.day_id ?? null;

    if (!dayId) {
      const dayResult = await programRepository.insertDay(db, {
        microcycleId: null,
        programId: null,
        weekday,
        date: normalizedDate,
      });

      dayId = dayResult.lastInsertRowId;
    }

    const workoutResult = await programRepository.createWorkout(db, {
      date: normalizedDate,
      dayId,
      workoutType,
      label,
      startedFrom,
    });

    const hierarchy = await workoutRepository.getDayHierarchyIds(db, dayId);
    await workoutService.refreshWorkoutHierarchyCompletionByIds(db, {
      dayId: hierarchy?.day_id,
      microcycleId: hierarchy?.microcycle_id,
      mesocycleId: hierarchy?.mesocycle_id,
    });

    return {
      workout_id: workoutResult.lastInsertRowId,
      workout_type: workoutType,
      workout_label: label ?? workoutType,
      date: normalizedDate,
      day: weekday,
      program_id: null,
      program_name: null,
    };
  });

  syncDaysInBackground(db);
  syncWorkoutTypeInstancesInBackground(db);

  return createdWorkout;
}

/**
 * A workout repeated today: onto today's program day when there is one, as
 * a workout of its own otherwise. Returns what WorkoutPage opens it with, or
 * null when nothing could be copied. The Train tab and the workout library
 * both repeat through here.
 */
export async function repeatWorkoutToday(
  db,
  { workoutId, label = null, workoutType = null, date, startedFrom = STARTED_FROM.OTHER }
) {
  const programTargets = await getWorkoutCopyProgramTargets(db, { date });
  const target = programTargets[0] ?? null;

  if (target?.day_id) {
    const copiedWorkoutId = await copyWorkoutToProgramDay(db, {
      workoutId,
      dayId: target.day_id,
      date: target.date,
      startedFrom,
    });

    return copiedWorkoutId
      ? {
          workout_id: copiedWorkoutId,
          workout_label: label,
          workout_type: workoutType,
          day: target.weekday,
          date: target.date,
          program_id: target.program_id,
        }
      : null;
  }

  const copied = await copyWorkoutToStandaloneDate(db, {
    workoutId,
    date,
    startedFrom,
  });

  return copied
    ? {
        workout_id: copied.workout_id,
        workout_label: copied.workout_label,
        workout_type: copied.workout_type,
        day: copied.day,
        date: copied.date,
        program_id: copied.program_id,
      }
    : null;
}

export async function copyWorkoutToProgramDay(
  db,
  { workoutId, dayId, date, startedFrom = STARTED_FROM.OTHER }
) {
  const normalizedDate =
    date instanceof Date ? formatDate(date) : normalizeLocalDateString(date);

  if (!normalizedDate) {
    throw new Error(t("programs.errors.workoutDateRequired"));
  }

  const copiedWorkoutId = await withTransaction(db, async () => {
    if (!dayId) {
      return null;
    }

    const workoutResult = await programRepository.copyWorkoutIntoDay(db, {
      date: normalizedDate,
      dayId,
      workoutId,
      startedFrom,
    });

    await cloneWorkoutContents(db, {
      sourceWorkoutId: workoutId,
      targetWorkoutId: workoutResult.lastInsertRowId,
    });

    const hierarchy = await workoutRepository.getDayHierarchyIds(db, dayId);
    await workoutService.refreshWorkoutHierarchyCompletionByIds(db, {
      dayId: hierarchy?.day_id,
      microcycleId: hierarchy?.microcycle_id,
      mesocycleId: hierarchy?.mesocycle_id,
    });

    return workoutResult.lastInsertRowId;
  });

  if (copiedWorkoutId) {
    syncWorkoutTypeInstancesInBackground(db);
    syncExerciseInstancesInBackground(db);
    syncSetsInBackground(db);
  }

  return copiedWorkoutId;
}

export async function copyWorkoutToDate(
  db,
  { workoutId, programId, date, startedFrom = STARTED_FROM.OTHER }
) {
  const normalizedDate =
    date instanceof Date ? formatDate(date) : normalizeLocalDateString(date);

  if (!normalizedDate) {
    throw new Error(t("programs.errors.workoutDateRequired"));
  }

  if (!programId) {
    return null;
  }

  const targetDay = await programRepository.getDayByDate(db, {
    programId,
    date: normalizedDate,
  });

  if (!targetDay?.day_id) {
    return null;
  }

  return copyWorkoutToProgramDay(db, {
    workoutId,
    dayId: targetDay.day_id,
    date: normalizedDate,
    startedFrom,
  });
}

export async function copyProgramWorkoutToDate(
  db,
  { workoutId, programId, date, startedFrom = STARTED_FROM.OTHER }
) {
  const programTargets = await getWorkoutCopyProgramTargets(db, { date });
  const preferredProgramTarget =
    programTargets.find(
      (target) => Number(target.program_id) === Number(programId)
    ) ?? programTargets[0];

  if (preferredProgramTarget?.day_id) {
    return copyWorkoutToProgramDay(db, {
      workoutId,
      dayId: preferredProgramTarget.day_id,
      date: preferredProgramTarget.date ?? date,
      startedFrom,
    });
  }

  const copiedWorkout = await copyWorkoutToStandaloneDate(db, {
    workoutId,
    date,
    startedFrom,
  });

  return copiedWorkout?.workout_id ?? null;
}

export async function copyWorkoutToStandaloneDate(
  db,
  { workoutId, date = new Date(), startedFrom = STARTED_FROM.OTHER }
) {
  const normalizedDate =
    date instanceof Date ? formatDate(date) : normalizeLocalDateString(date);

  if (!normalizedDate) {
    throw new Error(t("programs.errors.workoutDateRequired"));
  }

  const workoutDate = parseCustomDate(normalizedDate);
  const weekday = getWeekdayLabel(workoutDate);
  const sourceMetadata = await workoutRepository.getWorkoutPageMetadata(
    db,
    workoutId
  );

  if (!sourceMetadata) {
    throw new Error(t("programs.errors.recentWorkoutNotFound"));
  }

  // A treadmill workout that came from another phone may have its plan only
  // in the cloud. Fetched first, outside the transaction below, so the copy
  // has the intervals to copy.
  if (sourceMetadata.workout_type === TREADMILL_WORKOUT_TYPE) {
    const { pullTreadmillPlan } = await import("./cloudSync/treadmillPlanSync");
    await pullTreadmillPlan(db, workoutId);
  }

  // Only a strength workout's sets are fetched from the cloud first. A run, a
  // walk and a treadmill run are rows in Run, which the copy takes as they
  // are on the phone; asking the cloud for their sets found none and then
  // pulled every strength workout down, on every copy.
  if (
    !LOCATION_WORKOUT_TYPES.has(sourceMetadata.workout_type) &&
    sourceMetadata.workout_type !== TREADMILL_WORKOUT_TYPE
  ) {
    const localExercises =
      await weightliftingRepository.getExercisesByWorkoutId(db, workoutId);
    const localSetCountRow =
      await weightliftingRepository.getTotalPlannedSetsByWorkout(db, workoutId);
    const localSetCount = Number(localSetCountRow?.count) || 0;
    const plannedSetCount = localExercises.reduce(
      (total, exercise) => total + (Number(exercise.sets) || 0),
      0
    );
    const weightliftingServiceModule = await import("./weightliftingService");

    try {
      await weightliftingServiceModule.hydrateStrengthWorkoutDataForWorkout(
        db,
        workoutId,
        { forceTargetedHydration: true }
      );
    } catch (error) {
      if (localSetCount < plannedSetCount) {
        throw error;
      }

      console.warn(
        "Could not refresh recent workout sets before copying; using complete local data:",
        error
      );
    }
  }

  const sourceSetCountRow =
    await weightliftingRepository.getTotalPlannedSetsByWorkout(db, workoutId);
  const sourceSetCount = Number(sourceSetCountRow?.count) || 0;

  const copiedWorkout = await withTransaction(db, async () => {
    const existingDay = await programRepository.getStandaloneDayByDate(db, {
      date: normalizedDate,
    });
    let dayId = existingDay?.day_id ?? null;

    if (!dayId) {
      const dayResult = await programRepository.insertDay(db, {
        microcycleId: null,
        programId: null,
        weekday,
        date: normalizedDate,
      });

      dayId = dayResult.lastInsertRowId;
    }

    const workoutResult = await programRepository.copyWorkoutIntoDay(db, {
      date: normalizedDate,
      dayId,
      workoutId,
      startedFrom,
    });

    if (!workoutResult.changes) {
      throw new Error(t("programs.errors.recentWorkoutCopyFailed"));
    }

    await cloneWorkoutContents(db, {
      sourceWorkoutId: workoutId,
      targetWorkoutId: workoutResult.lastInsertRowId,
      resetPersonalRecords: true,
    });
    const copiedSetCountRow =
      await weightliftingRepository.getTotalPlannedSetsByWorkout(
        db,
        workoutResult.lastInsertRowId
      );
    const copiedSetCount = Number(copiedSetCountRow?.count) || 0;

    if (copiedSetCount !== sourceSetCount) {
      throw new Error(t("programs.errors.recentWorkoutSetsCopyFailed"));
    }

    const hierarchy = await workoutRepository.getDayHierarchyIds(db, dayId);
    await workoutService.refreshWorkoutHierarchyCompletionByIds(db, {
      dayId: hierarchy?.day_id,
      microcycleId: hierarchy?.microcycle_id,
      mesocycleId: hierarchy?.mesocycle_id,
    });

    return {
      workout_id: workoutResult.lastInsertRowId,
      workout_type: sourceMetadata.workout_type,
      workout_label: sourceMetadata.workout_label,
      date: normalizedDate,
      day: weekday,
      program_id: null,
      program_name: null,
    };
  });

  if (copiedWorkout) {
    syncDaysInBackground(db);
    syncWorkoutTypeInstancesInBackground(db);
    syncExerciseInstancesInBackground(db);
    syncSetsInBackground(db);
  }

  return copiedWorkout;
}

export async function deleteWorkout(db, workoutId) {
  await withTransaction(db, async () => {
    const syncMetadata = await programRepository.getWorkoutSyncMetadata(
      db,
      workoutId
    );
    const hierarchy = await workoutRepository.getWorkoutHierarchyIds(
      db,
      workoutId
    );
    const remoteLocalWorkoutTypeInstanceId =
      resolveWorkoutTypeInstanceCloudLocalId(syncMetadata) ??
      normalizeOptionalInteger(workoutId, null);

    const cloudWorkoutTypeInstanceId = resolveSideBySideCloudId(
      syncMetadata,
      "cloud_workout_type_instance_id"
    );

    if (
      cloudWorkoutTypeInstanceId !== null ||
      remoteLocalWorkoutTypeInstanceId !== null
    ) {
      await programRepository.queueWorkoutTypeInstanceDeleteSync(db, {
        cloudWorkoutTypeInstanceId,
        remoteLocalWorkoutTypeInstanceId,
        syncId: normalizeSyncId(syncMetadata?.sync_id),
        syncVersion: createNextSyncVersion(syncMetadata?.sync_version),
        deletedAt: new Date().toISOString(),
      });
    }

    await queueCloudDeletesForWorkoutChildren(db, workoutId);
    await weightliftingRepository.deleteSetsByWorkout(db, workoutId);
    await weightliftingRepository.deleteExercisesByWorkout(db, workoutId);
    await runningRepository.deleteRunSetsByWorkout(db, workoutId);
    await programRepository.deleteWorkoutById(db, workoutId);

    await workoutService.refreshWorkoutHierarchyCompletionByIds(db, {
      dayId: hierarchy?.day_id,
      microcycleId: hierarchy?.microcycle_id,
      mesocycleId: hierarchy?.mesocycle_id,
    });
  });

  syncWorkoutTypeInstancesInBackground(db);
}

export async function getWorkoutOptions(db, programId) {
  return programRepository.getWorkoutOptions(db, programId);
}

export async function getMicrocycleMetadata(db, microcycleId) {
  return programRepository.getMicrocycleMetadata(db, microcycleId);
}

export async function getMesocycleMetadata(
  db,
  { mesocycleId, programId }
) {
  return programRepository.getMesocycleMetadata(db, {
    mesocycleId,
    programId,
  });
}

export async function getProgramMetadata(db, programId) {
  return programRepository.getProgramMetadata(db, programId);
}
