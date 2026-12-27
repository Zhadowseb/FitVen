import { weightliftingRepository, workoutRepository } from "../Repository";
import { guessSplitGroups } from "@utils/splitGuess";
import { HEAVY_LIGHT_DAYS } from "@utils/heavyLight";
import { withLoads } from "@utils/splitRequest";
import * as gymService from "./gymService";
import * as notificationService from "./notificationService";
import * as restCountUpService from "./restCountUpService";
import { withTransaction } from "./shared";
import { enqueueSync, startBackgroundSync } from "./syncScheduler";
import { getCurrentStoredTimestampSeconds } from "@utils/timeUtils";
import { findPausedWorkoutInProgress } from "@utils/workoutClock";
import { notifyWorkoutDataChanged } from "@utils/workoutDataEvents";
import {
  clearWorkoutPostStatus,
  getWorkoutPostStatus,
  setWorkoutPostStatus,
  updateWorkoutPostStatus,
} from "@utils/workoutPostEvents";

let dirtyWorkoutHierarchyPushScheduled = false;
let dirtyWorkoutHierarchyPushNeedsRerun = false;

function pushDirtyWorkoutHierarchyInBackground(db) {
  if (dirtyWorkoutHierarchyPushScheduled) {
    dirtyWorkoutHierarchyPushNeedsRerun = true;
    return;
  }

  dirtyWorkoutHierarchyPushScheduled = true;
  startBackgroundSync(
    async () => {
      try {
        do {
          dirtyWorkoutHierarchyPushNeedsRerun = false;
          const programServiceModule = await import("./programService");
          await programServiceModule.pushDirtyStrengthHierarchyWithCloud(db);
        } while (dirtyWorkoutHierarchyPushNeedsRerun);
      } finally {
        dirtyWorkoutHierarchyPushScheduled = false;
      }
    },
    "Workout hierarchy cloud push failed:"
  );
}

async function createCompletedWorkoutPost(
  db,
  workoutId,
  { source = "automatic", note = null, shareRoute = null } = {}
) {
  return enqueueSync(async () => {
    const socialPostServiceModule = await import("./socialPostService");
    // A published summary uses local sets. Only its owning cloud workout must
    // exist; uploading every other workout makes unrelated FK errors block Post.
    let result =
      await socialPostServiceModule.createWorkoutSummaryPostForCompletedWorkout(
        db,
        { workoutId, source, note, shareRoute }
      );

    if (result?.skipped && result.reason === "missing_cloud_workout_id") {
      const programServiceModule = await import("./programService");
      await programServiceModule.prepareWorkoutForSummaryPost(db, workoutId);
      result =
        await socialPostServiceModule.createWorkoutSummaryPostForCompletedWorkout(
          db,
          { workoutId, source, note, shareRoute }
        );
    }

    return result;
  });
}

async function createCompletedWorkoutPostBestEffort(
  db,
  workoutId,
  options = {}
) {
  try {
    const result = await createCompletedWorkoutPost(db, workoutId, options);

    if (result?.skipped) {
      console.info(
        "Workout summary post skipped:",
        result.reason ?? "unknown"
      );
    }

    return result;
  } catch (error) {
    console.error("Workout summary social post failed:", error);
    return { skipped: true, reason: "error" };
  }
}

async function syncWorkoutTypeInstancesInBackground(db) {
  // Every workout-level write here ends in this - the timer started, paused,
  // resumed, finished or restarted, a label - and it did not go through the
  // cloudSync function of the same name that raises this. So the lock-screen
  // card kept the clock and the sets of a workout that had been restarted,
  // and never took up the new start; the square in the bottom navigation
  // waited for its next poll.
  notifyWorkoutDataChanged("workouts");

  try {
    pushDirtyWorkoutHierarchyInBackground(db);
  } catch (error) {
    console.error("Failed to start workout type instance cloud sync:", error);
  }
}

