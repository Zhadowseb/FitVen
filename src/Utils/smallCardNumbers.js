// The numbers on Home's five small cards, worked out from rows the services
// read once for all of them. Pure, like trainLibrary: `now` comes from the
// caller. Every rule is one the app already has - the streak is "Your form"'s,
// the 1RM the calculator's, a record what the records page calls one - so a
// card never disagrees with the page behind it.
import { MAX_ESTIMATE_REPS } from "./oneRepMaxUtils";
import { normalizeRecordRows, startOfWeek } from "./recordsInsights";
import { canBePersonalRecord, resolveSetType } from "./setTypes";
import { dayOf } from "./statisticsInsights";
import {
  STREAK_MIN_WORKOUTS,
  buildBestOneRepMax,
  buildSickWeeks,
  buildWeekStreak,
  countByWeek,
  normalizeSicknessPeriods,
} from "./trainLibrary";
import { normalizeWorkoutRows } from "./trophyRoom";

/** Exercises are looked up by name, whatever its case. */
export function exerciseKey(name) {
  return typeof name === "string" ? name.trim().toLocaleLowerCase() : "";
}

/**
 * For every exercise with a set in kilos: its heaviest record and its best
 * estimated 1RM of the last thirty days. The heaviest weight counts over the
 * reps the app keeps records for, as on the exercise's own page.
 */
export function buildExerciseBests(setRows = [], { now }) {
  const setsByExercise = new Map();

  for (const set of normalizeRecordRows(
    setRows.filter((row) => canBePersonalRecord(resolveSetType(row)))
  )) {
    const key = exerciseKey(set.name);
    const sets = setsByExercise.get(key);

    if (sets) sets.push(set);
    else setsByExercise.set(key, [set]);
  }

  const bests = new Map();

  for (const [key, sets] of setsByExercise) {
    let record = null;

    for (const set of sets) {
      if (set.reps <= MAX_ESTIMATE_REPS && (record === null || set.weight > record)) {
        record = set.weight;
      }
    }

    const best = buildBestOneRepMax(sets, { now });

    bests.set(key, {
      name: sets[sets.length - 1].name,
      record,
      oneRepMax: best && { value: best.value, set: { weight: best.weight, reps: best.reps } },
    });
  }

  return bests;
}

/** Everything the cards show that is on the phone. */
export function buildSmallCardNumbers(
  { setRows = [], workoutRows = [], sicknessRows = [] } = {},
  { now }
) {
  const workouts = normalizeWorkoutRows(workoutRows);
  const counts = countByWeek(workouts);
  const sickWeeks = buildSickWeeks(normalizeSicknessPeriods(sicknessRows, { now }));

  return {
    exercises: buildExerciseBests(setRows, { now }),
    streak: {
      weeks: buildWeekStreak(counts, { now, sickWeeks }).weeks,
      thisWeek: counts.get(startOfWeek(dayOf(now))) ?? 0,
      goal: STREAK_MIN_WORKOUTS,
    },
    total: { count: workouts.length },
  };
}

/** The exercise a new "Estimated 1RM" starts on: the one with the highest. */
export function bestOneRepMaxExercise(numbers) {
  let best = null;

  for (const entry of numbers?.exercises?.values() ?? []) {
    if (entry.oneRepMax && (best === null || entry.oneRepMax.value > best.oneRepMax.value)) {
      best = entry;
    }
  }

  return best?.name ?? null;
}

/**
 * What one card draws, or undefined while its numbers are not here yet.
 * An exercise nobody has trained still has its name, and no number.
 */
export function smallCardData({ type, exercise = null }, { numbers, followers } = {}) {
  if (type === "followers") {
    return followers;
  }

  if (!numbers) {
    return undefined;
  }

  switch (type) {
    case "streak":
      return numbers.streak;
    case "total":
      return numbers.total;
    default: {
      const best = numbers.exercises.get(exerciseKey(exercise));
      const name = exercise ?? null;

      return type === "pr"
        ? { name, weight: best?.record ?? null }
        : {
            name,
            value: best?.oneRepMax?.value ?? null,
            set: best?.oneRepMax?.set ?? null,
            trainedBefore: Boolean(best),
          };
    }
  }
}
