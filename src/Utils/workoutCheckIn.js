// A workout left running by mistake. Once a workout's clock has run for six
// hours, the app asks "Are you still training?". "Yes" asks again six hours
// later. "No", or no answer within half an hour of the question being shown,
// ends the workout - and its time is set to where its clock stood the last
// time the app was open, since that is the last moment anybody saw it going.
//
// The half hour counts from when the question is on screen, not from the six
// hours: the app cannot end anything while it is closed, and a real seven-hour
// walk with the phone in a pocket must not be cut short the next time it is
// opened without being asked. The reminder that goes off at six hours while
// the app is away (workoutCheckInService) only brings the question up.
//
// It is the clock that counts, running or not: a clock that stopped past the
// six hours is asked about too. Nobody has to have stopped it - a walk whose
// clock was running when the app was closed comes back paused when it is
// opened again, with the whole night banked (walkTrackerService.openWalk).
// A clock stopped before the six hours is left alone; nothing is asked, and
// no reminder is left for it.
//
// Pure: the service reads the workout and the stored record, passes the time
// in, and writes back what these return.
import { getWorkoutClockSeconds, isWorkoutClockRunning } from "./workoutClock";
import { normalizeStoredTimestampSeconds } from "./timeUtils";

export const CHECK_IN_AFTER_SECONDS = 6 * 60 * 60;
export const CHECK_IN_ANSWER_SECONDS = 30 * 60;

// Whole seconds, or null for nothing - Number(null) is 0, which would read
// "never asked" as asked in 1970.
function toSeconds(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const number = Math.trunc(Number(value));

  return Number.isFinite(number) && number >= 0 ? number : null;
}

/**
 * The stored record if it is this workout's, or a fresh one. A workout is
 * known by its id and its first start: ids are per account, and one phone can
 * hold more than one.
 */
export function checkInRecordFor(stored, workout) {
  const workoutId = Number(workout?.workout_id);
  const startedAt = normalizeStoredTimestampSeconds(workout?.original_start_time);

  if (
    stored &&
    Number(stored.workoutId) === workoutId &&
    toSeconds(stored.startedAt) === startedAt
  ) {
    return {
      workoutId,
      startedAt,
      lastSeenClock: toSeconds(stored.lastSeenClock),
      askAtClock: toSeconds(stored.askAtClock) ?? CHECK_IN_AFTER_SECONDS,
      promptedAt: toSeconds(stored.promptedAt),
    };
  }

  return {
    workoutId,
    startedAt,
    lastSeenClock: null,
    askAtClock: CHECK_IN_AFTER_SECONDS,
    promptedAt: null,
  };
}

/**
 * The seconds the workout ends with when it is ended for being left running:
 * its clock the last time the app was open. Never past the moment the
 * question was due. Never seen at all - started on an older version - is the
 * moment the question was due.
 */
export function checkInEndClock(record, clock) {
  const askAt = toSeconds(record?.askAtClock) ?? CHECK_IN_AFTER_SECONDS;
  const seen = toSeconds(record?.lastSeenClock);
  const now = toSeconds(clock) ?? 0;

  return Math.min(seen ?? askAt, askAt, now);
}

/**
 * What the question and the message after say about the time the workout ends
 * with, as keys under workout.checkIn. "As it was when you last had the app
 * open" is only true when the app was seen open while the workout ran; without
 * that the time is the limit itself, `limit` in whole hours.
 */
export function checkInWords(record, clock) {
  const endClock = checkInEndClock(record, clock);

  return toSeconds(record?.lastSeenClock) === null
    ? { messageKey: "messageNotSeen", endedKey: "endedNotSeen", limit: checkInHours(endClock), endClock }
    : { messageKey: "message", endedKey: "ended", limit: null, endClock };
}

/** How many hours the question says the workout has run: whole hours. */
export function checkInHours(clock) {
  return Math.floor((toSeconds(clock) ?? 0) / 3600);
}

/** `seconds` as a length in hours and whole minutes, for the dialog's words. */
export function checkInLength(seconds) {
  const minutes = Math.floor((toSeconds(seconds) ?? 0) / 60);

  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 };
}

/**
 * Where `workout` stands at `nowSeconds`:
 *   { status: "none", askInSeconds }            not six hours yet; `askInSeconds`
 *                                               while the clock runs, else null
 *   { status: "ask", endsInSeconds }            the question, and how long is left
 *   { status: "end", endClock }                 not answered in time: end it
 */
export function checkInStatus({ workout, record, nowSeconds }) {
  if (!workout || Number(workout.done) === 1) {
    return { status: "none", askInSeconds: null };
  }

  const now = Math.trunc(Number(nowSeconds) || 0);
  const clock = getWorkoutClockSeconds(workout, now);
  const askAt = toSeconds(record?.askAtClock) ?? CHECK_IN_AFTER_SECONDS;

  if (clock < askAt) {
    return { status: "none", askInSeconds: isWorkoutClockRunning(workout) ? askAt - clock : null };
  }

  const promptedAt = toSeconds(record?.promptedAt);

  if (promptedAt !== null && now - promptedAt >= CHECK_IN_ANSWER_SECONDS) {
    return { status: "end", endClock: checkInEndClock(record, clock) };
  }

  return {
    status: "ask",
    endsInSeconds: promptedAt === null ? CHECK_IN_ANSWER_SECONDS : CHECK_IN_ANSWER_SECONDS - (now - promptedAt),
  };
}

/**
 * The app is open, with `workout` in progress: it has been seen. Nothing
 * changes once the question is due - opening the app to find the question is
 * not being seen training, or the time it ends with would be now.
 */
export function markCheckInSeen(record, { workout, nowSeconds }) {
  if (!workout || Number(workout.done) === 1) {
    return record;
  }

  const clock = getWorkoutClockSeconds(workout, nowSeconds);

  if (clock >= record.askAtClock) {
    return record;
  }

  return { ...record, lastSeenClock: clock };
}

/** The question is on screen: the half hour starts, once. */
export function markCheckInPrompted(record, { nowSeconds }) {
  if (record.promptedAt !== null) {
    return record;
  }

  return { ...record, promptedAt: Math.trunc(Number(nowSeconds) || 0) };
}

/** "Yes, still training": asked again six hours on, and seen now. */
export function markCheckInAnswered(record, { workout, nowSeconds }) {
  const clock = getWorkoutClockSeconds(workout, nowSeconds);

  return {
    ...record,
    lastSeenClock: clock,
    askAtClock: Math.max(record.askAtClock, clock + CHECK_IN_AFTER_SECONDS),
    promptedAt: null,
  };
}

/**
 * When the question falls due, in Unix seconds, for the reminder: while the
 * clock runs, `askInSeconds` from now. Null when it does not run.
 */
export function checkInDueAt({ workout, record, nowSeconds }) {
  const shown = checkInStatus({ workout, record, nowSeconds });

  if (shown.status !== "none" || shown.askInSeconds === null) {
    return null;
  }

  return Math.trunc(Number(nowSeconds) || 0) + shown.askInSeconds;
}
