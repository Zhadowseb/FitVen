// The rules for workout posts that wait on the phone until they are out:
// what an entry looks like, what an error means for it, when it is tried
// again, and what the bar on Home says. Pure, so they can be tested;
// Services/pendingWorkoutPostService.js keeps the list and sends the posts.

export const WAITING = "waiting";
export const FAILED = "failed";

// How many times a post is tried when the cloud answers with something that
// may pass (a 500, a task that ran out of time). A missing network is not
// counted: it is waited out, however long it takes.
export const MAX_POST_ATTEMPTS = 5;

const RETRY_DELAYS_MS = [15000, 30000, 60000, 120000];

/** How long until the waiting posts are tried again while the app is open. */
export function retryDelayMs(failedRounds) {
  const index = Math.max(0, Math.min(RETRY_DELAYS_MS.length, failedRounds) - 1);

  return RETRY_DELAYS_MS[index];
}

/**
 * The account a database belongs to, as an entry stores it: the file's name.
 * Not its path, which on iOS changes with every update of the app.
 */
export function databaseKeyOf(databasePath) {
  if (typeof databasePath !== "string") {
    return null;
  }

  return databasePath.split(/[\\/]/).pop() || null;
}

/**
 * An id for a waiting post. It is only ever compared with the same person's
 * posts, so the time and a random number are enough to tell them apart.
 */
export function createPostId() {
  const random = () => Math.random().toString(36).slice(2, 10);

  return `${Date.now().toString(36)}-${random()}${random()}`;
}

export function createQueuedPost({ id, database, workoutId, note, shareRoute, queuedAt }) {
  return {
    // Travels in the post's payload (clientPostId), so a post that got out just
    // before the app was closed is recognised and not written again.
    id,
    database,
    userId: null,
    workoutId,
    note: note ?? null,
    shareRoute: shareRoute ?? null,
    queuedAt,
    state: WAITING,
    error: null,
    attempts: 0,
    // Filled in by the service: which workout it is, whatever its number, and
    // what the post says about it.
    prepared: false,
    syncId: null,
    startedAt: null,
    workoutType: null,
    snapshot: null,
    // True from just before the post is written: from then on it may be out.
    mayBeOut: false,
    cancelled: false,
  };
}

/* ------------------------------------------------------------- errors -- */

// Reasons and codes a wait does not change.
const FINAL_REASONS = new Set([
  "not_completed",
  "no_sets_logged",
  "nothing_recorded",
  "unsupported_workout_type",
  "workout_missing",
  "another_workouts_post",
]);
const WAIT_REASONS = new Set(["signed_out", "other_account", "stopped"]);
const NETWORK_ERROR =
  /network request failed|failed to fetch|networkerror|network error|timed out|internet connection|unable to resolve host/i;
// Postgres and PostgREST codes for trouble on the server's side: connection,
// resources, a statement cut off, a deadlock, an expired token.
const PASSING_CODE = /^(08|53|57|58|40|XX)|^PGRST(00\d|30\d)$/;
const CLOUD_CODE = /^([0-9A-Z]{5}|PGRST\d+)$/;

/**
 * What an error means for a waiting post:
 *   "wait"  - nothing is wrong with the post, there is just no way through now
 *   "retry" - the cloud failed in a way that may pass: a few more tries
 *   "final" - it was refused, and will be again
 */
export function postErrorKind(error) {
  const reason = error?.reason ?? null;

  if (WAIT_REASONS.has(reason)) {
    return "wait";
  }

  if (FINAL_REASONS.has(reason)) {
    return "final";
  }

  if (
    error?.name === "TimeoutError" ||
    error?.name === "AuthRetryableFetchError" ||
    NETWORK_ERROR.test(String(error?.message ?? ""))
  ) {
    return "wait";
  }

  const code = String(error?.code ?? "");

  return CLOUD_CODE.test(code) && !PASSING_CODE.test(code) ? "final" : "retry";
}

/** What a failed entry keeps to say why: a code the bar knows, or the message. */
export function postErrorText(error) {
  return error?.reason ?? error?.message ?? null;
}

/* ------------------------------------------------------------ workout -- */

/**
 * The workout an entry is about, from the rows the phone has now, or null.
 *
 * By sync id, which is one workout's and nobody else's. The local number is
 * only believed when the row under it is still the same workout: a sync can
 * give a row another sync id, and has been seen to put an old workout's
 * content in a new one's row. An entry from an app that did not keep the sync
 * id has only the number.
 */
