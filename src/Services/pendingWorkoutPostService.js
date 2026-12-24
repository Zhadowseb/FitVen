// Workout posts on their way out. A post is written to the phone before
// anything is sent, with what it needs - the note, the route choice, which
// workout, and what the post says about it - and leaves the list only when it
// is out, cancelled or dismissed. So closing the app, or losing the network,
// pauses it: Sync/WorkoutPostSync.js goes on with the list when the app opens
// and when it comes back to the front, and a timer tries again while it is
// open. The rules are in Utils/workoutPostQueue.js.
//
// An entry belongs to the account that made it (its database, and then its
// user id), and stays untouched while another account is signed in.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { getCurrentUserId } from "@database/supaBaseClient";
import { workoutRepository } from "@repository";
import {
  clearWorkoutPostStatus,
  getWorkoutPostStatus,
  setWorkoutPostStatus,
  updateWorkoutPostStatus,
} from "@utils/workoutPostEvents";
import {
  FAILED,
  MAX_POST_ATTEMPTS,
  WAITING,
  createPostId,
  createQueuedPost,
  databaseKeyOf,
  entryFromOlderApp,
  pickQueuedWorkout,
  postErrorKind,
  postErrorText,
  retryDelayMs,
  statusForEntries,
} from "@utils/workoutPostQueue";

const STORAGE_KEY = "fitven.workoutPostQueue";
// One post, kept by apps up to 2.17.11.
const OLDER_STORAGE_KEY = "fitven.pendingWorkoutPost";
// How long "posted" stays on Home before the bar goes by itself.
const POSTED_STATUS_MS = 3500;

let entries = [];
let loading = null;
let writing = Promise.resolve();
// The account whose posts are being sent: { db, database, send, remove }.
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

async function sendEntry(sender, entry) {
  const isStillWanted = () =>
    entries.includes(entry) && !entry.cancelled && account?.database === entry.database;

  await prepare(sender.db, entry);

  const result = await sender.send(sender.db, await findWorkoutId(sender.db, entry), {
    source: "manual",
    note: entry.note,
    shareRoute: entry.shareRoute,
    queued: {
      id: entry.id,
      userId: entry.userId,
      syncId: entry.syncId,
      queuedAt: entry.queuedAt,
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
    },
  });

  // A post the person has deleted in the meantime is not put back.
  if (result?.skipped && result.reason !== "deleted_since") {
    throw reasonError(result.reason);
  }

  return !result?.skipped;
}

/** One try at one entry. True when it has to be tried again later. */
async function handleEntry(sender, entry) {
  const isTakingBack = entry.cancelled;

  try {
    if (isTakingBack) {
      const result = await sender.remove({ userId: entry.userId, clientPostId: entry.id });

      if (result?.skipped) {
        throw reasonError(result.reason);
      }

      await drop(entry);

      return false;
    }

    const isOut = await sendEntry(sender, entry);

    // Cancelled while the request was on its way: the next round takes it back.
    if (entry.cancelled) {
      drainAgain = true;

      return false;
    }

    // Dropped or replaced meanwhile: not this entry's status to show.
    if (entries.includes(entry)) {
      await drop(entry);

      if (isOut) {
        showPosted(entry);
      }
    }

    return false;
  } catch (error) {
    // The account was switched under it: whatever went wrong says nothing
    // about the post, which waits for its own account.
    if (account?.database !== entry.database || !entries.includes(entry)) {
      return false;
    }

    if (entry.cancelled && !isTakingBack) {
      if (entry.mayBeOut) {
        drainAgain = true;
      } else {
        await drop(entry);
      }

      return false;
    }

    const kind = postErrorKind(error);

    if (kind === "wait") {
      return true;
    }

    entry.attempts += 1;

    if (kind === "retry" && entry.attempts < MAX_POST_ATTEMPTS) {
      await save();

      return true;
    }

    if (isTakingBack) {
      console.warn("Could not take back a cancelled workout post:", error);
      await drop(entry);

      return false;
    }

    console.error("Could not post the workout summary:", error);
    entry.state = FAILED;
    entry.error = postErrorText(error);
    await save();

    return false;
  }
}

async function drainOnce() {
  const sender = account;
  let hasWaiting = false;

  if (!sender) {
    return;
  }

  // Oldest first, one at a time.
  for (const entry of entriesOf(sender.database)) {
    if (account !== sender) {
      drainAgain = true;
      break;
    }

    if (entries.includes(entry) && (entry.state === WAITING || entry.cancelled)) {
      hasWaiting = (await handleEntry(sender, entry)) || hasWaiting;
      showStatus();
    }
  }

  clearTimeout(retryTimer);
  retryTimer = null;
  failedRounds = hasWaiting ? failedRounds + 1 : 0;

  if (hasWaiting && account === sender) {
    retryTimer = setTimeout(drain, retryDelayMs(failedRounds));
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

function adoptAccount(db, { send, remove }) {
  const database = databaseKeyOf(db?.databasePath);

  if (account?.db !== db) {
    account = { db, database, send, remove };
  }

  return database;
}

/* ------------------------------------------------------ what is called -- */

/**
 * Puts a post in the list and sends it, without anybody waiting. `send` and
 * `remove` are the workout service's. Returns the entry's id.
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

/** "Try again" on the failed post Home shows. */
export function retryWorkoutPost(db, sender) {
  const entry = entries.find(
    ({ id, state }) => id === getWorkoutPostStatus()?.id && state === FAILED
  );

  if (!entry) {
    return null;
  }

  adoptAccount(db, sender);
  entry.state = WAITING;
  entry.error = null;
  entry.attempts = 0;
  showStatus();
  void save().then(drain);

  return entry.id;
}

/**
 * Cancels the post Home shows, waiting or failed. One that may already be out
 * (the answer never came) is taken back as soon as the cloud can be reached.
 */
export function cancelWorkoutPost() {
  const shown = getWorkoutPostStatus();
  const entry = entries.find(({ id }) => id === shown?.id);

  clearWorkoutPostStatus();

  if (!entry) {
    // Not in the list yet: it is on its way there (queueWorkoutPost).
    void load().then(() => {
      const late = entries.find(({ id }) => id === shown?.id);

      return late ? cancelEntry(late) : null;
    });

    return;
  }

  void cancelEntry(entry);
}

async function cancelEntry(entry) {
  entry.cancelled = true;
  entry.attempts = 0;
  // Nobody will read them again.
  entry.note = null;
  entry.snapshot = null;

  if (!entry.mayBeOut) {
    entries = entries.filter((other) => other !== entry);
  }

  showStatus();
  await save();

  if (entry.mayBeOut) {
    await drain();
  }
}

/** Everything kept for a deleted account, by the name of its database. */
export async function forgetWorkoutPosts(database) {
  await load();
  entries = entries.filter((entry) => entry.database !== database);
  await save();
}