export function notifyWorkoutStartedInBackground(
  db,
  { workoutId, startedAt } = {}
) {
  if (!workoutId) {
    return;
  }

  void (async () => {
    try {
      const workout =
        await workoutRepository.getWorkoutStartNotificationDetails(
          db,
          workoutId
        );
      const result = await notificationService.notifyWorkoutStarted({
        workout,
        startedAt,
      });

      if (result?.skipped) {
        console.info(
          "Workout start notification skipped:",
          result.reason ?? "unknown"
        );
      }
    } catch (error) {
      console.warn("Workout start notification failed:", error);
    }
  })();
}

export async function refreshWorkoutHierarchyCompletionByIds(
  db,
  { dayId, microcycleId, mesocycleId }
) {
  if (dayId) {
    await workoutRepository.updateDayDoneFromWorkouts(db, dayId);
  }

  if (microcycleId) {
    await workoutRepository.updateMicrocycleDoneFromWorkouts(db, microcycleId);
  }

  if (mesocycleId) {
    await workoutRepository.updateMesocycleDoneFromMicrocycles(db, mesocycleId);
  }
}

export async function refreshWorkoutHierarchyCompletion(db, workoutId) {
  const ids = await workoutRepository.getWorkoutHierarchyIds(db, workoutId);

  if (!ids) {
    return;
  }

  await refreshWorkoutHierarchyCompletionByIds(db, {
    dayId: ids.day_id,
    microcycleId: ids.microcycle_id,
    mesocycleId: ids.mesocycle_id,
  });
}

export async function getWorkoutPageMetadata(db, workoutId) {
  return workoutRepository.getWorkoutPageMetadata(db, workoutId);
}

export async function getWorkoutTimerState(db, workoutId) {
  return workoutRepository.getWorkoutTimerState(db, workoutId);
}

export async function updateWorkoutRunFocusType(
  db,
  { workoutId, runFocusType }
) {
  await workoutRepository.updateWorkoutRunFocusType(db, {
    workoutId,
    runFocusType,
  });
}

export async function getActiveWorkoutTimer(db) {
  return workoutRepository.getActiveWorkoutTimer(db);
}

/**
 * The workout the square in the bottom navigation is about: the one whose
 * timer is running, or else the newest paused one - started, not finished,
 * its time banked - started less than eight hours ago (Utils/workoutClock).
 * Null when neither, and the square is the plus or the start button again.
 */
export async function getWorkoutInProgress(
  db,
  { now = getCurrentStoredTimestampSeconds() } = {}
) {
  const runningWorkout = await workoutRepository.getActiveWorkoutTimer(db);

  if (runningWorkout) {
    return runningWorkout;
  }

  return findPausedWorkoutInProgress(
    await workoutRepository.getPausedWorkouts(db),
    now
  );
}

export async function getStartableWorkout(db, { date }) {
  return workoutRepository.getStartableWorkout(db, { date });
}

export async function updateWorkoutLabel(db, { workoutId, label }) {
  await workoutRepository.updateWorkoutLabel(db, {
    workoutId,
    label,
  });

  syncWorkoutTypeInstancesInBackground(db);
}

/**
 * The workout's sync_id - what the split pins it by - given one first if it
 * has none, which is then uploaded like any change.
 */
export async function ensureWorkoutSyncId(db, workoutId) {
  const syncId = await workoutRepository.ensureWorkoutSyncId(db, workoutId);

  syncWorkoutTypeInstancesInBackground(db);

  return syncId;
}

export async function persistWorkoutTimerState(
  db,
  { workoutId, timerStart, elapsedTime }
) {
  await workoutRepository.persistWorkoutTimerState(db, {
    workoutId,
    timerStart,
    elapsedTime,
  });

  syncWorkoutTypeInstancesInBackground(db);
}

export async function updateWorkoutElapsedTime(
  db,
  { workoutId, elapsedTime }
) {
  await workoutRepository.updateWorkoutElapsedTime(db, {
    workoutId,
    elapsedTime,
  });
}

export async function getWorkoutOriginalStartTime(db, workoutId) {
  return workoutRepository.getWorkoutOriginalStartTime(db, workoutId);
}