export function pickQueuedWorkout(entry, { bySyncId = null, byWorkoutId = null } = {}) {
  if (bySyncId) {
    return bySyncId;
  }

  if (!byWorkoutId || !entry.syncId) {
    return byWorkoutId;
  }

  const sameWorkout =
    entry.startedAt !== null &&
    Number(byWorkoutId.original_start_time) === Number(entry.startedAt) &&
    byWorkoutId.workout_type === entry.workoutType;

  return sameWorkout ? byWorkoutId : null;
}

const DAY_MS = 86400000;

/**
 * Whether the post found under a workout's cloud id is an older workout's.
 *
 * A post is one per cloud workout, and sending another replaces it. That is
 * right for a workout posted again, and wrong when a new workout has been
 * given an old one's cloud row (a phone that numbers its workouts from 1
 * again): the old post would be lost. No workout is posted before it is done,
 * so a post more than a day older than both the workout's day and its start
 * is not its own.
 */
export function isAnotherWorkoutsPost(existingPost, { date, startedAtSeconds } = {}) {
  const postedAt = Date.parse(existingPost?.created_at ?? "");
  const day = localDayMs(date);

  if (!existingPost || existingPost.deleted_at || !Number.isFinite(postedAt) || day === null) {
    return false;
  }

  const startedAt = Number(startedAtSeconds) > 0 ? Number(startedAtSeconds) * 1000 : day;

  return postedAt < Math.min(day, startedAt) - DAY_MS;
}

// "YYYY-MM-DD" and the older "DD.MM.YYYY".
function localDayMs(date) {
  const text = String(date ?? "");
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  const dotted = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(text);
  const [year, month, day] = iso
    ? [iso[1], iso[2], iso[3]]
    : dotted
      ? [dotted[3], dotted[2], dotted[1]]
      : [];

  return year ? new Date(Number(year), Number(month) - 1, Number(day)).getTime() : null;
}

/**
 * What the cloud says about a waiting post before it is written:
 *   "out"     - it is this very post, sent just before the app was closed
 *   "deleted" - the person has deleted the workout's post since they sent this
 *   null      - go on
 */
export function settledInCloud(existingPost, { id, queuedAt } = {}) {
  if (!existingPost || !id) {
    return null;
  }

  if (existingPost.payload?.clientPostId === id) {
    return "out";
  }

  const deletedAt = Date.parse(existingPost.deleted_at ?? "");

  return Number.isFinite(deletedAt) && queuedAt && deletedAt > queuedAt ? "deleted" : null;
}

/* ------------------------------------------------- from an older app -- */

/**
 * The single post an app up to 2.17.11 kept (fitven.pendingWorkoutPost), as an
 * entry, or null. One that was cut off by the app closing, or by the network,
 * goes on by itself; one that failed keeps its reason and "Try again".
 */
export function entryFromOlderApp(record, { id, queuedAt }) {
  const workoutId = Number(record?.workoutId);
  const database = databaseKeyOf(record?.database);

  if (!database || !Number.isFinite(workoutId) || workoutId <= 0) {
    return null;
  }

  const entry = createQueuedPost({
    id,
    database,
    workoutId,
    note: record.note,
    shareRoute: record.shareRoute,
    queuedAt,
  });
  const wasCutOff =
    record.state !== "failed" ||
    !record.error ||
    record.error === "interrupted" ||
    record.error === "sync-timeout" ||
    NETWORK_ERROR.test(String(record.error));

  return wasCutOff ? entry : { ...entry, state: FAILED, error: record.error };
}

/* ------------------------------------------------------- what is shown -- */

/**
 * The status for the bar on Home (Utils/workoutPostEvents.js) from one
 * account's entries: the post on its way, or else one that failed, or null. A
 * post that only waits says "posting": nothing is asked of the person.
 */
export function statusForEntries(entries) {
  const visible = entries.filter((entry) => !entry.cancelled);
  const entry =
    visible.find(({ state }) => state === WAITING) ??
    visible.find(({ state }) => state === FAILED) ??
    null;

  return entry
    ? {
        id: entry.id,
        workoutId: entry.workoutId,
        state: entry.state === FAILED ? "failed" : "posting",
        error: entry.error,
      }
    : null;
}
