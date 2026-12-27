// Working out what somebody's split is from what they have actually done.
//
// Home is built for the person with no programme: she runs the same two or
// three sessions on a loop and wants the next one open. Nobody types that in,
// so it is read out of the last sixty days of finished strength workouts.
//
// Everything here is pure, over rows the repository hands it. The guess is
// allowed to be wrong - the page it feeds has no Edit button, and correcting it
// belongs on the Train tab where a split can also be named.

import { splitByLoad } from "./splitLoads";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Below this a group is a coincidence rather than a habit. */
export const SPLIT_MIN_OCCURRENCES = 3;

/** How much of the exercises a name has to carry over to be a renamed session. */
export const SPLIT_OVERLAP_THRESHOLD = 0.6;

// Two groups of workouts are one session when their exercises overlap this
// much on average. Low, because the same session done with other accessories
// overlaps by about a half ...
const JOIN_OVERLAP = 0.35;
// ... and not when each is much more like itself than like the other: two
// upper body days that share the bench and the row are two sessions. Squared,
// so a session whose accessories change a lot is held to less.
const JOIN_TO_WITHIN = 0.65;
// Enough for two groups that have no exercises of their own (ownExercises).
const FELL_IN_TWO_OVERLAP = 0.25;
// A name that covers this much of the history ("Workout 12", "Gym") says
// nothing about which session it is.
const CATCH_ALL_SHARE = 0.8;
// Unnamed sessions that together are less than this much of what was trained
// are a few workouts that happened to look alike.
const MIN_COVERAGE = 0.5;

/** A weekday shows when at least this share of the group landed on it. */
export const SPLIT_WEEKDAY_SHARE = 0.5;

/** Weekdays are counted over this window, not the whole sixty days. */
export const SPLIT_WEEKDAY_WEEKS = 8;

/**
 * "Push A 2", "push a (2026-01-04)" and " Push A " are one session.
 *
 * Numbers and dates go because they are how people number repeats, not how
 * they name sessions. Everything else is left alone: an accent or a hyphen is
 * part of the name somebody chose.
 */
