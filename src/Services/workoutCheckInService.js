// "Are you still training?" for a workout left running: asked once its clock
// has run six hours, and the workout ended when nobody says yes. The rules
// are in Utils/workoutCheckIn; this keeps the record they work on, watches
// the app come and go, and does the ending. The dialog is
// Resources/Components/WorkoutCheckIn, mounted once in App.js.
//
// What it keeps, on this phone only: which workout, the clock the last time
// the app was open, when to ask, and when the question was shown. Nothing of
// it goes to the cloud - the workout's own time does, once it is ended.
//
// While the app is away nothing here runs, so it cannot end anything then. It
// leaves a reminder for the six hours instead, and the question is asked when
// the app is opened again.
//
// Nothing in it may throw at a caller: a workout must never fail because of it.
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { LIVE_STRENGTH_WORKOUT_TYPES } from "@utils/liveWorkout";
import { clearActiveRestTimer, getActiveRestTimer } from "@utils/restTimerEvents";
import { getCurrentStoredTimestampSeconds } from "@utils/timeUtils";
import { TREADMILL_WORKOUT_TYPE } from "@utils/treadmillPlan";
import {
  CHECK_IN_ANSWER_SECONDS,
  checkInDueAt,
  checkInEndClock,
  checkInHours,
  checkInRecordFor,
  checkInStatus,
  markCheckInAnswered,
  markCheckInPrompted,
  markCheckInSeen,
} from "@utils/workoutCheckIn";
import { getWorkoutClockSeconds } from "@utils/workoutClock";
import { subscribeWorkoutDataChanges } from "@utils/workoutDataEvents";
import * as notificationService from "./notificationService";
import * as restCountUpService from "./restCountUpService";
import * as treadmillService from "./treadmillService";
import * as walkTrackerService from "./walkTrackerService";
import * as workoutService from "./workoutService";

const RECORD_STORAGE_KEY = "fitven.workoutCheckIn";
const REMINDER_STORAGE_KEY = "fitven.workoutCheckIn.reminder";
const WALK_TYPE = "Walk";
// While the app is in front: often enough that the question comes up within
// a minute of the six hours, and the half hour ends close to on time.
const TICK_MS = 30 * 1000;

const NONE = { status: "none", workout: null, endsAt: null };

let controller = null;

async function readRecord() {
  try {
    const stored = await AsyncStorage.getItem(RECORD_STORAGE_KEY);

    return stored ? JSON.parse(stored) : null;
  } catch {
    return null;
  }
}

async function writeRecord(record) {
  try {
    if (record) {
      await AsyncStorage.setItem(RECORD_STORAGE_KEY, JSON.stringify(record));
    } else {
      await AsyncStorage.removeItem(RECORD_STORAGE_KEY);
    }
  } catch (error) {
    console.warn("Could not keep the workout check-in:", error);
  }
}

async function cancelReminder() {
  try {
    const id = await AsyncStorage.getItem(REMINDER_STORAGE_KEY);

    if (id) {
      await AsyncStorage.removeItem(REMINDER_STORAGE_KEY);
      await notificationService.cancelScheduledNotification(id);
    }
  } catch (error) {
    console.warn("Could not take the workout check-in reminder away:", error);
  }
}

async function scheduleReminder({ at, workoutId, hours }) {
  await cancelReminder();

  try {
    const id = await notificationService.scheduleWorkoutCheckInNotification({ at, workoutId, hours });

    if (id) {
      await AsyncStorage.setItem(REMINDER_STORAGE_KEY, id);
    }
  } catch (error) {
    console.warn("Could not leave the workout check-in reminder:", error);
  }
}

/**
 * Ends `workout` with `elapsedTime` on its clock, each kind the way its own
 * screen would - but without a post, since nobody pressed finish, and
 * without the stretch nobody was there for.
 */
export async function endForgottenWorkout(db, workout, { elapsedTime }) {
  const workoutId = workout?.workout_id;
  const type = workout?.workout_type;

  if (!workoutId) {
    return;
  }

  if (type === TREADMILL_WORKOUT_TYPE) {
    await treadmillService.endForgottenWorkout(db, workoutId, { elapsedTime });
    return;
  }

  if (type === WALK_TYPE) {
    // The tracker holds the route and the steps. Not tracking this walk - the
    // app was closed since - it is read back from the phone first.
    if (!walkTrackerService.getWalkSnapshot(workoutId)) {
      await walkTrackerService.openWalk(db, workoutId);
    }

    if (await walkTrackerService.finishWalk({ upToSeconds: elapsedTime })) {
      return;
    }
  }

  if (LIVE_STRENGTH_WORKOUT_TYPES.has(type)) {
    // A rest that has been counting for hours is no rest: it is dropped,
    // not written onto the last set.
    const restTimer = getActiveRestTimer();

    if (restTimer && Number(restTimer.workoutId) === Number(workoutId)) {
      clearActiveRestTimer(restTimer.id);
    }

    restCountUpService.cancelRestCountUp({ workoutId });
  }

  await workoutService.finishWorkout(db, { workoutId, elapsedTime, createPost: false });
}

