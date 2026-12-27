// The numbers on Home's five small cards, worked out from rows the services
// read once for all of them. Pure, like trainLibrary: `now` comes from the
// caller. Every rule is one the app already has - the streak is "Your form"'s,
// the 1RM the calculator's, a record what the records page calls one - so a
// card never disagrees with the page behind it.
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
 * estimated 1RM of the last thirty days. The heaviest weight counts however
 * many reps it was lifted for, as at one rep on the exercise's own page.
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
      // Oldest first, so a tie stays with the day it was first lifted.
      if (record === null || set.weight > record.weight) record = set;
    }

    const best = buildBestOneRepMax(sets, { now });

    bests.set(key, {
      name: sets[sets.length - 1].name,
      record: record.weight,
      recordAt: record.at,
      oneRepMax: best && { value: best.value, set: { weight: best.weight, reps: best.reps } },
    });
  }

  return bests;
}

/** The streak and this week, by the same rule as "Your form" on Train. */
export function buildStreakNumbers(workoutRows = [], sicknessRows = [], { now }) {
  const counts = countByWeek(normalizeWorkoutRows(workoutRows));
  const sickWeeks = buildSickWeeks(normalizeSicknessPeriods(sicknessRows, { now }));

  return {
    weeks: buildWeekStreak(counts, { now, sickWeeks }).weeks,
    thisWeek: counts.get(startOfWeek(dayOf(now))) ?? 0,
    goal: STREAK_MIN_WORKOUTS,
  };
}

/** Everybody who followed within this many days is new. */
export const FRESH_FOLLOWER_DAYS = 7;

/**
 * How many of the newest are new, or null when a date is missing: then nobody
 * can say, and the card marks no one.
 */
export function countFreshFollowers(people = [], { now }) {
  const times = people.map((person) => Date.parse(person?.followedAt ?? ""));

  if (!times.length || times.some((time) => !Number.isFinite(time))) {
    return null;
  }

  const since = now - FRESH_FOLLOWER_DAYS * 24 * 60 * 60 * 1000;

  return times.filter((time) => time >= since).length;
}

/** The exercise a new "Estimated 1RM" starts on: the one with the highest. */
export function bestOneRepMaxExercise(exercises) {
  let best = null;

  for (const entry of exercises?.values() ?? []) {
    if (entry.oneRepMax && (best === null || entry.oneRepMax.value > best.oneRepMax.value)) {
      best = entry;
    }
  }

  return best?.name ?? null;
}

const LOADING = { state: "loading", data: null };
const card = (data, hasSomething) => ({ state: hasSomething ? "ready" : "empty", data });

/**
 * One card's `state` and `data`, as docs/HOME-WIDGETS.md has them, from what
 * smallCardsService.getSmallCardNumbers returned. `exercise` is the stored
 * name, `exerciseName` the translated one. A number that could not be read
 * stays as loading: a card without a number, never a wrong 0.
 */
export function smallCardContent({ kind, exercise, exerciseName }, numbers) {
  if (kind === "streak") {
    const streak = numbers?.streak;

    return streak ? card(streak, streak.weeks > 0 || streak.thisWeek > 0) : LOADING;
  }

  if (kind === "total") {
    return numbers?.total ? card(numbers.total, numbers.total.count > 0) : LOADING;
  }

  if (!exercise) return { state: "choose", data: null };
  if (!numbers?.exercises) return LOADING;

  const best = numbers.exercises.get(exerciseKey(exercise));
  const name = exerciseName ?? exercise;

  if (kind === "pr") {
    return card({ exercise: name, weight: best?.record ?? null }, Boolean(best?.record));
  }

  return card(
    {
      exercise: name,
      value: best?.oneRepMax?.value ?? null,
      set: best?.oneRepMax?.set ?? null,
      trainedBefore: Boolean(best),
    },
    Boolean(best?.oneRepMax)
  );
}