export function normalizeSplitName(value) {
  return String(value ?? "")
    .toLocaleLowerCase()
    .replace(/\d{1,4}[-./]\d{1,2}[-./]\d{1,4}/g, " ")
    .replace(/\d+/g, " ")
    // Brackets go with whatever was inside them. "push a (2026-01-04)" has to
    // land on "push a", and it does not while the empty pair survives.
    .replace(/[()[\]{}]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * The name somebody actually gave a session, or "" when they gave it none.
 *
 * A workout started from the quick-start button carries no label, and the
 * insert falls back to the workout type - so it is stored as the literal
 * string "Resistance". That is not a name, and treating it as one made every
 * unnamed session match every other one on the very first check, before the
 * exercise overlap was ever looked at: an upper-body day and a leg day
 * collapsed into one card, for exactly the person this screen was rebuilt for.
 *
 * Reading it here rather than fixing the insert also repairs the history that
 * is already stored that way.
 */
export function splitWorkoutName(workout) {
  const name = normalizeSplitName(workout?.name);
  const type = normalizeSplitName(workout?.workoutType);

  return name && name === type ? "" : name;
}

/** Shared exercises over the union of both. 1 is identical, 0 is nothing in common. */
export function exerciseOverlap(left = [], right = []) {
  const a = new Set(left);
  const b = new Set(right);

  if (a.size === 0 || b.size === 0) {
    return 0;
  }

  let shared = 0;

  for (const id of a) {
    if (b.has(id)) {
      shared += 1;
    }
  }

  return shared / (a.size + b.size - shared);
}

const average = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

function meanOverlap(left, right) {
  return average(left.flatMap((a) => right.map((b) => exerciseOverlap(a.exerciseIds, b.exerciseIds))));
}

function overlapWithin(workouts) {
  const pairs = workouts.flatMap((a, index) =>
    workouts.slice(index + 1).map((b) => exerciseOverlap(a.exerciseIds, b.exerciseIds))
  );

  return pairs.length > 0 ? average(pairs) : 1;
}

// How many exercises are nearly always in `workouts` and nearly never in
// `others`. Two real sessions have some each; one session that fell in two
// because of an accessory that takes turns ("Biceps Curl", "Hammer Curl") has not.
function ownExercises(workouts, others) {
  const share = (list, id) => list.filter((workout) => workout.exerciseIds.includes(id)).length / list.length;

  return [...new Set(workouts.flatMap((workout) => workout.exerciseIds))].filter(
    (id) => share(workouts, id) >= 0.8 && share(others, id) <= 0.2
  ).length;
}

function groupBy(items, keyOf) {
  const groups = new Map();

  for (const item of items) {
    const key = keyOf(item);

    groups.set(key, [...(groups.get(key) ?? []), item]);
  }

  return groups;
}

// The number in a name ("Push 2" -> "2"), dates left out.
function nameNumber(workout) {
  const name = String(workout?.name ?? "").replace(/\d{1,4}[-./]\d{1,2}([-./]\d{1,4})?/g, " ");

  return (name.match(/\d+/g) ?? []).join(".");
}

/**
 * Joins groups `{ name, workouts }` whose exercises are alike, the most alike
 * first. Two groups with different names never join; an unnamed one takes the
 * name of the one it joins. The average over all members decides, not any one
 * of them, so a group cannot drift from one session into another.
 */
function joinByExercises(start) {
  const groups = start.map((group) => ({ ...group, within: overlapWithin(group.workouts) }));
  const overlaps = groups.map((a, i) => groups.map((b, j) => (j > i ? meanOverlap(a.workouts, b.workouts) : 0)));
  const between = (i, j) => (i < j ? overlaps[i][j] : overlaps[j][i]);
  const alive = new Set(groups.keys());

  for (;;) {
    let best = null;

    for (const i of alive) {
      for (const j of alive) {
        const overlap = j > i ? overlaps[i][j] : 0;
        const [a, b] = [groups[i], groups[j]];

        if (overlap < FELL_IN_TWO_OVERLAP || (best && overlap <= best.overlap) || (a.name && b.name && a.name !== b.name)) {
          continue;
        }

        const both = Math.min(a.workouts.length, b.workouts.length) >= SPLIT_MIN_OCCURRENCES;

        const alike = overlap >= JOIN_OVERLAP && (!both || overlap >= JOIN_TO_WITHIN * Math.min(a.within, b.within) ** 2);
        const fellInTwo =
          both && Math.min(ownExercises(a.workouts, b.workouts), ownExercises(b.workouts, a.workouts)) < 2;

        if (alike || fellInTwo) {
          best = { i, j, overlap };
        }
      }
    }

    if (!best) {
      return [...alive].map((index) => ({ name: groups[index].name, workouts: groups[index].workouts }));
    }

    const { i, j } = best;
    const [a, b] = [groups[i], groups[j]];
    const [m, n] = [a.workouts.length, b.workouts.length];

    alive.delete(j);

    for (const k of alive) {
      if (k !== i) {
        const joined = (between(i, k) * m + between(j, k) * n) / (m + n);

        overlaps[Math.min(i, k)][Math.max(i, k)] = joined;
      }
    }

    const workouts = [...a.workouts, ...b.workouts];

    groups[i] = { name: a.name || b.name, workouts, within: overlapWithin(workouts) };
  }
}

/**
 * "Push 1, Push 2, Push 3 ..." counts; "Day 1, Day 2, Day 3, Day 1 ..." names
 * three sessions. The number is part of the name when it comes back and the
 * workouts under it are more like each other than like the other numbers'.
 */
function numbersAreSessions(workouts) {
  const variants = [...groupBy(workouts, nameNumber).values()];
  const repeating = variants.filter((variant) => variant.length >= SPLIT_MIN_OCCURRENCES);

  if (repeating.length < 2 || repeating.flat().length < workouts.length * CATCH_ALL_SHARE) {
    return false;
  }

  const within = average(repeating.map(overlapWithin));
  const across = average(
    repeating.flatMap((a, index) => repeating.slice(index + 1).map((b) => meanOverlap(a, b)))
  );

  return across < within * JOIN_TO_WITHIN;
}

// The workouts under the name they carry; the unnamed ones each on their own.
function groupsByName(ordered) {
  const groups = [];

  for (const [name, workouts] of groupBy(ordered, splitWorkoutName)) {
    if (!name) {
      groups.push(...workouts.map((workout) => ({ name: "", workouts: [workout] })));
    } else if (numbersAreSessions(workouts)) {
      for (const [number, variant] of groupBy(workouts, nameNumber)) {
        groups.push({ name: `${name} ${number}`, workouts: variant });
      }
    } else {
      const unnamed = workouts.map((workout) => ({ name: "", workouts: [{ ...workout, name: "" }] }));
      const inside = workouts.length >= ordered.length * CATCH_ALL_SHARE ? joinByExercises(unnamed) : [];

      // One name on nearly everything, and more than one session under it.
      if (inside.filter((group) => group.workouts.length >= SPLIT_MIN_OCCURRENCES).length >= 2) {
        groups.push(...unnamed);
      } else {
        groups.push({ name, workouts });
      }
    }
  }

  return groups;
}

/**
 * A session that was renamed: one name stops, another starts after it, and the
 * exercises carry on. Two names in use at the same time are two sessions,
 * however alike they are.
 */
function joinRenamed(groups) {
  const joined = [];

  for (const group of groups) {
    const before = joined.find(
      (earlier) =>
        group.name &&
        earlier.name &&
        earlier.workouts[earlier.workouts.length - 1].at < group.workouts[0].at &&
        meanOverlap(earlier.workouts.slice(-3), group.workouts.slice(0, 3)) >= SPLIT_OVERLAP_THRESHOLD
    );

    if (before) {
      before.workouts.push(...group.workouts);
    } else {
      joined.push({ ...group, workouts: [...group.workouts] });
    }
  }

  return joined;
}

const byFirst = (left, right) => left.workouts[0].at - right.workouts[0].at;
const inOrder = (group) => ({ ...group, workouts: [...group.workouts].sort((a, b) => a.at - b.at) });

function pickGroupName(group) {
  const counts = new Map();

  for (const workout of group.workouts) {
    // The spelling as she wrote it, but only when it is a name at all.
    const name = splitWorkoutName(workout) ? String(workout.name ?? "").trim() : "";

    if (name) {
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }

  if (counts.size === 0) {
    return null;
  }

  // The most used spelling, and the earliest of those on a tie - the one she
  // settled on rather than the one she typed last.
  let best = null;
  let bestCount = 0;

  for (const [name, count] of counts) {
    if (count > bestCount) {
      best = name;
      bestCount = count;
    }
  }

  return best;
}

function pickWeekdays(group, now) {
  const from = now - SPLIT_WEEKDAY_WEEKS * 7 * DAY_MS;
  const recent = group.workouts.filter((workout) => workout.at >= from);

  if (recent.length === 0) {
    return [];
  }

  const counts = new Map();

  for (const workout of recent) {
    const weekday = new Date(workout.at).getDay();

    counts.set(weekday, (counts.get(weekday) ?? 0) + 1);
  }

  const needed = recent.length * SPLIT_WEEKDAY_SHARE;

  return [...counts.entries()]
    .filter(([, count]) => count >= needed)
    .map(([weekday]) => weekday)
    .sort((left, right) => {
      // Monday first, Sunday last - Date.getDay() puts Sunday at 0.
      const order = (day) => (day === 0 ? 7 : day);

      return order(left) - order(right);
    });
}

/**
 * Groups `{ workouts, load?, label? }`, each oldest first, as Home and the
 * Train tab draw them. `label` is a name somebody else gave the session (the
 * AI, Utils/splitRequest.js); otherwise it is the name used most.
 */
export function describeGroups(groups, { now = Date.now() } = {}) {
  const described = groups.map((group, index) => {
    const latest = group.workouts[group.workouts.length - 1];

    return {
      name: group.label ?? pickGroupName(group),
      // The latest occurrence, not an average: it is the one she reopens.
      lastWorkoutId: latest.workoutId,
      lastTrainedAt: latest.at,
      daysSince: Math.floor((now - latest.at) / DAY_MS),
      exerciseCount: latest.exerciseCount ?? latest.exerciseIds?.length ?? 0,
      setCount: latest.setCount ?? 0,
      weekdays: pickWeekdays(group, now),
      occurrences: group.workouts.length,
      workoutIds: group.workouts.map((workout) => workout.workoutId),
      load: group.load ?? null,
      historyOrder: index,
    };
  });

  // Whose turn: longest since. On a tie the one that comes first in the
  // history, so the order does not shuffle between two sessions done the same
  // day.
  const upNext = [...described].sort((left, right) => {
    const byDays = right.daysSince - left.daysSince;

    return byDays !== 0 ? byDays : left.historyOrder - right.historyOrder;
  })[0];

  return described.map((group) => ({
    ...group,
    isUpNext: group === upNext,
  }));
}

/**
 * The split, as far as it can be read out of the history.
 *
 * `workouts` are finished strength workouts, newest first, each
 * `{ workoutId, name, at, exerciseIds, exerciseCount, setCount }`. With
 * `exercises` too (workoutService.getSplitHistory) a heavy and a light day of
 * the same exercises are two sessions, marked `load`; without, they are one.
 *
 * Returns [] when there is no recognisable split - fewer than two groups that
 * repeat. Home then offers an empty workout and nothing else; half a guess is
 * worse than none, because the row it fills is the one the person taps without
 * reading.
 */
export function guessSplitGroups(workouts = [], { now = Date.now() } = {}) {
  // Oldest first, so a group's `workouts` run in the order they happened and
  // the tie-break in "whose turn" is the historical one.
  const ordered = [...workouts]
    .filter((workout) => Number.isFinite(workout?.at))
    .sort((left, right) => left.at - right.at);

  const sessions = joinRenamed(joinByExercises(groupsByName(ordered)).map(inOrder).sort(byFirst))
    .flatMap((group) => {
      const loads = splitByLoad(group.workouts);

      return loads
        ? [
            { ...group, workouts: loads.heavy, load: "heavy" },
            { ...group, workouts: loads.light, load: "light" },
          ]
        : [group];
    })
    .filter((group) => group.workouts.length >= SPLIT_MIN_OCCURRENCES)
    .sort(byFirst);

  // A split somebody has left: two or more sessions started after its last day.
  const repeating = sessions.filter((group) => {
    const last = group.workouts[group.workouts.length - 1].at;

    return sessions.filter((other) => other.workouts[0].at > last).length < 2;
  });

  if (repeating.length < 2) {
    return [];
  }

  const since = Math.min(...repeating.map((group) => group.workouts[0].at));
  const trained = ordered.filter((workout) => workout.at >= since).length;
  const covered = repeating.flatMap((group) => group.workouts).length;

  if (repeating.every((group) => !group.name) && covered < trained * MIN_COVERAGE) {
    return [];
  }

  return describeGroups(repeating, { now });
}
