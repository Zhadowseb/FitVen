// Home's layout on this phone, one for each account (docs/HOME-WIDGETS.md). The
// format is Utils/homeLayout.js.
//
// The account's id is in the key: logging out leaves the layout for next time,
// another account on the same phone has its own, and only deleting the account
// removes it.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { LAYOUT_VERSION, readLayout, startLayout } from "@utils/homeLayout";

const layoutKey = (userId) => `fitven.home.layout.${userId ?? "anonymous"}`;
// Where this app keeps its own when a newer one has written the layout.
const ownKey = (userId) => `${layoutKey(userId)}.v${LAYOUT_VERSION}`;

// One write at a time for each account, in the order they were made.
const writes = new Map();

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
 * The layout to draw on a page this wide: the kept one, or the start layout when
 * nothing (readable) is kept. Never throws. The start layout is not written down:
 * somebody who never changed Home gets a better one the day it changes.
 */
export async function loadHomeLayout({ userId = null, width }) {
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

/** Keeps the layout. -> whether it was. Never throws. */
export async function saveHomeLayout(layout, { userId = null } = {}) {
  try {
    await inTurn(userId, async () => {
      const { key } = await readKept(userId);

      await AsyncStorage.setItem(key, JSON.stringify(layout));
    });
    return true;
  } catch (error) {
    console.warn("Could not keep Home's layout:", error);
    return false;
  }
}

/** Removes the layout of an account that has been deleted. */
export function deleteHomeLayout({ userId }) {
  return inTurn(userId, () => AsyncStorage.multiRemove([layoutKey(userId), ownKey(userId)]));
}
