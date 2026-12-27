// The new Home or the old one, for this account on this phone. The rules are in
// Utils/homeChoice.js.
//
// Home never waits for the server: it goes by the last answer this phone got,
// and a new one counts from the next start. It is decided once for each time the
// app runs, so Home does not change under somebody's hands.
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";

import { supabase } from "@database/supaBaseClient";
import { HOME_RELEASE, NEW_HOME, OLD_HOME, pickHome, readStarts, writeStarts } from "@utils/homeChoice";

const SETTING_TABLE = "app_setting";
const SETTING_KEY = "home";
const SERVER_STORAGE_KEY = "fitven.home.server";
const choiceKey = (userId) => `fitven.home.choice.${userId ?? "anonymous"}`;
const startsKey = (userId) => `fitven.home.starts.${userId ?? "anonymous"}`;
// The phone's storage answers in a few milliseconds. Without an answer after
// this, the old Home, rather than an empty screen.
const READ_TIMEOUT_MS = 2000;

// What was decided since the app started, by account.
const decided = new Map();
const deciding = new Map();
// What this run of the app wrote before it drew the new Home. One run is one start,
// however often it is drawn.
const startMarks = new Map();
// The accounts with that mark on the phone now.
const onTrial = new Set();

const keyOf = (userId) => userId ?? "anonymous";

/** The Home already decided, or null when decideHome has to be asked. To draw it: openHome. */
export function getDecidedHome({ userId = null } = {}, release = HOME_RELEASE) {
  // Off for everybody: nothing to read, so the old Home is drawn at once.
  if (release === "off") {
    return OLD_HOME;
  }

  return decided.get(keyOf(userId)) ?? null;
}

// The build too: a new build of the same version may be the one that fixes it.
const versionNow = () => `${Constants.nativeApplicationVersion} (${Constants.nativeBuildVersion})`;

async function decide(userId, release) {
  const [server, choice, storedStarts] = await Promise.all([
    AsyncStorage.getItem(SERVER_STORAGE_KEY),
    AsyncStorage.getItem(choiceKey(userId)),
    AsyncStorage.getItem(startsKey(userId)),
  ]);

  return pickHome({
    release,
    server,
    choice,
    unfinishedStarts: readStarts(storedStarts, versionNow()),
  });
}

async function markStart(userId) {
  const key = keyOf(userId);

  if (!startMarks.has(key)) {
    const before = readStarts(await AsyncStorage.getItem(startsKey(userId)), versionNow());

    startMarks.set(key, writeStarts(before + 1, versionNow()));
  }

  await AsyncStorage.setItem(startsKey(userId), startMarks.get(key));
}

/** The Home that can be drawn at once, or null when openHome has to be asked. */
export function getOpenHome({ userId = null } = {}, release = HOME_RELEASE) {
  const home = getDecidedHome({ userId }, release);

  return home === NEW_HOME && !onTrial.has(keyOf(userId)) ? null : home;
}

/**
 * Asked right before Home, or a picture of the new one, is drawn: which it is, and for
 * the new one the start is on trial from here. The mark is on the phone before this
 * answers, or a crash while drawing would leave no trace; when it cannot be written, or
 * not in time, it is the old Home. noteHomeFinished once it stands.
 */
export async function openHome({ userId = null } = {}, release = HOME_RELEASE) {
  const key = keyOf(userId);

  if ((await decideHome({ userId }, release)) !== NEW_HOME) {
    return OLD_HOME;
  }

  if (!onTrial.has(key)) {
    let timer = null;
    let isLate = false;
    const written = markStart(userId).then(
      () => {
        // Too late to be drawn: not a start that went wrong.
        if (isLate) {
          noteHomeFinished({ userId });
        }

        return true;
      },
      (error) => {
        console.warn("Could not note that Home opens:", error);
        return false;
      }
    );
    const tooSlow = new Promise((resolve) => {
      timer = setTimeout(() => {
        isLate = true;
        resolve(false);
      }, READ_TIMEOUT_MS);
    });
    const isMarked = await Promise.race([written, tooSlow]);

    clearTimeout(timer);

    if (!isMarked) {
      decided.set(key, OLD_HOME);
    } else if (decided.get(key) === NEW_HOME) {
      onTrial.add(key);
    }
  }

  // It may have failed, or a choice been made, meanwhile.
  return decided.get(key) ?? openHome({ userId }, release);
}

