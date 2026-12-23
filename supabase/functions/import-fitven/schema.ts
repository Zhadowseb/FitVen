// The shape the model answers in, and the checks its answer has to pass
// before the app sees it. Pure - no Deno, no network - so
// scripts/test-ai-import-edge.js runs this file in Node.
//
// OUTPUT_SCHEMA goes to the API as structured output (output_config.format),
// so the answer always parses and has every field. The schema cannot say
// "at most 52 weeks" or "reps 0-100" (numeric limits are not supported
// there), so validateImportResult checks those, and an answer outside them is
// refused whole: the person is told it could not be read, never shown part of
// a program as if it were all of it.

import { isDay } from "./request.ts";

export const KINDS = ["program", "workouts", "history", "none"] as const;
export type Kind = (typeof KINDS)[number];
export const WEEKDAYS = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const;
export type Weekday = (typeof WEEKDAYS)[number];

export const LIMITS = {
  programWeeks: 52,
  workoutsPerDay: 4,
  exercisesPerWorkout: 20,
  setsPerExercise: 30,
  setCount: 20,
  workouts: 50,
  history: 400,
  warnings: 8,
  reps: 100,
  weightKg: 1000,
  weightLb: 2200,
  percent: 150,
  rpe: 10,
  weekRepeat: 12,
} as const;

const nullable = (schema: Record<string, unknown>, description: string) => ({
  anyOf: [schema, { type: "null" }],
  description,
});

const SET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["count", "reps", "weight", "percent_1rm", "rpe", "warmup", "amrap"],
  properties: {
    count: { type: "integer", description: "How many sets exactly like this in a row, 1-20. 4x5 at 100 is one entry with count 4." },
    reps: nullable({ type: "integer" }, "Reps per set, 0-100. For a range (8-10) the lower number, with the range in the exercise note. Null when the source gives none (a timed hold)."),
    weight: nullable({ type: "number" }, "The load as the source writes it, in `unit`. Null when the source gives none or gives a percentage instead."),
    percent_1rm: nullable({ type: "number" }, "Percent of one-rep max when the source prescribes it (75% -> 75), 1-150. Otherwise null."),
    rpe: nullable({ type: "number" }, "RPE 1-10 when the source gives one (RIR 2 -> RPE 8). Otherwise null."),
    warmup: { type: "boolean", description: "True for a warm-up set." },
    amrap: { type: "boolean", description: "True for as many reps as possible (AMRAP, 5+, max reps)." },
  },
};

const EXERCISE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["name", "weight_mode", "note", "sets"],
  properties: {
    name: { type: "string", description: "The name from the app's exercise list in the instructions when it is the same exercise; else the usual English gym name, plain: Bench Press, Squat, Lat Pulldown. Translate from other languages." },
    weight_mode: { type: "string", enum: ["total", "per_side"], description: "per_side when the weight is per dumbbell, per hand or per side; total otherwise." },
    note: nullable({ type: "string" }, "Short: a rep range, tempo, rest, superset partner or cue from the source. Null when there is none."),
    sets: { type: "array", items: SET_SCHEMA, description: "The working and warm-up sets, in order." },
  },
};

const WORKOUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["label", "exercises"],
  properties: {
    label: { type: "string", description: "The workout's name: as the source names it (Push A, Day 1, Upper), else a short one you give it." },
    exercises: { type: "array", items: { $ref: "#/$defs/exercise" } },
  },
};