export async function setWorkoutOriginalStartTime(
  db,
  { workoutId, startTime }
) {
  await workoutRepository.setWorkoutOriginalStartTime(db, {
    workoutId,
    startTime,
  });

  syncWorkoutTypeInstancesInBackground(db);

  // The first start is when the phone is most likely to be inside the centre.
  // One position fix, matched against the centre list; the row is synced
  // again once it has an answer, because the sync above has already gone.
  void enqueueSync(() =>
    gymService.matchWorkoutToGym(db, workoutId, { requestPermission: true })
  )
    .then((result) => {
      if (result?.position) {
        syncWorkoutTypeInstancesInBackground(db);
      }
    })
    .catch((error) => {
      console.warn("Centre match at workout start failed:", error);
    });
}

export async function getWorkoutStartTimestamp(db, workoutId) {
  return workoutRepository.getWorkoutStartTimestamp(db, workoutId);
}

export async function setWorkoutStartTimestamp(db, { workoutId, startTs }) {
  await workoutRepository.setWorkoutStartTimestamp(db, {
    workoutId,
    startTs,
  });
}

export async function stopWorkoutStopwatch(
  db,
  { workoutId, durationSeconds }
) {
  await workoutRepository.stopWorkoutStopwatch(db, {
    workoutId,
    durationSeconds,
  });
}

export async function setWorkoutDone(db, { workoutId, done }) {
  await withTransaction(db, async () => {
    await workoutRepository.updateWorkoutDone(db, {
      workoutId,
      done,
    });

    await refreshWorkoutHierarchyCompletion(db, workoutId);
  });

  await syncWorkoutSummaryPostForCompletionState(db, { workoutId, done });
}

// A user finishing the timer is an explicit workout-level completion. Keep it
// independent from the derived completion state of exercises and sets.
/**
 * `createPost: false` finishes the workout without publishing anything, for
 * screens that ask the user first. The cloud identity sync still runs, so a
 * later manual post can find the workout.
 */
export async function finishWorkout(
  db,
  { workoutId, elapsedTime, createPost = true }
) {
  // A rest being counted up after the last set ends with the workout, and is
  // written (Utils/restCountUp.js).
  await restCountUpService.finishRestCountUp(db, { workoutId });

  await withTransaction(db, async () => {
    await workoutRepository.persistWorkoutTimerState(db, {
      workoutId,
      timerStart: null,
      elapsedTime,
    });

    await workoutRepository.updateWorkoutDone(db, {
      workoutId,
      done: true,
    });

    await refreshWorkoutHierarchyCompletion(db, workoutId);
  });

  await syncWorkoutSummaryPostForCompletionState(db, {
    workoutId,
    done: true,
    createPost,
  });

  // Centre match (if the start did not get one) and the best set per exercise
  // to the centre leaderboard. Not awaited: a position fix can take seconds
  // and the finish screen must not wait for it. Never throws.
  void enqueueSync(() => gymService.finishWorkoutGymSyncBestEffort(db, workoutId))
    .finally(() => {
      syncWorkoutTypeInstancesInBackground(db);
    });
}

const WORKOUT_SUMMARY_REPOST_SKIP_MESSAGES = {
  signed_out: "You need to be signed in to repost a workout summary.",
  not_completed: "Finish the workout before reposting its summary.",
  no_sets_logged:
    "There is nothing to post yet - this workout has no completed sets.",
  nothing_recorded:
    "There is nothing to post: this phone has no record of this walk.",
  unsupported_workout_type:
    "Workout summaries can only be posted for Resistance and Walk workouts right now.",
  missing_cloud_workout_id:
    "This workout has not synced to Supabase yet. Try again in a moment.",
  error: "Could not repost the workout summary.",
};

function getWorkoutSummaryRepostErrorMessage(result) {
  return (
    WORKOUT_SUMMARY_REPOST_SKIP_MESSAGES[result?.reason] ??
    "Could not repost the workout summary."
  );
}

export async function repostWorkoutSummaryPost(
  db,
  { workoutId, note = null, shareRoute = null }
) {
  const result = await createCompletedWorkoutPost(db, workoutId, {
    source: "manual",
    note,
    shareRoute,
  });

  if (result?.skipped) {
    throw new Error(getWorkoutSummaryRepostErrorMessage(result));
  }

  return result;
}

// How long "posted" stays on Home before the bar goes by itself.
const POSTED_STATUS_MS = 3500;
let backgroundPostCounter = 0;

