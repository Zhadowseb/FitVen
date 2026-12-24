// Workout posts on their way out. A post is written to the phone before
// anything is sent, with what it needs - the note, the route choice, which
// workout, and what the post says about it - and leaves the list only when it
// has been read back from the cloud, when it turns out the person has deleted
// it, or when it can never be posted and they have closed the bar that says so.
// Until then it is tried again, without asking and without a last time:
// Sync/WorkoutPostSync.js goes on with the list when the app opens and when it
// comes back to the front, and a timer and the connection coming back
// (Utils/connectionEvents.js) do it while it is open. The rules are in
// Utils/workoutPostQueue.js.
//
// An entry belongs to the account that made it (its database, and then its
// user id), and stays untouched while another account is signed in.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { getCurrentUserId } from "@database/supaBaseClient";
import { workoutRepository } from "@repository";
import { subscribeConnectionBack } from "@utils/connectionEvents";
import {
  clearWorkoutPostStatus,
  getWorkoutPostStatus,
  setWorkoutPostStatus,
  updateWorkoutPostStatus,
} from "@utils/workoutPostEvents";
import {
  FAILED,
  WAITING,
  createPostId,
  createQueuedPost,
  databaseKeyOf,
  entryFromOlderApp,
  pickQueuedWorkout,
  postErrorCode,
  postErrorKind,
  retryDelayMs,
  statusForEntries,
} from "@utils/workoutPostQueue";

const STORAGE_KEY = "fitven.workoutPostQueue";
// One post, kept by apps up to 2.17.11.
const OLDER_STORAGE_KEY = "fitven.pendingWorkoutPost";
// How long "posted" stays on Home before the bar goes by itself.
const POSTED_STATUS_MS = 3500;
// From the connection coming back to the next try. It can come and go.
const CONNECTION_BACK_MS = 2000;

let entries = [];
let loading = null;
let writing = Promise.resolve();
// The account whose posts are being sent: { db, database, send, readBack }.
let account = null;
let draining = null;
let drainAgain = false;
let retryTimer = null;
let failedRounds = 0;

/* ------------------------------------------------------------ storage -- */

async function readStoredEntries() {
  try {
    const stored = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) ?? "[]");

    if (Array.isArray(stored)) {
      entries = [...stored, ...entries];
    }
  } catch (error) {
    console.warn("Could not read the workout posts that wait:", error);
  }

  try {
    const older = await AsyncStorage.getItem(OLDER_STORAGE_KEY);

    if (older === null) {
      return;
    }

    const entry = entryFromOlderApp(JSON.parse(older), { id: createPostId(), queuedAt: null });

    if (entry && !entries.some((other) => isSameWorkout(other, entry))) {
      entries.push(entry);
      await save();
    }

    await AsyncStorage.removeItem(OLDER_STORAGE_KEY);
  } catch (error) {
    console.warn("Could not take over the workout post an older app kept:", error);
  }
}

function load() {
  loading = loading ?? readStoredEntries();

  return loading;
}

// One write at a time, each with the list as it is by then.
function save() {
  writing = writing
    .then(() =>
      entries.length > 0
        ? AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(entries))
        : AsyncStorage.removeItem(STORAGE_KEY)
    )
    .catch((error) => {
      console.warn("Could not keep the workout posts that wait:", error);
    });

  return writing;
}

function isSameWorkout(entry, other) {
  return entry.database === other.database && Number(entry.workoutId) === Number(other.workoutId);
}

function drop(entry) {
  entries = entries.filter((other) => other !== entry);

  return save();
}

function entriesOf(database) {
  return entries.filter((entry) => entry.database === database);
}

/* ------------------------------------------------------------- status -- */

function showStatus() {
  if (!account) {
    return;
  }

  const next = statusForEntries(entriesOf(account.database));

  // "posted" keeps its moment, unless another post is on its way.
  if (getWorkoutPostStatus()?.state === "posted" && next?.state !== "posting") {
    return;
  }

  setWorkoutPostStatus(next);
}

function showPosted(entry) {
  if (account?.database !== entry.database) {
    return;
  }

  setWorkoutPostStatus({ id: entry.id, workoutId: entry.workoutId, state: "posting", error: null });
  updateWorkoutPostStatus(entry.id, { state: "posted" });
  setTimeout(() => {
    if (getWorkoutPostStatus()?.id === entry.id) {
      clearWorkoutPostStatus(entry.id);
      showStatus();
    }
  }, POSTED_STATUS_MS);
}

/* ------------------------------------------------------------ sending -- */

