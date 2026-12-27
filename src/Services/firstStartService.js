// The first start of the app, for new accounts only. The rules are in
// Utils/firstStart.js.
//
// The account itself says it is new: profile_private.onboarding_state
// (supabase/migrations/20261229090000_first-start.sql). An empty database on the phone
// never does - an old account on a new phone has one too. Without an answer, or before
// that file has been run, nobody sees the first start.
import AsyncStorage from "@react-native-async-storage/async-storage";

import { supabase } from "@database/supaBaseClient";
import { PRIVACY_POLICY_VERSION } from "@resources/Legal/privacyPolicy";
import { TERMS_VERSION } from "@resources/Legal/termsOfUse";
import {
  DONE,
  HOME_STEP,
  PENDING,
  firstStartSteps,
  isFirstStartOut,
  readAccount,
  readKept,
  resumeStep,
} from "@utils/firstStart";
import { HOME_RELEASE, NEW_HOME } from "@utils/homeChoice";
import * as gymService from "./gymService";
import * as homeChoiceService from "./homeChoiceService";
import * as homeLayoutService from "./homeLayoutService";

const TABLE = "profile_private";
const keptKey = (userId) => `fitven.first-start.${userId}`;
// Longer than this in all when the app opens, the phone's own storage included, and it is
// Home this time. Short, because whoever has not been asked about on this phone waits for
// it, new or not.
const START_TIMEOUT_MS = 2000;
// Nobody waits for Home here: a tapped centre is being kept.
const ACCOUNT_TIMEOUT_MS = 6000;
const PHONE_TIMEOUT_MS = 2000;