function createController(db, listener) {
  let stopped = false;
  let chain = Promise.resolve();
  let tick = null;
  let shown = NONE;

  const publish = (next) => {
    shown = next;

    if (!stopped) {
      listener(next);
    }
  };

  const run = (task) => {
    chain = chain
      .then(() => (stopped ? null : task()))
      .catch((error) => {
        console.warn("The workout check-in failed:", error);
      });

    return chain;
  };

  async function end(workout, record, endClock) {
    await endForgottenWorkout(db, workout, { elapsedTime: endClock });
    await writeRecord(null);
    await cancelReminder();
    publish({ status: "ended", workout, endsAt: null, elapsedTime: endClock, record });
  }

  // The workout in progress - or, with none, the one the stored record is
  // about, if it is still not finished: a walk left running comes back
  // paused with the night banked when it is opened again, and a paused
  // workout started more than eight hours ago is no longer "in progress".
  async function findWorkout(now) {
    const inProgress = await workoutService.getWorkoutInProgress(db, { now });

    if (inProgress) {
      return inProgress;
    }

    const stored = await readRecord();

    if (!stored?.workoutId) {
      return null;
    }

    const row = await workoutService.getCheckInWorkout(db, stored.workoutId);

    if (!row || Number(row.done) === 1) {
      await writeRecord(null);
      return null;
    }

    return row;
  }

  // The app is in front: is there a question to ask, or a workout to end?
  async function check() {
    const now = getCurrentStoredTimestampSeconds();
    const workout = await findWorkout(now);

    if (!workout) {
      if (shown.status !== "ended") {
        publish(NONE);
      }
      return;
    }

    let record = checkInRecordFor(await readRecord(), workout);
    const status = checkInStatus({ workout, record, nowSeconds: now });

    if (status.status === "end") {
      await end(workout, record, status.endClock);
      return;
    }

    if (status.status === "ask") {
      record = markCheckInPrompted(record, { nowSeconds: now });
      await writeRecord(record);
      publish({
        status: "ask",
        workout,
        endsAt: record.promptedAt + CHECK_IN_ANSWER_SECONDS,
        hours: checkInHours(getWorkoutClockSeconds(workout, now)),
        record,
      });
      return;
    }

    record = markCheckInSeen(record, { workout, nowSeconds: now });
    await writeRecord(record);

    if (shown.status !== "ended") {
      publish(NONE);
    }
  }

  // The app is going away: the clock is noted where it stands, and a
  // reminder left for when the question falls due.
  async function leave() {
    const now = getCurrentStoredTimestampSeconds();
    const workout = await workoutService.getActiveWorkoutTimer(db);

    if (!workout) {
      await cancelReminder();
      return;
    }

    const record = markCheckInSeen(checkInRecordFor(await readRecord(), workout), {
      workout,
      nowSeconds: now,
    });

    await writeRecord(record);

    const at = checkInDueAt({ workout, record, nowSeconds: now });

    if (at !== null) {
      // The clock stands at askAtClock when the reminder goes off.
      await scheduleReminder({ at, workoutId: workout.workout_id, hours: checkInHours(record.askAtClock) });
    }
  }

  function startTicking() {
    clearInterval(tick);
    tick = setInterval(() => run(check), TICK_MS);
  }

  function stopTicking() {
    clearInterval(tick);
    tick = null;
  }

  const appStateSubscription = AppState.addEventListener("change", (next) => {
    if (next === "active") {
      run(cancelReminder);
      run(check);
      startTicking();
    } else if (next === "background") {
      stopTicking();
      run(leave);
    }
  });

  // Started, paused, resumed, finished: looked at again at once.
  const unsubscribeData = subscribeWorkoutDataChanges(() => {
    if (AppState.currentState === "active") {
      run(check);
    }
  });

  if (AppState.currentState === "active") {
    run(cancelReminder);
    run(check);
    startTicking();
  }

  return {
    answer(stillTraining) {
      return run(async () => {
        const now = getCurrentStoredTimestampSeconds();
        const workout = await findWorkout(now);

        if (!workout) {
          publish(NONE);
          return;
        }

        const record = checkInRecordFor(await readRecord(), workout);

        if (stillTraining) {
          await writeRecord(markCheckInAnswered(record, { workout, nowSeconds: now }));
          publish(NONE);
          return;
        }

        await end(workout, record, checkInEndClock(record, getWorkoutClockSeconds(workout, now)));
      });
    },
    acknowledge() {
      if (shown.status === "ended") {
        publish(NONE);
      }
    },
    stop() {
      stopped = true;
      stopTicking();
      appStateSubscription.remove();
      unsubscribeData();
    },
  };
}

/**
 * Starts watching `db`'s workout in progress. `listener` hears what the
 * dialog should show:
 *   { status: "none" } | { status: "ask", workout, endsAt, hours, record }
 *   { status: "ended", workout, elapsedTime, record }
 * Returns the function that stops it.
 */
export function startWorkoutCheckIn(db, listener) {
  controller?.stop();
  controller = createController(db, listener);

  const own = controller;

  return () => {
    own.stop();

    if (controller === own) {
      controller = null;
    }
  };
}

/** The dialog's answer: true is "Yes, still training", false ends it. */
export function answerWorkoutCheckIn(stillTraining) {
  return controller?.answer(Boolean(stillTraining)) ?? Promise.resolve();
}

/** The "ended" message has been read. */
export function acknowledgeWorkoutCheckIn() {
  controller?.acknowledge();
}
