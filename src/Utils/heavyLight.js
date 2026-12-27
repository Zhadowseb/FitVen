// Which days of an exercise were heavy and which light, read off its weights.
// Pure. The one rule for it: the split guess (Utils/splitLoads.js) uses it, and
// any screen that tells heavy from light has to, so they cannot disagree.
//
// What it looks for is ALTERNATION: the top weight goes up and down between
// two levels, again and again. Everything else that moves a weight is not
// that: steady progress (one line, not two), a deload week or one bad day (too
// few, and in a row), reps climbing before the weight does (small steps). A
// warm-up never counts: the caller leaves those sets out.
//
// It looks HEAVY_LIGHT_DAYS back, and says nothing below
// HEAVY_LIGHT_MIN_SESSIONS sessions, three at each level.
//
// Weights are only compared with weights written the same way: "per_side" is
// another series than "total".

/**
 * How far back, in days. Far enough that a holiday does not erase it, close
 * enough that a split somebody has moved on from stops counting. The split
 * guess reads its history over the same days (workoutService).
 */
export const HEAVY_LIGHT_DAYS = 60;

const DAY_MS = 24 * 60 * 60 * 1000;

/** 'per_side' or 'total': the two ways a weight is written (Utils/weightMode.js). */
export const writtenAs = (exercise) => (exercise?.weightMode === "per_side" ? "per_side" : "total");

// Fewer than this at either level is a coincidence. The guess's own floor.
const MIN_AT_EACH_LEVEL = 3;
/** Below this many sessions with a weight it never says anything. */
export const HEAVY_LIGHT_MIN_SESSIONS = MIN_AT_EACH_LEVEL * 2;
// The two levels are at least this far apart: a jump in weight is a few
// percent, a light day is ten or more.
const MIN_GAP = Math.log(1.1);
// ... and this much further apart than the days inside a level are.
const GAP_TO_SPREAD = 2.5;
// Of the times it could change level, how often it did. A block of heavy weeks
// and then a block of light ones is progress or a deload, not a rotation.
const MIN_ALTERNATION = 0.6;

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The heaviest set of an exercise in one workout, or null without a weight. */
export function topWeight(exercise) {
  const weights = (exercise?.sets ?? []).map((set) => Number(set?.weight)).filter((weight) => weight > 0);

  return weights.length > 0 ? Math.max(...weights) : null;
}

/** Whether 1 (heavy) and -1 (light), oldest first, take turns. */
export function alternates(levels) {
  const high = levels.filter((level) => level > 0).length;
  const low = levels.length - high;

  if (Math.min(high, low) < MIN_AT_EACH_LEVEL) {
    return false;
  }

  let changes = 0;

  for (let index = 1; index < levels.length; index += 1) {
    changes += levels[index] !== levels[index - 1] ? 1 : 0;
  }

  return changes / Math.min(levels.length - 1, 2 * Math.min(high, low)) >= MIN_ALTERNATION;
}

/**
 * One exercise written one way, `[{ at, weight }]` oldest first.
 * -> { levels, gap }, a 1 (heavy) or -1 (light) for each point, or null.
 */
export function readLevels(points) {
  if (points.length < HEAVY_LIGHT_MIN_SESSIONS) {
    return null;
  }

  // Take the steady progress out first: what is left is above or below the line.
  const xs = points.map((point) => point.at);
  const ys = points.map((point) => Math.log(point.weight));
  const midX = mean(xs);
  const midY = mean(ys);
  const spreadX = xs.reduce((sum, x) => sum + (x - midX) ** 2, 0);
  const slope = spreadX > 0 ? xs.reduce((sum, x, i) => sum + (x - midX) * (ys[i] - midY), 0) / spreadX : 0;
  const rest = ys.map((y, i) => y - midY - slope * (xs[i] - midX));

  // The cut that leaves the two halves tightest.
  const sorted = [...rest].sort((left, right) => left - right);
  let best = null;

  for (let cut = MIN_AT_EACH_LEVEL; cut <= sorted.length - MIN_AT_EACH_LEVEL; cut += 1) {
    const low = sorted.slice(0, cut);
    const high = sorted.slice(cut);
    const within = [low, high].reduce((sum, side) => sum + side.reduce((all, value) => all + (value - mean(side)) ** 2, 0), 0);

    if (!best || within < best.within) {
      best = { within, gap: mean(high) - mean(low), limit: (sorted[cut - 1] + sorted[cut]) / 2 };
    }
  }

  const levels = rest.map((value) => (value > best.limit ? 1 : -1));

  return best.gap >= MIN_GAP && best.gap >= GAP_TO_SPREAD * Math.sqrt(best.within / rest.length) && alternates(levels)
    ? { levels, gap: best.gap }
    : null;
}

/**
 * One exercise's sessions, `[{ id, at, weightMode, sets: [{ weight }] }]` in
 * any order -> { heavy: [id], light: [id] }, or null for "cannot tell".
 * A session outside the period, without a weight, or written another way than
 * the ones that tell is in neither.
 */
export function heavyLightDays(sessions = [], { now = Date.now() } = {}) {
  const read = sessions
    .map((session) => ({ id: session.id, at: session.at, mode: writtenAs(session), weight: topWeight(session) }))
    .filter((point) => point.weight !== null && point.at <= now && point.at >= now - HEAVY_LIGHT_DAYS * DAY_MS)
    .sort((left, right) => left.at - right.at);
  const days = { heavy: [], light: [] };

  for (const mode of ["total", "per_side"]) {
    const points = read.filter((point) => point.mode === mode);

    readLevels(points)?.levels.forEach((level, index) => days[level > 0 ? "heavy" : "light"].push(points[index].id));
  }

  return days.heavy.length > 0 ? days : null;
}