function reasonError(reason) {
  const error = new Error(reason);

  error.reason = reason;

  return error;
}

// Whose post it is, which workout, and what the post says about it - read once,
// as soon as the post is made, and kept with it. Local reads only.
async function prepare(db, entry) {
  if (entry.prepared) {
    return;
  }

  const { getDatabaseNameForUserId } = await import("../Database/localDatabase");
  const userId = await getCurrentUserId();

  if (!userId || getDatabaseNameForUserId(userId) !== entry.database) {
    throw reasonError(userId ? "other_account" : "signed_out");
  }

  const workout = await workoutRepository.getWorkoutIdentity(db, { workoutId: entry.workoutId });

  if (!workout) {
    throw reasonError("workout_missing");
  }

  const socialPostService = await import("./socialPostService");

  entry.snapshot = await socialPostService.buildWorkoutPostSnapshot(db, {
    workoutId: entry.workoutId,
    shareRoute: entry.shareRoute,
    user: { id: userId },
  });
  entry.syncId = await workoutRepository.ensureWorkoutSyncId(db, entry.workoutId);
  entry.startedAt = workout.original_start_time ?? null;
  entry.workoutType = workout.workout_type ?? null;
  entry.userId = userId;
  entry.prepared = true;
  await save();
}

async function findWorkoutId(db, entry) {
  const [bySyncId, byWorkoutId] = await Promise.all([
    entry.syncId ? workoutRepository.getWorkoutIdentity(db, { syncId: entry.syncId }) : null,
    workoutRepository.getWorkoutIdentity(db, { workoutId: entry.workoutId }),
  ]);
  const workout = pickQueuedWorkout(entry, { bySyncId, byWorkoutId });

  if (!workout) {
    throw reasonError("workout_missing");
  }

  return workout.workout_id;
}

// What reading the post back came to. True when it is done with.
async function settleReadBack(entry, result) {
  if (result?.skipped) {
    throw reasonError(result.reason);
  }

  switch (result?.state) {
    case "ok":
      await finish(entry, { isOut: true });

      return true;
    case "deleted":
      await finish(entry, { isOut: false });

      return true;
    case "mixed_up":
      throw reasonError("another_workouts_post");
    case "missing":
      // The cloud had it, so somebody has taken it away since, and that is the
      // person's own doing. Without its answer it never got there.
      if (entry.written) {
        await finish(entry, { isOut: false });

        return true;
      }

      return false;
    default:
      entry.written = false;
      entry.rewrite = true;
      await save();

      return false;
  }
}

async function finish(entry, { isOut }) {
  // Dropped or replaced meanwhile: not this entry's status to show.
  if (!entries.includes(entry)) {
    return;
  }

  await drop(entry);

  if (isOut) {
    showPosted(entry);
  }
}

async function sendEntry(sender, entry) {
  const isStillWanted = () => entries.includes(entry) && account?.database === entry.database;

  await prepare(sender.db, entry);

  const post = {
    id: entry.id,
    userId: entry.userId,
    syncId: entry.syncId,
    hasNote: Boolean(String(entry.note ?? "").trim()),
  };

  // It may be out already. That is asked first, before anything about the
  // workout: a post that is out is out, whatever has become of the workout.
  if (entry.mayBeOut && (await settleReadBack(entry, await sender.readBack(post)))) {
    return;
  }

  const result = await sender.send(sender.db, await findWorkoutId(sender.db, entry), {
    source: "manual",
    note: entry.note,
    shareRoute: entry.shareRoute,
    queued: {
      ...post,
      queuedAt: entry.queuedAt,
      rewrite: entry.rewrite,
      snapshot: entry.snapshot,
      // Asked just before the post is written. From here on it may be out,
      // and the phone has to know that even if the answer never arrives.
      beforeWrite: async () => {
        if (!isStillWanted()) {
          return false;
        }

        entry.mayBeOut = true;
        await save();

        return isStillWanted();
      },
      afterWrite: async () => {
        entry.mayBeOut = true;
        entry.written = true;
        entry.rewrite = false;
        await save();
      },
    },
  });

  // A post the person has deleted in the meantime is not put back.
  if (result?.skipped && result.reason === "deleted_since") {
    await finish(entry, { isOut: false });

    return;
  }

  if (!(await settleReadBack(entry, result))) {
    throw reasonError("not_as_sent");
  }
}