/**
 * Posts a finished workout's summary without anybody waiting for it.
 *
 * A post goes through the same queue as every sync (enqueueSync), and
 * finishing a workout starts uploading the workout, its exercises and its
 * sets - so the post waits behind all of that before it has even begun, and
 * the share sheet used to sit on "Posting..." for as long as that took. Now
 * the sheet hands the post over and goes, and the progress lives in
 * workoutPostEvents for the bar on Home: "posting", then "posted" for a
 * moment, or "failed" with a way to try again.
 *
 * Returns the id the status is kept under.
 */
export function postWorkoutSummaryInBackground(
  db,
  { workoutId, note = null, shareRoute = null }
) {
  const id = ++backgroundPostCounter;

  // The route choice is kept with the status, so a retry sends what the person
  // chose and not whatever the default is by then.
  setWorkoutPostStatus({
    id,
    workoutId,
    note,
    shareRoute,
    state: "posting",
    error: null,
  });

  void (async () => {
    try {
      await repostWorkoutSummaryPost(db, { workoutId, note, shareRoute });
      updateWorkoutPostStatus(id, { state: "posted" });
      setTimeout(() => clearWorkoutPostStatus(id), POSTED_STATUS_MS);
    } catch (error) {
      console.error("Could not post the workout summary:", error);
      updateWorkoutPostStatus(id, {
        state: "failed",
        error: error?.message ?? null,
      });
    }
  })();

  return id;
}

/** Sends the failed post again, with the note it had. */
export function retryBackgroundWorkoutPost(db) {
  const status = getWorkoutPostStatus();

  if (status?.state !== "failed") {
    return null;
  }

  return postWorkoutSummaryInBackground(db, {
    workoutId: status.workoutId,
    note: status.note,
    shareRoute: status.shareRoute ?? null,
  });
}

export function dismissBackgroundWorkoutPost() {
  clearWorkoutPostStatus();
}

export async function syncWorkoutSummaryPostForCompletionState(
  db,
  { workoutId, done, createPost = true }
) {
  if (done && createPost) {
    await createCompletedWorkoutPostBestEffort(db, workoutId);
  }
  // Completion must still sync when posting is skipped or fails, including
  // workout types without summaries. It must not gate the post attempt.
  syncWorkoutTypeInstancesInBackground(db);
}

export async function resetWorkoutState(db, workoutId) {
  await withTransaction(db, async () => {
    await workoutRepository.resetWorkoutStateFields(db, workoutId);
    await refreshWorkoutHierarchyCompletion(db, workoutId);
  });

  syncWorkoutTypeInstancesInBackground(db);
}

/* ------------------------------------------------------ home, at a glance -- */

// The split is read out of the last sixty days, the same days heavy is told
// from light over (Utils/heavyLight.js).
const SPLIT_GUESS_DAYS = HEAVY_LIGHT_DAYS;
const SPLIT_GUESS_WORKOUT_LIMIT = 200;

// The types that are strength training. The same set weightliftingService
// classifies by; a run has no exercises to compare.
const SPLIT_GUESS_WORKOUT_TYPES = [
  "Resistance",
  "StrengthTraining",
  "Upperbody",
  "Legs",
];

