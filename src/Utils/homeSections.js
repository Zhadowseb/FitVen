import { EXERCISE_MUSCLE_GROUPS } from "./exerciseMuscleGroups";

// What Home shows in each of its sections, worked out without React so the
// rules can be tested on their own (scripts/test-home-sections.js). The screen
// is one page in many situations - nobody training or several, a split or
// none, no friends or plenty - and these are the decisions between them.

// Four faces fit across the friends row; more scroll sideways.
export const FRIENDS_ROW_SIZE = 4;
// A split card names this many muscles.
export const SPLIT_CARD_MUSCLE_COUNT = 3;
// The same estimate as the program cards (programService): two and a half
// minutes a set, rounded to five.
const MINUTES_PER_SET = 2.5;
// A secondary muscle counts half as much as a primary one.
const SECONDARY_WEIGHT = 0.5;
const DAY_MS = 24 * 60 * 60 * 1000;

function toTime(value) {
  const time = Date.parse(value ?? "");

  return Number.isFinite(time) ? time : null;
}

function startOfDay(time) {
  const date = new Date(time);

  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/**
 * The friends training right now, the one who started last first.
 */
export function pickTrainingNow(people) {
  return (people ?? [])
    .filter((person) => person?.activityState === "live")
    .sort((left, right) => (toTime(right.activityAt) ?? 0) - (toTime(left.activityAt) ?? 0));
}

/**
 * Whole days since a friend last trained: 0 for today (training now or done),
 * else from the last finished workout before today. Null when nothing is
 * known.
 */
export function daysSinceFriendTrained(person, { now = Date.now() } = {}) {
  if (person?.activityState === "live" || person?.activityState === "done") {
    return 0;
  }

  const last = toTime(person?.lastWorkoutAt);

  if (last === null) {
    return null;
  }

  return Math.max(0, Math.round((startOfDay(now) - startOfDay(last)) / DAY_MS));
}

/**
 * The friends row: everyone Home loaded, whoever trained most recently first,
 * then the ones the app knows nothing about. `recent` (today or yesterday) is
 * the orange ring.
 */
export function pickFriendsRow(people, { now = Date.now(), limit = Infinity } = {}) {
  return (people ?? [])
    .filter((person) => person?.id)
    .map((person, order) => {
      const days = daysSinceFriendTrained(person, { now });

      return { person, days, recent: days !== null && days <= 1, order };
    })
    .sort((left, right) => {
      if (left.days === null || right.days === null) {
        return left.days === null ? (right.days === null ? left.order - right.order : 1) : -1;
      }

      return left.days - right.days || left.order - right.order;
    })
    .slice(0, limit);
}

/**
 * "Workout A - Part one" is two lines on a split card: the title and what it is
 * about. A name without a dash is all title.
 */
export function splitWorkoutName(name) {
  const text = String(name ?? "").trim();
  const match = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);

  return match ? { title: match[1], subtitle: match[2] } : { title: text, subtitle: "" };
}

/**
 * Roughly how long a workout of this many sets takes, in minutes.
 */
export function estimateWorkoutMinutes(setCount) {
  const sets = Number(setCount);

  if (!Number.isFinite(sets) || sets <= 0) {
    return null;
  }

  return Math.max(5, Math.round((sets * MINUTES_PER_SET) / 5) * 5);
}

const GROUP_KEYS_BY_REGION = (() => {
  const map = new Map();

  for (const group of EXERCISE_MUSCLE_GROUPS) {
    for (const region of group.regions) {
      const keys = map.get(region.key) ?? [];

      if (!keys.includes(group.key)) {
        keys.push(group.key);
      }

      map.set(region.key, keys);
    }
  }

  return map;
})();

function regionKeys(entry, field) {
  return Array.isArray(entry?.[field]) ? entry[field] : [];
}

/**
 * The muscles a workout trains, from its exercises and the catalog.
 *
 * `exercises` is [{ name, sets }]; `catalogByName` maps a lower-cased
 * exercise name to its catalog entry with the body-map region keys. Every set
 * counts: a muscle a workout hits for twelve sets is named before one it hits
 * for three. Returns the top muscle groups (group keys, for
 * muscleGroupLabel), the side of the body that carries the most, and the
 * regions to colour on that side.
 */
export function summarizeWorkoutMuscles(exercises, catalogByName) {
  const groupScores = new Map();
  const regionScores = { front: new Map(), back: new Map() };
  const secondaryRegions = { front: new Set(), back: new Set() };
  const addRegion = (view, key, weight, isPrimary) => {
    if (isPrimary) {
      regionScores[view].set(key, (regionScores[view].get(key) ?? 0) + weight);
    } else {
      secondaryRegions[view].add(key);
    }

    for (const groupKey of GROUP_KEYS_BY_REGION.get(key) ?? []) {
      groupScores.set(groupKey, (groupScores.get(groupKey) ?? 0) + weight);
    }
  };

  for (const exercise of exercises ?? []) {
    const entry = catalogByName?.get?.(String(exercise?.name ?? "").trim().toLocaleLowerCase());

    if (!entry) {
      continue;
    }

    const weight = Math.max(1, Number(exercise.sets) || 0);

    for (const view of ["front", "back"]) {
      // A region shared by both sides of the body (side delts) scores once
      // for the muscle group, from whichever side lists it first.
      for (const key of regionKeys(entry, `primary_${view}_body_map_region_keys`)) {
        addRegion(view, key, weight, true);
      }

      for (const key of regionKeys(entry, `secondary_${view}_body_map_region_keys`)) {
        addRegion(view, key, weight * SECONDARY_WEIGHT, false);
      }
    }
  }

  const total = (view) => [...regionScores[view].values()].reduce((sum, score) => sum + score, 0);
  const view = total("back") > total("front") ? "back" : "front";
  const primaryKeys = [...regionScores[view].keys()];

  return {
    groupKeys: [...groupScores.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, SPLIT_CARD_MUSCLE_COUNT)
      .map(([key]) => key),
    view,
    primaryKeys,
    secondaryKeys: [...secondaryRegions[view]].filter((key) => !primaryKeys.includes(key)),
  };
}

/**
 * Where a card sits on the fan, in card steps from the middle: 0 is the card
 * in front, -1 the one to its left. The fan wraps around, so with five cards
 * the last one waits on the left of the first.
 */
export function fanOffset(index, position, count) {
  "worklet";

  if (count <= 1) {
    return 0;
  }

  let offset = (((index - position) % count) + count) % count;

  if (offset > count / 2) {
    offset -= count;
  }

  return offset;
}

/**
 * The card in front for a position on the fan.
 */
export function fanFrontIndex(position, count) {
  "worklet";

  if (count <= 0) {
    return 0;
  }

  return ((Math.round(position) % count) + count) % count;
}

/**
 * The live friends training at this centre.
 */
export function countFriendsTrainingAt(people, gymId) {
  if (gymId === null || gymId === undefined) {
    return 0;
  }

  return pickTrainingNow(people).filter((person) => String(person.gym?.id ?? "") === String(gymId))
    .length;
}

/**
 * Up to two letters for a face without a picture: "Sara Holm" is SH, "sara"
 * is SA.
 */
export function initialsOf(name) {
  const words = String(name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (words.length === 0) {
    return "";
  }

  const letters =
    words.length > 1 ? [words[0][0], words[words.length - 1][0]] : [...words[0]].slice(0, 2);

  return letters.join("").toLocaleUpperCase();
}
