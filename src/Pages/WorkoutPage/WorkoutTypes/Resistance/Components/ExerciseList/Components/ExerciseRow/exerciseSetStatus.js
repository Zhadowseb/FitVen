// What the dots and stars on a folded exercise card show, in words. A screen
// reader gets it folded and open, and the open card has no dots.

import { isFailedSet, isPersonalRecordSet } from "./setProgressRule";

/** "2 of 3 sets done, 1 failed, 1 record". Empty for an exercise with no sets. */
export function setStatusLabel(sets = [], t) {
  if (!sets.length) {
    return "";
  }

  const failed = sets.filter(isFailedSet).length;
  const done = sets.filter((set) => !isFailedSet(set) && Number(set?.done) === 1).length;
  const records = sets.filter(isPersonalRecordSet).length;

  return [
    t("workout.exercise.setsDone", { done, count: sets.length }),
    failed ? t("workout.exercise.setsFailed", { count: failed }) : null,
    records ? t("workout.exercise.setRecords", { count: records }) : null,
  ]
    .filter(Boolean)
    .join(", ");
}
