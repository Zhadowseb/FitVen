// Is one session really two - the same exercises heavy one day and light the
// next? Pure, for Utils/splitGuess.js, which asks it about one group at a time.
// What counts as heavy and light is Utils/heavyLight.js.

import { alternates, readLevels, topWeight, writtenAs } from "./heavyLight";

// An exercise has to be in this much of the session to say anything about it: an
// accessory done now and then can go up and down by chance.
const MIN_PRESENCE = 0.75;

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
        const key = `${String(exercise.name).trim().toLocaleLowerCase()}|${writtenAs(exercise)}`;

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