export const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["kind", "title", "summary", "unit", "warnings", "program", "workouts", "history"],
  $defs: {
    exercise: EXERCISE_SCHEMA,
    workout: WORKOUT_SCHEMA,
  },
  properties: {
    kind: { type: "string", enum: KINDS as unknown as string[], description: "program: a plan over weeks to follow. workouts: one or more workouts to do, not tied to weeks. history: workouts already done, each with a date. none: no strength training in it." },
    title: { type: "string", description: "What this is, in a few words." },
    summary: { type: "string", description: "One sentence on what was found." },
    unit: { type: "string", enum: ["kg", "lb"], description: "The unit the source's weights are in. kg when it does not say." },
    warnings: { type: "array", items: { type: "string" }, description: "At most 8 short notes on what was unclear, guessed or left out (cardio, runs, unreadable parts)." },
    program: nullable(
      {
        type: "object",
        additionalProperties: false,
        required: ["name", "blocks"],
        properties: {
          name: { type: "string" },
          blocks: {
            type: "array",
            description: "Blocks (phases, mesocycles) in order. A program without phases is one block.",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["focus", "weeks"],
              properties: {
                focus: nullable({ type: "string" }, "The block's focus as the source says it (Hypertrophy, Strength, Deload). Null if none."),
                weeks: {
                  type: "array",
                  description: "The block's weeks in order.",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["repeat", "days"],
                    properties: {
                      repeat: { type: "integer", description: "How many weeks in a row are exactly this week, 1-12. Use it instead of writing the same week again." },
                      days: {
                        type: "array",
                        items: {
                          type: "object",
                          additionalProperties: false,
                          required: ["weekday", "workouts"],
                          properties: {
                            weekday: { type: "string", enum: WEEKDAYS as unknown as string[], description: "When the source says Day 1, Day 2, ... spread them over the week: 3 days -> Monday, Wednesday, Friday." },
                            workouts: { type: "array", items: { $ref: "#/$defs/workout" } },
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
      "The program when kind is program, else null."
    ),
    workouts: { type: "array", items: { $ref: "#/$defs/workout" }, description: "The workouts when kind is workouts, else empty." },
    history: {
      type: "array",
      description: "The workouts done when kind is history, oldest first, else empty.",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["date", "workout"],
        properties: {
          date: { type: "string", format: "date", description: "The day it was done, YYYY-MM-DD." },
          workout: { $ref: "#/$defs/workout" },
        },
      },
    },
  },
};

/* -------------------------------------------------------------- types -- */

export type ImportSet = {
  count: number;
  reps: number | null;
  weight: number | null;
  percent_1rm: number | null;
  rpe: number | null;
  warmup: boolean;
  amrap: boolean;
};
export type ImportExercise = {
  name: string;
  weight_mode: "total" | "per_side";
  note: string | null;
  sets: ImportSet[];
};
export type ImportWorkout = { label: string; exercises: ImportExercise[] };
export type ImportWeek = { repeat: number; days: { weekday: Weekday; workouts: ImportWorkout[] }[] };
export type ImportProgram = { name: string; blocks: { focus: string | null; weeks: ImportWeek[] }[] };
export type ImportResult = {
  kind: Kind;
  title: string;
  summary: string;
  unit: "kg" | "lb";
  warnings: string[];
  program: ImportProgram | null;
  workouts: ImportWorkout[];
  history: { date: string; workout: ImportWorkout }[];
};

export type Checked = { ok: true; result: ImportResult } | { ok: false; reason: string };

/* ------------------------------------------------------------- checks -- */

class Refused extends Error {
  reason: string;

  constructor(reason: string) {
    super(reason);
    this.reason = reason;
  }
}

type Json = Record<string, unknown>;

function isRecord(value: unknown): value is Json {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

// A display string: trimmed and at most `max` characters. Not training data,
// so cutting it changes nothing that is saved.
function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function optionalText(value: unknown, max: number): string | null {
  const result = text(value, max);

  return result ? result : null;
}

function number(value: unknown, min: number, max: number, reason: string, integer = false): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max) {
    throw new Refused(reason);
  }

  if (integer && !Number.isInteger(value)) {
    throw new Refused(reason);
  }

  return value;
}

function checkSet(raw: unknown, unit: "kg" | "lb"): ImportSet {
  if (!isRecord(raw)) {
    throw new Refused("set");
  }

  const count = number(raw.count ?? 1, 1, LIMITS.setCount, "set_count", true) ?? 1;

  return {
    count,
    reps: number(raw.reps, 0, LIMITS.reps, "reps", true),
    weight: number(raw.weight, 0, unit === "lb" ? LIMITS.weightLb : LIMITS.weightKg, "weight"),
    percent_1rm: number(raw.percent_1rm, 1, LIMITS.percent, "percent"),
    rpe: number(raw.rpe, 1, LIMITS.rpe, "rpe"),
    warmup: raw.warmup === true,
    amrap: raw.amrap === true,
  };
}

function emptySet(): ImportSet {
  return { count: 1, reps: null, weight: null, percent_1rm: null, rpe: null, warmup: false, amrap: false };
}

function checkExercise(raw: unknown, unit: "kg" | "lb"): ImportExercise | null {
  if (!isRecord(raw)) {
    throw new Refused("exercise");
  }

  const name = text(raw.name, 80);

  if (!name) {
    return null;
  }

  // An exercise the source names without sets (a list of exercises) still
  // comes in, with one set to fill in.
  const sets = list(raw.sets).map((set) => checkSet(set, unit));
  const checkedSets = sets.length ? sets : [emptySet()];

  if (checkedSets.reduce((sum, set) => sum + set.count, 0) > LIMITS.setsPerExercise) {
    throw new Refused("sets_per_exercise");
  }

  return {
    name,
    weight_mode: raw.weight_mode === "per_side" ? "per_side" : "total",
    note: optionalText(raw.note, 300),
    sets: checkedSets,
  };
}

// A workout with no exercises left (a cardio day, a rest day) is dropped;
// the model is told to say so in a warning.
function checkWorkout(raw: unknown, unit: "kg" | "lb"): ImportWorkout | null {
  if (!isRecord(raw)) {
    throw new Refused("workout");
  }

  const exercises = list(raw.exercises)
    .map((exercise) => checkExercise(exercise, unit))
    .filter((exercise): exercise is ImportExercise => exercise !== null);

  if (!exercises.length) {
    return null;
  }

  if (exercises.length > LIMITS.exercisesPerWorkout) {
    throw new Refused("exercises_per_workout");
  }

  return { label: text(raw.label, 60) || "Workout", exercises };
}

function checkProgram(raw: unknown, unit: "kg" | "lb"): ImportProgram {
  if (!isRecord(raw)) {
    throw new Refused("program");
  }

  let totalWeeks = 0;
  let totalWorkouts = 0;
  const blocks = list(raw.blocks).map((block) => {
    if (!isRecord(block)) {
      throw new Refused("block");
    }

    const weeks = list(block.weeks).map((week) => {
      if (!isRecord(week)) {
        throw new Refused("week");
      }

      const repeat = number(week.repeat ?? 1, 1, LIMITS.weekRepeat, "repeat", true) ?? 1;
      const seen = new Set<string>();
      const days = list(week.days).map((day) => {
        if (!isRecord(day) || !(WEEKDAYS as readonly unknown[]).includes(day.weekday)) {
          throw new Refused("weekday");
        }

        if (seen.has(day.weekday as string)) {
          throw new Refused("weekday_twice");
        }

        seen.add(day.weekday as string);

        const workouts = list(day.workouts)
          .map((workout) => checkWorkout(workout, unit))
          .filter((workout): workout is ImportWorkout => workout !== null);

        if (workouts.length > LIMITS.workoutsPerDay) {
          throw new Refused("workouts_per_day");
        }

        totalWorkouts += workouts.length * repeat;

        return { weekday: day.weekday as Weekday, workouts };
      });

      totalWeeks += repeat;

      return { repeat, days: days.filter((day) => day.workouts.length > 0) };
    });

    return { focus: optionalText(block.focus, 60), weeks };
  });

  if (totalWeeks > LIMITS.programWeeks) {
    throw new Refused("program_weeks");
  }

  if (!blocks.length || totalWorkouts === 0) {
    throw new Refused("program_empty");
  }

  return { name: text(raw.name, 80) || "Imported program", blocks: blocks.filter((block) => block.weeks.length > 0) };
}

export function validateImportResult(raw: unknown, localDate: string): Checked {
  try {
    if (!isRecord(raw) || !(KINDS as readonly unknown[]).includes(raw.kind)) {
      throw new Refused("kind");
    }

    const kind = raw.kind as Kind;
    const unit = raw.unit === "lb" ? "lb" : "kg";
    const result: ImportResult = {
      kind,
      title: text(raw.title, 120),
      summary: text(raw.summary, 400),
      unit,
      warnings: list(raw.warnings)
        .map((warning) => text(warning, 300))
        .filter(Boolean)
        .slice(0, LIMITS.warnings),
      program: null,
      workouts: [],
      history: [],
    };

    if (kind === "program") {
      result.program = checkProgram(raw.program, unit);
    } else if (kind === "workouts") {
      result.workouts = list(raw.workouts)
        .map((workout) => checkWorkout(workout, unit))
        .filter((workout): workout is ImportWorkout => workout !== null);

      if (!result.workouts.length) {
        throw new Refused("workouts_empty");
      }

      if (result.workouts.length > LIMITS.workouts) {
        throw new Refused("workouts_count");
      }
    } else if (kind === "history") {
      result.history = list(raw.history)
        .map((entry) => {
          if (!isRecord(entry) || !isDay(entry.date) || (entry.date as string) > localDate) {
            throw new Refused("history_date");
          }

          const workout = checkWorkout(entry.workout, unit);

          return workout ? { date: entry.date as string, workout } : null;
        })
        .filter((entry): entry is { date: string; workout: ImportWorkout } => entry !== null)
        .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

      if (!result.history.length) {
        throw new Refused("history_empty");
      }

      if (result.history.length > LIMITS.history) {
        throw new Refused("history_count");
      }
    }

    return { ok: true, result };
  } catch (error) {
    if (error instanceof Refused) {
      return { ok: false, reason: error.reason };
    }

    throw error;
  }
}
