// The rules of the first start: who sees it, and which steps it has. Kept apart from
// the service (Services/firstStartService.js) so they can be tested.
import { NEW_HOME } from "./homeChoice";

// Whether this is a test build, where it can be looked at from the profile. Not
// HOME_RELEASE: that is on in the shop too after launch. The name has to be written out
// like this for Expo to put the value into the bundle.
export const HAS_FIRST_START_TRIAL = process.env.EXPO_PUBLIC_NEW_HOME === "1";
export const FIRST_START_TRIAL_ROUTE = "FirstStartTrialPage";

export const LOOK_STEP = "look";
export const GYM_STEP = "gym";
export const HOME_STEP = "home";

// What profile_private.onboarding_state says. Empty is an account from before the
// first start, and it is never shown there.
export const PENDING = "pending";
export const DONE = "done";

/**
 * Whether anybody can see it. It comes with the new Home and is off until then; with
 * the server deciding, it follows the Home this account gets. When the server turns
 * the new Home off after launch, the first start stays, without its last step.
 */
export function isFirstStartOut(release, home = null) {
  return release === "on" || (release === "server" && (home === null || home === NEW_HOME));
}

/**
 * The old Home has no layouts to choose between, so nothing is said about them. Neither
 * when somebody has already changed Home on this phone: theirs stays, whatever is picked.
 */
export function firstStartSteps(home, { hasOwnLayout = false } = {}) {
  return home === NEW_HOME && !hasOwnLayout
    ? [LOOK_STEP, GYM_STEP, HOME_STEP]
    : [LOOK_STEP, GYM_STEP];
}

/** The step to continue on: the last one, when the kept one is no longer there. */
export function resumeStep(steps, kept) {
  if (steps.includes(kept)) {
    return kept;
  }

  return kept === HOME_STEP ? steps[steps.length - 1] : steps[0];
}

/**
 * What the account's own row says. `row` is null when there is none.
 * - "terms": new, but the terms have not been accepted, so they come first;
 * - "show", "done", or "never" for an account from before.
 * Anything unknown is "never": showing it wrongly is worse than not at all.
 */
export function readAccount(row, { policyVersion, termsVersion }) {
  if (row && row.onboarding_state !== PENDING) {
    return row.onboarding_state === DONE ? "done" : "never";
  }

  return row?.privacy_policy_version === policyVersion && row?.terms_version === termsVersion
    ? "show"
    : "terms";
}

/** What the phone has kept: { state: "never" | "open" | "done", step, sent }, or null. */
export function readKept(stored) {
  try {
    const kept = JSON.parse(stored ?? "null");

    return ["never", "open", "done"].includes(kept?.state) ? kept : null;
  } catch {
    return null;
  }
}
