// What the app sends to have its split recognised by AI, and how the answer is
// read. Pure. The cloud half is supabase/functions/split-fitven/, the contract
// docs/AI-SPLIT.md.
//
// Only the training itself is sent: a number made up for the request, the
// day, the name when somebody gave one, exercises, sets, reps and weights. No
// user id, no workout id, no note.

import { describeGroups, splitWorkoutName } from "./splitGuess";

// The function refuses more than this (request.ts LIMITS); the app cuts to it.
export const SPLIT_REQUEST_LIMITS = Object.freeze({
  minWorkouts: 6,
  workouts: 60,
  exercises: 12,
  setGroups: 6,
  name: 60,
  // The body as JSON is longer than the text the function counts, so a body
  // under this is always under the function's own limit.
  text: 60000,
});
const MIN_SESSIONS = 2;
const MAX_SESSIONS = 6;

const numberOrNull = (value) => {
  const number = value === null || value === undefined || value === "" ? NaN : Number(value);

  return Number.isFinite(number) && number >= 0 ? number : null;
};

/**
 * The workouts with `exercises: [{ name, weightMode, sets: [{ count, reps,
 * weight }] }]`, from weightliftingRepository.getWorkingSetsOfWorkouts rows.
 * Equal sets in a row are one entry with a count.
 */
export function withLoads(workouts, rows) {
  const byWorkout = new Map();

  for (const row of rows) {
    const exercises = byWorkout.get(row.workout_id) ?? new Map();
    const exercise = exercises.get(row.exercise_instance_id) ?? {
      name: String(row.exercise_name ?? ""),
      weightMode: row.weight_mode === "per_side" ? "per_side" : "total",
      sets: [],
    };
    const [reps, weight] = [numberOrNull(row.reps), numberOrNull(row.weight)];
    const last = exercise.sets[exercise.sets.length - 1];

    if (last && last.reps === reps && last.weight === weight) {
      last.count += 1;
    } else if (reps !== null || weight !== null) {
      exercise.sets.push({ count: 1, reps, weight });
    }

    exercises.set(row.exercise_instance_id, exercise);
    byWorkout.set(row.workout_id, exercises);
  }

  return workouts.map((workout) => ({ ...workout, exercises: [...(byWorkout.get(workout.workoutId)?.values() ?? [])] }));
}

function isoDay(at) {
  const date = new Date(at);

  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");
}

/**
 * `history` as workoutService.getSplitHistory gives it, newest first.
 * -> { body, idByNumber }, or null with too little to say anything about.
 */
export function buildSplitRequest(history, { language = "en" } = {}) {
  const limits = SPLIT_REQUEST_LIMITS;
  const usable = history
    .map((workout) => ({ ...workout, exercises: workout.exercises.filter((exercise) => exercise.name.trim()) }))
    .filter((workout) => workout.exercises.length > 0)
    .slice(0, limits.workouts)
    .reverse();
  const write = (list) => ({
    action: "recognise",
    language,
    workouts: list.map((workout, index) => ({
      n: index + 1,
      date: isoDay(workout.at),
      name: splitWorkoutName(workout) || /\d/.test(workout.name ?? "") ? String(workout.name).trim().slice(0, limits.name) : null,
      exercises: workout.exercises.slice(0, limits.exercises).map((exercise) => ({
        name: exercise.name.trim().slice(0, limits.name),
        weight_mode: exercise.weightMode,
        sets: exercise.sets.slice(0, limits.setGroups),
      })),
    })),
  });
  let sent = usable;

  // The oldest go first when it is too much.
  while (sent.length >= limits.minWorkouts && JSON.stringify(write(sent)).length > limits.text) {
    sent = sent.slice(Math.ceil(sent.length / 10));
  }

  return sent.length >= limits.minWorkouts
    ? { body: write(sent), idByNumber: new Map(sent.map((workout, index) => [index + 1, workout.workoutId])) }
    : null;
}

/**
 * The function's answer as the split's groups (Utils/splitGuess.js's shape,
 * with `reason`). [] when it said there is no clear split; null when the
 * answer breaks a rule, and then all of it is thrown away. The function checks
 * the same: this is the app not relying on it.
 */
export function readSplitAnswer(answer, { history, idByNumber, now }) {
  if (answer?.clear === false) {
    return [];
  }

  const sessions = answer?.clear === true && Array.isArray(answer.sessions) ? answer.sessions : [];

  if (sessions.length < MIN_SESSIONS || sessions.length > MAX_SESSIONS) {
    return null;
  }

  const byId = new Map(history.map((workout) => [workout.workoutId, workout]));
  const used = new Set();
  const groups = [];

  for (const session of sessions) {
    const numbers = Array.isArray(session?.workouts) ? session.workouts : [];
    const name = typeof session?.name === "string" ? session.name.trim() : "";

    if (!name || name.length > 40 || !numbers.length || numbers.some((n) => !idByNumber.has(n) || used.has(n)) || new Set(numbers).size !== numbers.length) {
      return null;
    }

    numbers.forEach((n) => used.add(n));
    groups.push({
      label: name,
      load: session.load === "heavy" || session.load === "light" ? session.load : null,
      reason: typeof session.reason === "string" ? session.reason.trim().slice(0, 160) : "",
      workouts: numbers.map((n) => byId.get(idByNumber.get(n))).sort((left, right) => left.at - right.at),
    });
  }

  return describeGroups(groups, { now }).map((group, index) => ({ ...group, reason: groups[index].reason }));
}
