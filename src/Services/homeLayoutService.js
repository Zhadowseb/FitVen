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
// What the phone would not keep, by account: the start layout somebody picked, or the
// layout they have changed since. Home shows it for as long as the app is open, and
// every read of Home tries again. The newest one only, so a choice is never written
// over a change.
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
 * Puts the start layout of this name on Home for the account: the whole layout, so
 * from here on it is the person's own. Home may be drawn when it has answered, and
 * shows that layout whatever the answer is. Never throws.
 *
 * -> "kept"    written down
 *    "already" the account has a layout on this phone that somebody has changed. It
 *              stays; `replace` is for when the person has chosen to lose it
 *    "memory"  the phone would not keep it: used now, and tried again
 */
export function chooseStartLayout(name, { userId = null, replace = false } = {}) {
  const key = layoutKey(userId);

  return inTurn(userId, async () => {
    try {
      const kept = await readKept(userId);

      if (kept.status === "ok" && !kept.layout.picked && !replace) {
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
 * Whether somebody has changed Home's layout for this account on this phone: then
 * chooseStartLayout answers "already". False when the phone cannot say. Changes
 * nothing, and never throws.
 */
export async function hasOwnLayout({ userId = null } = {}) {
  if (unkept.get(layoutKey(userId))?.layout) {
    return true;
  }

  try {
    const { status, layout } = await inTurn(userId, () => readKept(userId));

    return status === "ok" && !layout.picked;
  } catch {
    return false;
  }
}

/**
 * The layout to draw on a page this wide: the kept one, or the default start layout
 * when nothing (readable) is kept. Never throws. The default is not written down
 * before the first change, which writes all of it.
 */
export async function loadHomeLayout({ userId = null, width }) {
  const waiting = unkept.get(layoutKey(userId));

  if (waiting) {
    if (waiting.layout) {
      // Trying again is not another change.
      await keepChanged(waiting.layout, userId);
      return waiting.layout;
    }

    const answer = await chooseStartLayout(waiting.name, { userId, replace: waiting.replace });

    if (answer === "memory") {
      return startLayout(width, waiting.name);
    }
  }

  try {
    const { status, layout } = await inTurn(userId, () => readKept(userId));

    if (status === "ok") {
      return layout;
    }
  } catch (error) {
    console.warn("Could not read Home's layout:", error);
  }

  return startLayout(width);
}

/**
 * Keeps the layout, which somebody has now changed, and when. -> whether it was. Never
 * throws. Only for a change somebody made: `changedAt` is what tells two phones apart.
 */
export function saveHomeLayout(layout, { userId = null } = {}) {
  const { picked: _picked, ...own } = layout;

  return keepChanged({ ...own, changedAt: Date.now() }, userId);
}

async function keepChanged(own, userId) {
  try {
    await inTurn(userId, async () => {
      const { key } = await readKept(userId);

      await AsyncStorage.setItem(key, JSON.stringify(own));
      unkept.delete(layoutKey(userId));
    });
    return true;
  } catch (error) {
    console.warn("Could not keep Home's layout:", error);
    unkept.set(layoutKey(userId), { layout: own });
    return false;
  }
}

/** Removes the layout of an account that has been deleted. */
export function deleteHomeLayout({ userId }) {
  unkept.delete(layoutKey(userId));
  return inTurn(userId, () => AsyncStorage.multiRemove([layoutKey(userId), ownKey(userId)]));
}
