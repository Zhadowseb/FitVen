// The short tips on Home, for each account on this phone (docs/HOME-WIDGETS.md). The
// rules are Utils/homeTips.js. Not in the layout: a tip is not a card.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { getTodaysDate } from "@utils/dateUtils";
import { FIRST_TIPS, endTip, pickTip, readTips } from "@utils/homeTips";

const tipsKey = (userId) => `fitven.home.tips.${userId ?? "anonymous"}`;

// One change at a time for each account.
const turns = new Map();

function change(userId, make) {
  const run = (turns.get(userId) ?? Promise.resolve()).then(async () => {
    const before = readTips(await AsyncStorage.getItem(tipsKey(userId)));
    const { kept, answer } = await make(before);

    if (kept !== before) {
      await AsyncStorage.setItem(tipsKey(userId), JSON.stringify(kept));
    }

    return answer;
  });

  turns.set(userId, run.catch(() => {}));
  return run;
}

/** The tip to show from now on, or null. `home` is pickTip's. Never throws. */
export async function chooseTip({ userId = null, ...home }) {
  try {
    return await change(userId, async (before) => {
      const { kept, tip } = await pickTip(before, { today: getTodaysDate(), ...home });

      return { kept, answer: tip };
    });
  } catch (error) {
    console.warn("Could not choose a tip for Home:", error);
    return null;
  }
}

/** The tip is not to come again. Never throws. */
export async function finishTip(tip, { userId = null } = {}) {
  try {
    await change(userId, (before) => ({ kept: endTip(before, tip, getTodaysDate()) }));
  } catch (error) {
    console.warn("Could not close a tip on Home:", error);
  }
}

/** Somebody added the card again: the tips begin from the first. Never throws. */
export async function restartTips({ userId = null } = {}) {
  try {
    await change(userId, () => ({ kept: { ...FIRST_TIPS } }));
  } catch (error) {
    console.warn("Could not start Home's tips over:", error);
  }
}

/** Removes what is kept for an account that has been deleted. */
export async function forgetTips({ userId }) {
  await turns.get(userId);
  await AsyncStorage.removeItem(tipsKey(userId));
}
