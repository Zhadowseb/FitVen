// Is one session really two - the same exercises heavy one day and light the
// next? Pure, for Utils/splitGuess.js, which asks it about one group at a time.
//
// What it looks for is ALTERNATION: the top weight of an exercise goes up and
// down between two levels, again and again. Everything else that moves a
// weight is not that: steady progress (one line, not two), a deload week or
// one bad day (too few, and in a row), reps climbing before the weight does
// (small steps). A warm-up never counts: the caller leaves those sets out.
//
// Weights are only compared with weights written the same way: an exercise
// logged "per_side" is another series than the same one logged "total".

// Fewer than this at either level is a coincidence. The guess's own floor.
const MIN_AT_EACH_LEVEL = 3;
// The two levels are at least this far apart: a jump in weight is a few
// percent, a light day is ten or more.
const MIN_GAP = Math.log(1.1);
// ... and this much further apart than the days inside a level are.
const GAP_TO_SPREAD = 2.5;
// Of the times it could change level, how often it did. A block of heavy weeks
// and then a block of light ones is progress or a deload, not a rotation.
const MIN_ALTERNATION = 0.6;

// An exercise has to be in this much of the session to say anything about it: an
// accessory done now and then can go up and down by chance.
const MIN_PRESENCE = 0.75;

const mean = (values) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** The heaviest set of an exercise in one workout, or null without a weight. */
export function topWeight(exercise) {
  const weights = (exercise?.sets ?? []).map((set) => Number(set?.weight)).filter((weight) => weight > 0);

  return weights.length > 0 ? Math.max(...weights) : null;
}

function alternates(levels) {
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

// One exercise over time -> 1 (heavy) or -1 (light) for each point, or null.
function readLevels(points) {
  if (points.length < MIN_AT_EACH_LEVEL * 2) {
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
 * `workouts` are one session's, oldest first, each with
 * `exercises: [{ name, weightMode, sets: [{ weight }] }]`.
 * -> { heavy, light }, the same workouts in two lists, or null when it is one
 * session. "Heavy" is the heavy day of the exercise that shows it best: a day
 * can be heavy for the squat and light for the bench.
 */
export function splitByLoad(workouts = []) {
  const series = new Map();

  workouts.forEach((workout, index) => {
    for (const exercise of workout.exercises ?? []) {
      const weight = topWeight(exercise);

      if (weight !== null) {
        const key = `${String(exercise.name).trim().toLocaleLowerCase()}|${exercise.weightMode === "per_side" ? "per_side" : "total"}`;

        series.set(key, [...(series.get(key) ?? []), { index, at: workout.at, weight }]);
      }
    }
  });

  const read = [...series.values()]
    .filter((points) => points.length >= workouts.length * MIN_PRESENCE)
    .map((points) => ({ points, ...readLevels(points) }))
    .filter((entry) => entry.levels)
    .sort((left, right) => right.points.length - left.points.length || right.gap - left.gap);

  if (read.length === 0) {
    return null;
  }

  const votes = workouts.map(() => 0);

  for (const { points, levels } of read) {
    // Heavy squats on the light bench day: turned round, so the days agree.
    const agreement = points.reduce((sum, point, i) => sum + Math.sign(votes[point.index]) * levels[i], 0);

    points.forEach((point, i) => {
      votes[point.index] += agreement < 0 ? -levels[i] : levels[i];
    });
  }

  // Judged on the days that say something, before the others are filled in.
  if (!alternates(votes.filter((vote) => vote !== 0).map(Math.sign))) {
    return null;
  }

  // A day without any of the exercises that tell belongs to neither for sure:
  // it goes to the level the day before it did not have.
  const levels = [];

  votes.forEach((vote, index) => levels.push(vote === 0 ? -(levels[index - 1] ?? -1) : Math.sign(vote)));

  return { heavy: workouts.filter((_, i) => levels[i] > 0), light: workouts.filter((_, i) => levels[i] < 0) };
}