function within(promise, ms, late) {
  let timer = null;

  return Promise.race([
    promise,
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(late), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

async function readPhone(userId) {
  try {
    return readKept(await within(AsyncStorage.getItem(keptKey(userId)), PHONE_TIMEOUT_MS, null));
  } catch {
    return null;
  }
}

async function keep(userId, kept) {
  try {
    await within(AsyncStorage.setItem(keptKey(userId), JSON.stringify(kept)), PHONE_TIMEOUT_MS);
  } catch (error) {
    console.warn("Could not keep how far the first start is:", error);
  }
}

async function askAccount(userId) {
  const { data, error } = await within(
    supabase
      .from(TABLE)
      .select("onboarding_state, privacy_policy_version, terms_version, home_gym_id")
      .eq("user_id", userId)
      .maybeSingle(),
    ACCOUNT_TIMEOUT_MS,
    { error: { code: "timeout" } }
  );

  if (error) {
    throw error;
  }

  return {
    answer: readAccount(data ?? null, {
      policyVersion: PRIVACY_POLICY_VERSION,
      termsVersion: TERMS_VERSION,
    }),
    gymId: data?.home_gym_id ?? null,
  };
}

/** Tells the account that it is done, and only if it was still waiting. */
async function sendDone(userId) {
  try {
    const { error } = await supabase
      .from(TABLE)
      .update({ onboarding_state: DONE, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("onboarding_state", PENDING);

    if (error) {
      throw error;
    }

    await keep(userId, { state: "done", sent: true });
  } catch (error) {
    console.warn("The account is told at the next start that the first start is done:", error);
  }
}

/** Nothing to look up: Home can be drawn at once. */
export function isFirstStartOff({ userId = null } = {}, release = HOME_RELEASE) {
  return !userId || !isFirstStartOut(release);
}

/**
 * What this account is to see. Never throws, and answers within START_TIMEOUT_MS.
 *
 * -> { view: "home" }
 *    { view: "terms" }  new, and the terms are about to be asked: wait for them
 *    { view: "show", steps, step, gymId }
 */
export function checkFirstStart({ userId = null } = {}, release = HOME_RELEASE) {
  if (isFirstStartOff({ userId }, release)) {
    return Promise.resolve({ view: "home" });
  }

  return within(check(userId, release), START_TIMEOUT_MS, { view: "home" });
}

async function check(userId, release) {
  const kept = await readPhone(userId);

  if (kept?.state === "never") {
    return { view: "home" };
  }

  if (kept?.state === "done") {
    if (!kept.sent) {
      void sendDone(userId);
    }

    return { view: "home" };
  }

  try {
    const { answer, gymId } = await askAccount(userId);

    if (answer === "terms") {
      return { view: "terms" };
    }

    if (answer !== "show") {
      void keep(userId, answer === "done" ? { state: "done", sent: true } : { state: "never" });
      return { view: "home" };
    }

    // Only asked, so a first start that is closed on its first pages is not a new Home
    // that failed. After two that did, it is the old one, and the last step is left out
    // for good: the next version then opens with the standard cards.
    const [home, hasOwnLayout] = await Promise.all([
      homeChoiceService.decideHome({ userId }, release),
      homeLayoutService.hasOwnLayout({ userId }),
    ]);

    if (!isFirstStartOut(release, home)) {
      return { view: "home" };
    }

    const steps = firstStartSteps(home, { hasOwnLayout });
    const step = resumeStep(steps, kept?.step);

    if (step === HOME_STEP && !(await openHomeStep({ userId }, release))) {
      return { view: "home" };
    }

    return { view: "show", steps, step, gymId };
  } catch (error) {
    // Offline most often, or the column is not there yet. Asked again next time.
    console.warn("Could not ask whether this is a first start:", error);
    return { view: "home" };
  }
}

/** Closed halfway, it continues here. */
export function keepStep({ userId, step }) {
  return keep(userId, { state: "open", step });
}

/** Whether it was finished on another phone meanwhile. Not known is no. */
export async function isDoneElsewhere({ userId }) {
  try {
    return (await askAccount(userId)).answer === "done";
  } catch {
    return false;
  }
}

/**
 * Keeps the centre on the account; null is an answer too ("I train at home") and
 * takes back one chosen a moment ago. -> false when the first start was finished on
 * another phone, and nothing was written. Throws when it could not be kept.
 */
export async function chooseGym({ userId, gymId }) {
  if ((await askAccount(userId)).answer === "done") {
    return false;
  }

  await gymService.setHomeGym({ userId, gymId });
  return true;
}

/**
 * Finishes it, once and for all. The layout is kept before this answers, so Home can be
 * drawn right after; `layout` is null when there was none to choose. This is the only
 * place that puts cards on Home, and a finished first start never comes back.
 */
export async function finishFirstStart({ userId, layout = null }) {
  if (layout) {
    // Too slow is no problem: Home's own reading waits in line behind it.
    await within(homeLayoutService.chooseStartLayout(layout, { userId }), PHONE_TIMEOUT_MS);
  }

  await keep(userId, { state: "done", sent: false });
  void sendDone(userId);
}

/**
 * Right before the last step is drawn. The picture in it is the new Home, so from here a
 * crash counts as one of its own. -> false when the phone could not note that, and it
 * must not be drawn.
 */
export async function openHomeStep({ userId }, release = HOME_RELEASE) {
  return (await homeChoiceService.openHome({ userId }, release)) === NEW_HOME;
}

/** The last step was left, or the app put away on it: that is not a crash. */
export async function leaveHomeStep({ userId }, release = HOME_RELEASE) {
  // Unless it did go wrong a moment ago; that still counts.
  if (homeChoiceService.getDecidedHome({ userId }, release) === NEW_HOME) {
    await homeChoiceService.noteHomeFinished({ userId });
  }
}

/**
 * The picture could not be drawn. It counts as a crash of the new Home, and the old one
 * is shown until the app starts again. What is chosen is kept all the same.
 */
export function failHomeStep({ userId }) {
  return homeChoiceService.noteHomeFailed({ userId });
}

/** Removes what is kept for an account that has been deleted. */
export function forgetFirstStart({ userId }) {
  return AsyncStorage.removeItem(keptKey(userId));
}