function isoDateDaysAgo(days, now = Date.now()) {
  const date = new Date(now);

  date.setDate(date.getDate() - days);

  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate()
  ).padStart(2, "0")}`;
}

function startOfLocalDay(isoDate) {
  const [year, month, day] = String(isoDate ?? "")
    .split("-")
    .map(Number);

  if (!year || !month || !day) {
    return null;
  }

  return new Date(year, month - 1, day).getTime();
}

/**
 * What is already on today, unfinished.
 *
 * Home leads with this rather than with a suggestion from the split: somebody
 * who planned a session this morning, or left one half-done, wants that one
 * open. Starting a second workout beside it is almost never what was meant.
 *
 * The first entry is the one to open - a running timer first, then the most
 * recently made - and `count` is how many are open in total, so the screen can
 * say whether there is more than one. A running one carries its timer, so
 * Home can show how long it has been going.
 *
 * `isStarted` is true once it has ever been started - running, or paused -
 * and the counts, the program and the day are what the planned card on Home
 * draws and opens the workout with.
 */
export async function getOpenWorkoutsToday(db, { now = Date.now() } = {}) {
  const rows = await workoutRepository.getOpenWorkoutsForDate(db, {
    isoDate: isoDateDaysAgo(0, now),
  });

  return {
    count: rows.length,
    first: rows.length
      ? {
          workoutId: rows[0].workout_id,
          name: rows[0].label ?? rows[0].workout_type ?? null,
          workoutType: rows[0].workout_type ?? null,
          isRunning: rows[0].timer_start !== null,
          isStarted: rows[0].original_start_time !== null && rows[0].original_start_time !== undefined,
          timerStart: rows[0].timer_start ?? null,
          elapsedTime: rows[0].elapsed_time ?? 0,
          exerciseCount: Number(rows[0].exercise_count) || 0,
          setCount: Number(rows[0].set_count) || 0,
          programId: rows[0].program_id ?? null,
          programName: rows[0].program_name ?? null,
          date: rows[0].date || rows[0].day_date || null,
          day: rows[0].day ?? null,
        }
      : null,
  };
}

/**
 * Whole days since the last finished workout of any type, or null when there
 * has never been one.
 *
 * Calendar days, not elapsed milliseconds: a workout finished yesterday
 * evening is one day ago at nine this morning, not zero.
 */
export async function getDaysSinceLastWorkout(db, { now = Date.now() } = {}) {
  const lastDate = await weightliftingRepository.getLastCompletedWorkoutDate(db);
  const lastAt = startOfLocalDay(lastDate);

  if (lastAt === null) {
    return null;
  }

  const today = new Date(now);

  today.setHours(0, 0, 0, 0);

  return Math.max(0, Math.round((today.getTime() - lastAt) / 86400000));
}

/**
 * The local start of the day the first workout of any type was finished, in
 * ms, or null when none has been. Home's split waits a week from it
 * (splitFormingState in Utils/splitForming.js).
 */
export async function getFirstWorkoutAt(db) {
  return startOfLocalDay(await weightliftingRepository.getFirstCompletedWorkoutDate(db));
}

// The finished strength workouts the split is read out of, newest first.
async function getSplitWorkouts(db, now) {
  const rows = await weightliftingRepository.getCompletedStrengthWorkoutsWithExercises(
    db,
    {
      sinceIsoDate: isoDateDaysAgo(SPLIT_GUESS_DAYS, now),
      workoutTypes: SPLIT_GUESS_WORKOUT_TYPES,
      limit: SPLIT_GUESS_WORKOUT_LIMIT,
    }
  );

  return rows
    .map((row) => {
      const at = startOfLocalDay(row?.performed_date_sort);

      if (at === null) {
        return null;
      }

      return {
        workoutId: row.workout_id,
        name: row.label ?? "",
        // Carried so the guess can tell a name somebody chose from the one the
        // insert fell back to. See splitWorkoutName.
        workoutType: row.workout_type ?? "",
        at,
        exerciseIds: String(row.exercise_names ?? "")
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean),
        exerciseCount: Number(row.exercise_count) || 0,
        setCount: Number(row.set_count) || 0,
      };
    })
    .filter(Boolean);
}

/**
 * The same workouts with what was lifted in them (`exercises`), for telling a
 * heavy day from a light one and for the AI (splitSuggestionService). Not what
 * Home reads: it loads on every focus, and this is every set of sixty days.
 */
export async function getSplitHistory(db, { now = Date.now() } = {}) {
  const workouts = await getSplitWorkouts(db, now);
  const rows = await weightliftingRepository.getWorkingSetsOfWorkouts(
    db,
    workouts.map((workout) => workout.workoutId)
  );

  return withLoads(workouts, rows);
}

/**
 * The split the person is actually running, as far as their history shows one.
 *
 * Empty when there is no recognisable split - Home then offers the empty
 * workout, and shows the split still taking shape rather than a guess.
 */
export async function getSplitGroups(db, { now = Date.now() } = {}) {
  return guessSplitGroups(await getSplitWorkouts(db, now), { now });
}
