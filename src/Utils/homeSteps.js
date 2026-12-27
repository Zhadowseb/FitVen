// Why the steps card on Home has no number to show, and what a tap on it does. Pure:
// the services are asked by StepsCard.

/**
 * -> null when there are numbers, or one of
 *   "never"    not asked on this phone
 *   "denied"   asked, and Health Connect may not be read
 *   "activity" the phone's own counter is not allowed
 *   "missing"  no Health Connect, and "update" when it is there but too old
 *   "none"     allowed, and nothing in a week
 *   "noneIos"  an iPhone, which never tells a no from a week without steps
 *
 * `data` is stepsService.loadHomeSteps', `hasNumber` whether it holds one worth showing.
 */
export function whyNoSteps({ data, hasNumber, os }) {
  // The question comes before the numbers of a workout, but not before steps this phone
  // is counting already: Health Connect may have been installed since.
  if (data.status === "undetermined") {
    return data.isTurnedOn && data.hasPhoneData && hasNumber ? null : "never";
  }

  if (hasNumber) {
    return null;
  }

  if (data.status === "unavailable") {
    return data.needsUpdate ? "update" : "missing";
  }

  if (data.kind === "sensor") {
    return "activity";
  }

  if (os === "ios") {
    return "noneIos";
  }

  return data.status === "denied" ? "denied" : "none";
}

/** What the card says for each: the keys under steps, the line on top and the way on. */
export const STEPS_OFF = {
  never: ["off.never", "off.allow"],
  denied: ["off.denied", "access.openApp"],
  activity: ["off.activity", "access.openSettings"],
  missing: ["off.missing", "off.getIt"],
  update: ["off.update", "off.openStore"],
  none: ["off.none", "access.openApp"],
  noneIos: ["off.noneFrom", "access.openApp"],
};
