// Home's layout on this phone, one for each account (docs/HOME-WIDGETS.md). The
// format is Utils/homeLayout.js.
//
// The account's id is in the key: logging out leaves the layout for next time,
// another account on the same phone has its own, and only deleting the account
// removes it.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { LAYOUT_VERSION, pickedStart, readLayout, startLayout } from "@utils/homeLayout";

const layoutKey = (userId) => `fitven.home.layout.${userId ?? "anonymous"}`;
// Where this app keeps its own when a newer one has written the layout.
const ownKey = (userId) => `${layoutKey(userId)}.v${LAYOUT_VERSION}`;

// One write at a time for each account, in the order they were made.
const writes = new Map();
// The start layout somebody picked that the phone would not keep, by account. Home
// shows it for as long as the app is open, and every read of Home tries again.
const unkept = new Map();

function inTurn(userId, task) {
  const key = layoutKey(userId);
  const run = (writes.get(key) ?? Promise.resolve()).then(task);

  writes.set(key, run.catch(() => {}));
  return run;
}

async function readKept(userId) {
  const kept = readLayout(await AsyncStorage.getItem(layoutKey(userId)));

  return kept.status === "newer"
    ? { key: ownKey(userId), ...readLayout(await AsyncStorage.getItem(ownKey(userId))) }
    : { key: layoutKey(userId), ...kept };
}

/**
 * Picks the start layout of this name for the account. Home may be drawn when it has
 * answered, and shows that layout whatever the answer is. Never throws.
 *
 * -> "kept"    written down
 *    "already" the account has a layout of its own on this phone, which stays;
 *              `replace` is for when the person has chosen to lose it
 *    "memory"  the phone would not keep it: used now, and tried again
 */
export function chooseStartLayout(name, { userId = null, replace = false } = {}) {
  const key = layoutKey(userId);

  return inTurn(userId, async () => {
    try {
      const kept = await readKept(userId);

      if (kept.status === "ok" && !replace) {
        unkept.delete(key);
        return "already";
      }

      await AsyncStorage.setItem(kept.key, JSON.stringify(pickedStart(name)));
      unkept.delete(key);
      return "kept";
    } catch (error) {
      console.warn("Could not keep the start layout:", error);
      unkept.set(key, { name, replace });
      return "memory";
    }
  });
}

/**
 * The layout to draw on a page this wide: the kept one, the start layout somebody
 * picked, or the default one when nothing (readable) is kept. Never throws. The
 * default is not written down, and a picked one only by name: somebody who never
 * changed Home gets a better one the day it changes.
 */
export async function loadHomeLayout({ userId = null, width }) {
  const waiting = unkept.get(layoutKey(userId));

  if (waiting) {
    const answer = await chooseStartLayout(waiting.name, { userId, replace: waiting.replace });

    if (answer === "memory") {
      return startLayout(width, waiting.name);
    }
  }

  try {
    const { status, layout, start } = await inTurn(userId, () => readKept(userId));

    if (status === "ok") {
      return layout;
    }

    if (status === "start") {
      return startLayout(width, start);
    }
  } catch (error) {
    console.warn("Could not read Home's layout:", error);
  }

  return startLayout(width);
}

/** Keeps the layout. -> whether it was. Never throws. */
export async function saveHomeLayout(layout, { userId = null } = {}) {
  try {
    await inTurn(userId, async () => {
      const { key } = await readKept(userId);

      await AsyncStorage.setItem(key, JSON.stringify(layout));
      unkept.delete(layoutKey(userId));
    });
    return true;
  } catch (error) {
    console.warn("Could not keep Home's layout:", error);
    return false;
  }
}

/** Removes the layout of an account that has been deleted. */
export function deleteHomeLayout({ userId }) {
  unkept.delete(layoutKey(userId));
  return inTurn(userId, () => AsyncStorage.multiRemove([layoutKey(userId), ownKey(userId)]));
}
