// What Home shows in each of its sections, worked out without React so the
// rules can be tested on their own (scripts/test-home-sections.js). The screen
// is one page in many situations - nobody training or several, a split or
// none, no friends or plenty - and these are the decisions between them.

// Four faces fit across the friends row; more scroll sideways.
export const FRIENDS_ROW_SIZE = 4;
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

// After this long a running workout is one somebody forgot to finish. Not
// confirmed by the owner yet.
export const TRAINING_NOW_HOURS = 6;

/**
 * Whether a running workout has been forgotten: that long has been trained, or
 * nothing has happened in it for that long - a workout paused and left has
 * minutes that stand still. A time in the future is somebody's clock being
 * wrong, and says nothing. With neither known, it is shown.
 */
export function isForgottenWorkout(person, { now = Date.now() } = {}) {
  const limit = TRAINING_NOW_HOURS * 60 * 60;
  const changedAt = toTime(person?.activityAt);

  return (
    (Number.isFinite(person?.trainedSeconds) && person.trainedSeconds >= limit) ||
    (changedAt !== null && now - changedAt >= limit * 1000)
  );
}

function compareNames(left, right) {
  const nameOf = (person) => String(person.displayName || person.username || "");

  return (
    nameOf(left).localeCompare(nameOf(right)) ||
    String(left.id ?? "").localeCompare(String(right.id ?? ""))
  );
}

/** The friends training right now, in order of name. */
export function pickTrainingNow(people, { now = Date.now() } = {}) {
  return (people ?? [])
    .filter((person) => person?.activityState === "live" && !isForgottenWorkout(person, { now }))
    .sort(compareNames);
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
 * the orange ring; the ones `training` right now come first, by name.
 */
export function pickFriendsRow(people, { now = Date.now(), limit = Infinity } = {}) {
  const live = pickTrainingNow(people, { now });

  return (people ?? [])
    .filter((person) => person?.id)
    .map((person, order) => {
      const days = daysSinceFriendTrained(person, { now });
      const at = live.indexOf(person);

      return { person, days, recent: days !== null && days <= 1, training: at !== -1, at, order };
    })
    .sort((left, right) => {
      if (left.training || right.training) {
        return left.training && right.training ? left.at - right.at : left.training ? -1 : 1;
      }

      if (left.days === null || right.days === null) {
        return left.days === null ? (right.days === null ? left.order - right.order : 1) : -1;
      }

      return left.days - right.days || left.order - right.order;
    })
    .slice(0, limit);
}

/**
 * "Upper body - Chest" is two lines on a split card: the title and what it is
 * about. A name without a dash is all title.
 */
export function splitWorkoutName(name) {
  const text = String(name ?? "").trim();
  const match = text.match(/^(.+?)\s+[-–—]\s+(.+)$/);

  return match ? { title: match[1], subtitle: match[2] } : { title: text, subtitle: "" };
}

// A line on a split card holds about this many letters at full size; a name a
// little longer still goes on one line, shrunk.
const CARD_LINE_LETTERS = 10;

/**
 * A name for a split card, broken over two lines where they come out most
 * alike in length: "Chest and triceps" is "Chest and" over "triceps". A short
 * name, or one word, stays on one line. The break is written into the text, so
 * that shrinking the text to two lines can never split a word instead.
 */
export function cardNameLines(name, lineLetters = CARD_LINE_LETTERS) {
  const words = String(name ?? "").trim().split(/\s+/).filter(Boolean);
  const text = words.join(" ");

  if (words.length < 2 || text.length <= lineLetters) {
    return { text, lines: 1 };
  }

  let best = null;

  for (let index = 1; index < words.length; index += 1) {
    const first = words.slice(0, index).join(" ");
    const second = words.slice(index).join(" ");
    const longest = Math.max(first.length, second.length);

    if (!best || longest < best.longest) {
      best = { longest, text: `${first}\n${second}` };
    }
  }

  return { text: best.text, lines: 2 };
}

function regionKeys(entry, field) {
  return Array.isArray(entry?.[field]) ? entry[field] : [];
}

/**
 * The muscles a workout trains, from its exercises and the catalog.
 *
 * `exercises` is [{ name, sets }]; `catalogByName` maps a lower-cased
 * exercise name to its catalog entry with the body-map region keys. Every set
 * counts. Returns the side of the body that carries the most, and the regions
 * to colour on that side.
 */
export function summarizeWorkoutMuscles(exercises, catalogByName) {
  const regionScores = { front: new Map(), back: new Map() };
  const secondaryRegions = { front: new Set(), back: new Set() };
  const addRegion = (view, key, weight, isPrimary) => {
    if (isPrimary) {
      regionScores[view].set(key, (regionScores[view].get(key) ?? 0) + weight);
    } else {
      secondaryRegions[view].add(key);
    }
  };

  for (const exercise of exercises ?? []) {
    const entry = catalogByName?.get?.(String(exercise?.name ?? "").trim().toLocaleLowerCase());

    if (!entry) {
      continue;
    }

    const weight = Math.max(1, Number(exercise.sets) || 0);

    for (const view of ["front", "back"]) {
      for (const key of regionKeys(entry, `primary_${view}_body_map_region_keys`)) {
        addRegion(view, key, weight, true);
      }

      for (const key of regionKeys(entry, `secondary_${view}_body_map_region_keys`)) {
        addRegion(view, key, weight, false);
      }
    }
  }

  const total = (view) => [...regionScores[view].values()].reduce((sum, score) => sum + score, 0);
  const view = total("back") > total("front") ? "back" : "front";
  const primaryKeys = [...regionScores[view].keys()];

  return {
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
 * Where a card is drawn on the fan: `side`, how far it is from the middle and
 * to which side, in card steps, and `depth`, how far back it is. They are the
 * same distance, but for two cards and four.
 *
 * With two or four, one card is as far from the front one way round as the
 * other, and always waits to the right. The card that leaves to the left - or
 * comes from there - has to change side, so it goes round behind the others:
 * of two, after following the finger for half a step; of four, the card
 * furthest back, over a whole one, since it has further to go. By fanOffset
 * alone it would be on the left one frame and on the right the next. (Of six
 * that card is too far back to be seen.)
 */
export function fanPlace(index, position, count) {
  "worklet";

  const offset = fanOffset(index, position, count);
  const depth = Math.abs(offset);
  const sweep = count === 2 ? 0.5 : 1;
  const furthest = count / 2;
  const turn = furthest - sweep;

  if ((count !== 2 && count !== 4) || offset >= -turn) {
    return { side: offset, depth };
  }

  // From where it rests on the right to where it is on its way on the left: a
  // curve that starts still and ends at the finger's own speed.
  const way = (furthest - depth) / sweep;
  const squared = way * way;
  const cubed = squared * way;

  return {
    side:
      furthest - (furthest + turn) * (3 * squared - 2 * cubed) + sweep * (cubed - squared),
    depth,
  };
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
