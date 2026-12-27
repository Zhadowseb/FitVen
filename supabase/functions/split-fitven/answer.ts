// The shape the model answers in, and the check its answer has to pass. Pure.
//
// ANSWER_SCHEMA goes to the API as structured output, so the answer parses and
// has every field. What a schema cannot say is checked here, and an answer
// that breaks one rule is thrown away whole: the app then uses its own guess
// (src/Utils/splitGuess.js), which is better than a repaired answer.

import { oneLine } from "./request.ts";

export const MIN_SESSIONS = 2;
export const MAX_SESSIONS = 6;
export const MAX_NAME = 40;
export const MAX_REASON = 160;

export type SplitSession = { name: string; load: "heavy" | "light" | null; reason: string; workouts: number[] };
export type SplitAnswer = { clear: boolean; sessions: SplitSession[] };
export type CheckedAnswer = { ok: true; answer: SplitAnswer } | { ok: false; reason: string };

export const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["clear", "sessions"],
  properties: {
    clear: { type: "boolean", description: "False when there is no clear split; sessions is then empty." },
    sessions: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "load", "reason", "workouts"],
        properties: {
          name: { type: "string" },
          load: { anyOf: [{ type: "string", enum: ["heavy", "light"] }, { type: "null" }] },
          reason: { type: "string" },
          workouts: { type: "array", items: { type: "integer" }, description: "The numbers of the workouts in this session." },
        },
      },
    },
  },
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

export function checkAnswer(raw: unknown, sent: number[]): CheckedAnswer {
  const wrong = (reason: string): CheckedAnswer => ({ ok: false, reason });

  if (!isRecord(raw) || typeof raw.clear !== "boolean" || !Array.isArray(raw.sessions)) {
    return wrong("shape");
  }

  if (!raw.clear) {
    return raw.sessions.length === 0 ? { ok: true, answer: { clear: false, sessions: [] } } : wrong("unclear_with_sessions");
  }

  if (raw.sessions.length < MIN_SESSIONS || raw.sessions.length > MAX_SESSIONS) {
    return wrong("session_count");
  }

  const known = new Set(sent);
  const used = new Set<number>();
  const names = new Set<string>();
  const sessions: SplitSession[] = [];

  for (const item of raw.sessions) {
    if (!isRecord(item) || !Array.isArray(item.workouts) || typeof item.name !== "string" || typeof item.reason !== "string") {
      return wrong("shape");
    }

    const name = oneLine(item.name, MAX_NAME + 1);
    const reason = oneLine(item.reason, MAX_REASON + 1);

    if (!name || name.length > MAX_NAME || reason.length > MAX_REASON) {
      return wrong("text_length");
    }

    if (names.has(name.toLowerCase())) {
      return wrong("same_name");
    }

    if (item.load !== null && item.load !== "heavy" && item.load !== "light") {
      return wrong("load");
    }

    if (!item.workouts.length) {
      return wrong("empty_session");
    }

    for (const n of item.workouts) {
      if (typeof n !== "number" || !known.has(n)) {
        return wrong("unknown_workout");
      }

      if (used.has(n)) {
        return wrong("workout_twice");
      }

      used.add(n);
    }

    names.add(name.toLowerCase());
    sessions.push({ name, load: item.load, reason, workouts: item.workouts as number[] });
  }

  return { ok: true, answer: { clear: true, sessions } };
}