/**
 * Which Home this account has. Asking is not drawing it, so nothing is counted: a first
 * start that is closed on its first page has not failed. Never throws and never waits for the network. A phone whose
 * storage does not work gets the old one: it could not notice a crash.
 */
export function decideHome({ userId = null } = {}, release = HOME_RELEASE) {
  const key = keyOf(userId);
  const known = getDecidedHome({ userId }, release);

  if (known) {
    return Promise.resolve(known);
  }

  if (!deciding.has(key)) {
    let timer = null;
    const tooSlow = new Promise((resolve) => {
      timer = setTimeout(() => resolve(OLD_HOME), READ_TIMEOUT_MS);
    });
    const read = decide(userId, release).catch((error) => {
      console.warn("Could not read which Home to show:", error);
      return OLD_HOME;
    });

    const answer = Promise.race([read, tooSlow]).then((home) => {
      clearTimeout(timer);
      deciding.delete(key);

      // The new Home may have failed, or a choice been made, meanwhile.
      if (!decided.has(key)) {
        decided.set(key, home);
      }

      return decided.get(key);
    });

    deciding.set(key, answer);

    refreshServerHome();
  }

  return deciding.get(key);
}

/** The new Home has been drawn and is still standing: this start went well. */
export async function noteHomeFinished({ userId = null } = {}) {
  // Drawn again, after the picture in the first start, it is on trial again.
  onTrial.delete(keyOf(userId));

  try {
    await AsyncStorage.removeItem(startsKey(userId));
  } catch (error) {
    console.warn("Could not note that Home opened:", error);
  }
}

/**
 * The new Home failed while it was drawn: the old one until the app starts
 * again. The start counts as unfinished, also when it had been noted as finished
 * a while ago, so a second one in a row counts.
 */
export async function noteHomeFailed({ userId = null } = {}) {
  const mark = startMarks.get(keyOf(userId));

  decided.set(keyOf(userId), OLD_HOME);

  try {
    if (mark) {
      await AsyncStorage.setItem(startsKey(userId), mark);
    }
  } catch (error) {
    console.warn("Could not note that Home failed:", error);
  }
}

/** "new", "old" or null for no choice. */
export async function getHomeChoice({ userId = null } = {}) {
  try {
    const choice = await AsyncStorage.getItem(choiceKey(userId));

    return choice === NEW_HOME || choice === OLD_HOME ? choice : null;
  } catch {
    return null;
  }
}

/**
 * Keeps somebody's own choice and answers which Home that gives now. Choosing the
 * new one is also trying it again after it was given up on.
 */
export async function setHomeChoice(choice, { userId = null } = {}, release = HOME_RELEASE) {
  if (choice === NEW_HOME || choice === OLD_HOME) {
    await AsyncStorage.setItem(choiceKey(userId), choice);
  } else {
    await AsyncStorage.removeItem(choiceKey(userId));
  }

  if (choice === NEW_HOME) {
    await AsyncStorage.removeItem(startsKey(userId));
    startMarks.delete(keyOf(userId));
    onTrial.delete(keyOf(userId));
  }

  decided.delete(keyOf(userId));
  return decideHome({ userId }, release);
}

/**
 * Asks the server which Home it says, for the next start. The table is
 * supabase/migrations/20261228090000_app-setting.sql; until that has been run, and
 * whenever the answer does not come, the last known one stands.
 */
export async function refreshServerHome() {
  try {
    const { data, error } = await supabase
      .from(SETTING_TABLE)
      .select("value")
      .eq("key", SETTING_KEY)
      .maybeSingle();

    if (error) {
      return;
    }

    if (data?.value === NEW_HOME || data?.value === OLD_HOME) {
      await AsyncStorage.setItem(SERVER_STORAGE_KEY, data.value);
    } else {
      await AsyncStorage.removeItem(SERVER_STORAGE_KEY);
    }
  } catch {
    // Offline, most often. The last answer stands.
  }
}

/** Removes what is kept for an account that has been deleted. */
export async function forgetHomeChoice({ userId }) {
  decided.delete(keyOf(userId));
  await AsyncStorage.multiRemove([choiceKey(userId), startsKey(userId)]);
}
