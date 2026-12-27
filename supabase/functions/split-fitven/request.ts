// What a request to split-fitven may contain, checked. Pure - no Deno, no
// network - so scripts/test-split-ai-edge.js runs this file in Node.
//
// Every field is read by name and copied: a user id, a note or anything else
// a client might add never gets past this file. A workout is known by a
// number made up for the request (`n`), never by an id from the database.

export const LANGUAGES = ["en", "da", "sv", "nb", "de", "fr", "es"] as const;
export type Language = (typeof LANGUAGES)[number];

// The app keeps to the same numbers (src/Utils/splitRequest.js). A request
// past them is refused, not cut.
export const LIMITS = {
  minWorkouts: 6,
  workouts: 60,
  exercises: 12,
  setGroups: 6,
  name: 60,
  // All of it as the model gets it. With the prompt about 25,000 tokens.
  text: 60_000,
} as const;

export type SetGroup = { count: number; reps: number | null; weight: number | null };
export type Exercise = { name: string; perSide: boolean; sets: SetGroup[] };
export type Workout = { n: number; date: string; name: string | null; exercises: Exercise[] };

export type ParsedSplit =
  | { ok: true; workouts: Workout[]; language: Language }
  | { ok: false; reason: string };

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json => !!value && typeof value === "object" && !Array.isArray(value);

/** One line of text: no control characters, no line breaks, cut at `max`. */
export function oneLine(value: unknown, max: number): string {
  return typeof value === "string"
    ? value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, max).trim()
    : "";
}

function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const ms = Date.parse(`${value}T00:00:00Z`);

  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;

// null for a number that was not given; undefined for one that is wrong.
function optional(value: unknown, max: number): number | null | undefined {
  if (value === null || value === undefined) {
    return null;
  }

  return inRange(value, 0, max) ? Math.round(value * 100) / 100 : undefined;
}

function readSets(raw: unknown): SetGroup[] | null {
  if (!Array.isArray(raw) || raw.length > LIMITS.setGroups) {
    return null;
  }

  const sets: SetGroup[] = [];

  for (const item of raw) {
    const reps = isRecord(item) ? optional(item.reps, 1000) : undefined;
    const weight = isRecord(item) ? optional(item.weight, 2000) : undefined;

    if (!isRecord(item) || reps === undefined || weight === undefined || !inRange(item.count, 1, 100) || !Number.isInteger(item.count)) {
      return null;
    }

    sets.push({ count: item.count, reps, weight });
  }

  return sets;
}

function readExercises(raw: unknown): Exercise[] | null {
  if (!Array.isArray(raw) || !raw.length || raw.length > LIMITS.exercises) {
    return null;
  }

  const exercises: Exercise[] = [];

  for (const item of raw) {
    const name = isRecord(item) ? oneLine(item.name, LIMITS.name) : "";
    const sets = isRecord(item) ? readSets(item.sets) : null;

    if (!isRecord(item) || !name || !sets || (item.weight_mode !== "total" && item.weight_mode !== "per_side")) {
      return null;
    }

    exercises.push({ name, perSide: item.weight_mode === "per_side", sets });
  }

  return exercises;
}

export function parseSplit(body: Json): ParsedSplit {
  if (!Array.isArray(body.workouts) || body.workouts.length < LIMITS.minWorkouts || body.workouts.length > LIMITS.workouts) {
    return { ok: false, reason: "workout_count" };
  }

  const workouts: Workout[] = [];
  const seen = new Set<number>();

  for (const item of body.workouts) {
    if (!isRecord(item) || !inRange(item.n, 1, 999) || !Number.isInteger(item.n) || seen.has(item.n)) {
      return { ok: false, reason: "workout_number" };
    }

    const exercises = readExercises(item.exercises);

    if (!isDay(item.date) || !exercises) {
      return { ok: false, reason: isDay(item.date) ? "exercises" : "date" };
    }

    seen.add(item.n);
    workouts.push({ n: item.n, date: item.date, name: oneLine(item.name, LIMITS.name) || null, exercises });
  }

  // Oldest first, whatever order they came in: the model reads a history.
  workouts.sort((left, right) => left.date.localeCompare(right.date) || left.n - right.n);

  if (renderWorkouts(workouts).length > LIMITS.text) {
    return { ok: false, reason: "too_long" };
  }

  const language = (LANGUAGES as readonly unknown[]).includes(body.language) ? (body.language as Language) : "en";

  return { ok: true, workouts, language };
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The history as the model reads it: a line a workout, names in quotes. */
export function renderWorkouts(workouts: Workout[]): string {
  return workouts
    .map((workout) => {
      const day = WEEKDAYS[new Date(`${workout.date}T00:00:00Z`).getUTCDay()];
      const exercises = workout.exercises.map((exercise) => {
        const sets = exercise.sets.map((set) => `${set.count}x${set.reps ?? "?"}${set.weight === null ? "" : `@${set.weight}`}`);

        return `${JSON.stringify(exercise.name)}${exercise.perSide ? " per_side" : ""} ${sets.join(",")}`.trim();
      });

      return `#${workout.n} ${workout.date} ${day} ${workout.name ? JSON.stringify(workout.name) : "(no name)"}: ${exercises.join("; ")}`;
    })
    .join("\n");
}