/** One try at one entry: null when it is settled, or why it has to wait. */
async function handleEntry(sender, entry) {
  try {
    await sendEntry(sender, entry);

    return null;
  } catch (error) {
    // The account was switched under it: whatever went wrong says nothing
    // about the post, which waits for its own account.
    if (account?.database !== entry.database || !entries.includes(entry)) {
      return null;
    }

    const kind = postErrorKind(error);

    if (kind !== "final") {
      if (kind === "retry") {
        console.warn("A workout post did not get through; it is tried again:", error);
      }

      return kind;
    }

    console.error("Could not post the workout summary:", error);
    entry.state = FAILED;
    entry.error = postErrorCode(error);
    await save();

    return null;
  }
}

async function drainOnce() {
  const sender = account;
  const waitingFor = [];

  if (!sender) {
    return;
  }

  // Oldest first, one at a time.
  for (const entry of entriesOf(sender.database)) {
    if (account !== sender) {
      drainAgain = true;
      break;
    }

    if (entries.includes(entry) && entry.state === WAITING) {
      const reason = await handleEntry(sender, entry);

      if (reason) {
        waitingFor.push(reason);
      }

      showStatus();
    }
  }

  clearTimeout(retryTimer);
  retryTimer = null;
  failedRounds = waitingFor.length > 0 ? failedRounds + 1 : 0;

  if (waitingFor.length > 0 && account === sender) {
    const cloudFailed = waitingFor.every((reason) => reason === "retry");

    retryTimer = setTimeout(drain, retryDelayMs(failedRounds, { cloudFailed }));
  }
}

function drain() {
  if (draining) {
    drainAgain = true;

    return draining;
  }

  draining = (async () => {
    try {
      await load();

      do {
        drainAgain = false;
        await drainOnce();
      } while (drainAgain);
    } catch (error) {
      console.warn("Could not go on with the workout posts that wait:", error);
    } finally {
      draining = null;
    }
  })();

  return draining;
}

// Only when something is waiting for its next try, which is then brought
// forward. A round that is running already has the connection.
subscribeConnectionBack(() => {
  if (retryTimer !== null && !draining) {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(drain, CONNECTION_BACK_MS);
  }
});

function adoptAccount(db, { send, readBack }) {
  const database = databaseKeyOf(db?.databasePath);

  if (account?.db !== db) {
    account = { db, database, send, readBack };
  }

  return database;
}

/* ------------------------------------------------------ what is called -- */

/**
 * Puts a post in the list and sends it, without anybody waiting. `send` and
 * `readBack` are the workout service's. Returns the entry's id.
 */
export function queueWorkoutPost(db, { workoutId, note = null, shareRoute = null }, sender) {
  const entry = createQueuedPost({
    id: createPostId(),
    database: adoptAccount(db, sender),
    workoutId,
    note,
    shareRoute,
    queuedAt: Date.now(),
  });

  setWorkoutPostStatus({ id: entry.id, workoutId, state: "posting", error: null });
  failedRounds = 0;

  void (async () => {
    await load();
    // The same workout posted again replaces what waited for it: there is one
    // post per workout.
    entries = [...entries.filter((other) => !isSameWorkout(other, entry)), entry];
    await save();

    // Before anything ahead of it in the list is sent, so that it says what
    // the workout was when Post was tapped. What goes wrong here comes back,
    // and is dealt with, when it is sent.
    await prepare(db, entry).catch(() => {});
    await drain();
  })();

  return entry.id;
}

/** Goes on with what waits for the account whose database this is. */
export function resumeWorkoutPosts(db, sender) {
  adoptAccount(db, sender);
  failedRounds = 0;

  return load().then(() => {
    showStatus();

    return drain();
  });
}

/** The account is gone from the screen (signed out, switched). Its posts stay. */
export function pauseWorkoutPosts(db) {
  if (account?.db === db) {
    account = null;
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

/**
 * Closes the bar on the post Home shows, and lets go of it. Only one that can
 * never be posted: a post on its way is not stopped from here.
 */
export function dismissWorkoutPost() {
  const entry = entries.find(({ id }) => id === getWorkoutPostStatus()?.id);

  if (entry?.state === FAILED) {
    void drop(entry);
    showStatus();
  }
}

/** The person has deleted this post in the feed; it is not to be sent again. */
export async function forgetWorkoutPost(id) {
  await load();

  const entry = entries.find((other) => other.id === id);

  if (entry) {
    await drop(entry);
    showStatus();
  }
}

/** Everything kept for a deleted account, by the name of its database. */
export async function forgetWorkoutPosts(database) {
  await load();
  entries = entries.filter((entry) => entry.database !== database);
  await save();
}
