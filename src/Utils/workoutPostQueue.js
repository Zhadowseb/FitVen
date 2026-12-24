// The rules for workout posts that wait on the phone until they are out:
// what an entry looks like, what an error means for it, when it is tried
// again, and what the bar on Home says. Pure, so they can be tested;
// Services/pendingWorkoutPostService.js keeps the list and sends the posts.

export const WAITING = "waiting";
export const FAILED = "failed";

// Without a network, and when the cloud answers but fails. The second goes on
// growing: a fault on the server's side is not mended by asking often.
const NETWORK_DELAYS_MS = [15000, 30000, 60000, 120000];
const CLOUD_DELAYS_MS = [...NETWORK_DELAYS_MS, 300000, 900000];

/**
 * How long until the waiting posts are tried again while the app is open.
 * There is no last time: a post is tried until it is out.
 */
export function retryDelayMs(failedRounds, { cloudFailed = false } = {}) {
  const delays = cloudFailed ? CLOUD_DELAYS_MS : NETWORK_DELAYS_MS;

  return delays[Math.max(0, Math.min(delays.length, failedRounds) - 1)];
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
    // Filled in by the service: which workout it is, whatever its number, and
    // what the post says about it.
    prepared: false,
    syncId: null,
    startedAt: null,
    workoutType: null,
    snapshot: null,
    // True from just before the post is written: from then on it may be out.
    mayBeOut: false,
    // True once the cloud has said that it has the post. It then only has to be
    // read back; if it is gone by then, the person has deleted it.
    written: false,
    // True when it was read back without its text, and is to be written again.
    rewrite: false,
  };
}

/* ------------------------------------------------------------- errors -- */

// What no wait and no new try can change. Everything else is tried again.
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
// The cloud read the post and will not have it as it is: a value it cannot
// store (22), one that is missing (23502), or a rule on the content (23514,
// which is also the filter on words). Not 42501 or 23503: those are about the
// workout's row or the session, and come right when those do.
const REFUSED_CODE = /^(22[0-9A-Z]{3}|23502|23514)$/;

/**
 * What an error means for a waiting post:
 *   "wait"  - nothing is wrong with the post, there is just no way through now
 *   "retry" - the cloud failed: tried again, with longer and longer between
 *   "final" - it can never be posted
 */
export function postErrorKind(error) {
  const reason = error?.reason ?? null;

  if (WAIT_REASONS.has(reason)) {
    return "wait";
  }

  if (FINAL_REASONS.has(reason) || REFUSED_CODE.test(String(error?.code ?? ""))) {
    return "final";
  }

  return error?.name === "TimeoutError" ||
    error?.name === "AuthRetryableFetchError" ||
    NETWORK_ERROR.test(String(error?.message ?? ""))
    ? "wait"
    : "retry";
}

/** Why a post can never go out, as a code the bar on Home has words for. */
export function postErrorCode(error) {
  return FINAL_REASONS.has(error?.reason) ? error.reason : "refused";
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
export function settledInCloud(existingPost, { id, queuedAt, rewrite = false } = {}) {
  if (!existingPost || !id) {
    return null;
  }

  const deletedAt = Date.parse(existingPost.deleted_at ?? "");
  const isThisPost = existingPost.payload?.clientPostId === id;

  if (Number.isFinite(deletedAt)) {
    return isThisPost || (queuedAt && deletedAt > queuedAt) ? "deleted" : null;
  }

  return isThisPost && !rewrite ? "out" : null;
}

/**
 * What reading a post back says, given the row that carries its id (or null):
 *   "ok"       - it is there, for the right workout, with its text
 *   "missing"  - it is not there
 *   "deleted"  - it was, and has been deleted
 *   "mixed_up" - it hangs on another workout
 *   "no_text"  - the text it was sent with is not in it
 *
 * A post is written in one piece, so a row with this id has its numbers and its
 * route as they were sent. A text that differs is one the person has edited
 * since, and so is an empty one with a later updated_at. Asking for more than
 * the write puts there would have a good post written again and again.
 */
export function readBackPost(row, { syncId = null, cloudSyncId = null, hasNote = false } = {}) {
  if (!row) {
    return "missing";
  }

  if (row.deleted_at) {
    return "deleted";
  }

  if (syncId && cloudSyncId && syncId !== cloudSyncId) {
    return "mixed_up";
  }

  const isEdited = Date.parse(row.updated_at ?? "") > Date.parse(row.completed_at ?? "");

  return hasNote && !String(row.body ?? "").trim() && !isEdited ? "no_text" : "ok";
}

/* ------------------------------------------------- from an older app -- */

/**
 * The single post an app up to 2.17.11 kept (fitven.pendingWorkoutPost), as an
 * entry, or null. Also one that had failed there: that app gave up on things
 * that pass, and if this one cannot be posted, the next try says so.
 */
export function entryFromOlderApp(record, { id, queuedAt }) {
  const workoutId = Number(record?.workoutId);
  const database = databaseKeyOf(record?.database);

  if (!database || !Number.isFinite(workoutId) || workoutId <= 0) {
    return null;
  }

  return createQueuedPost({
    id,
    database,
    workoutId,
    note: record.note,
    shareRoute: record.shareRoute,
    queuedAt,
  });
}

/* ------------------------------------------------------- what is shown -- */

/**
 * The status for the bar on Home (Utils/workoutPostEvents.js) from one
 * account's entries: the post on its way, or else one that can never be posted,
 * or null. A post that waits says "posting": nothing is asked of the person.
 */
export function statusForEntries(entries) {
  const entry =
    entries.find(({ state }) => state === WAITING) ??
    entries.find(({ state }) => state === FAILED) ??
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
