// The one model call of split recognition: which model, what it is asked, and
// what it costs. Pure apart from the fetch it is handed, so the tests and
// scripts/eval-ai-split.js send exactly what the function sends.

import { createMessage } from "../ask-fitven/anthropic.ts";
import type { Deadline, FetchFn } from "../ask-fitven/anthropic.ts";
import { ANSWER_SCHEMA } from "./answer.ts";
import { buildSplitPrompt } from "./prompt.ts";
import { renderWorkouts } from "./request.ts";
import type { Language, Workout } from "./request.ts";

export type EnvReader = (name: string) => string | undefined;

// US dollars per million tokens, which is millionths of a dollar per token.
// Thinking is billed as output. Only a model in this list can be used. Haiku's
// price is for a prompt under 100,000 tokens, which this always is.
// (The claude-api reference, 10 Dec 2026.)
export const PRICES: Record<string, { input: number; output: number }> = {
  "claude-haiku-5-5": { input: 0.1, output: 0.5 },
  "claude-sonnet-5-6": { input: 2, output: 10 },
  "claude-opus-5-6": { input: 4, output: 20 },
};

// Not measured yet: scripts/eval-ai-split.js compares them.
export const DEFAULT_MODEL = "claude-sonnet-5-6";
export const DEFAULT_EFFORT = "medium";
export const EFFORTS = ["low", "medium", "high"];
// Holds the thinking too. The answer itself is a few hundred tokens.
export const MAX_OUTPUT_TOKENS = 8000;

/** SPLIT_MODEL and SPLIT_EFFORT replace the defaults without a deploy. */
export function modelFor(env: EnvReader): { model: string; effort: string } {
  const model = (env("SPLIT_MODEL") ?? "").trim();
  const effort = (env("SPLIT_EFFORT") ?? "").trim();

  return {
    model: Object.hasOwn(PRICES, model) ? model : DEFAULT_MODEL,
    effort: EFFORTS.includes(effort) ? effort : DEFAULT_EFFORT,
  };
}

/** What a call cost, in millionths of a dollar. Nothing is cached. */
export function costOf(model: string, inputTokens: number, outputTokens: number): number {
  return Math.ceil(inputTokens * PRICES[model].input + outputTokens * PRICES[model].output);
}

export function buildRequest(options: { model: string; effort: string; language: Language; workouts: Workout[] }) {
  return {
    model: options.model,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: buildSplitPrompt(options.language),
    output_config: { effort: options.effort, format: { type: "json_schema", schema: ANSWER_SCHEMA } },
    messages: [{ role: "user", content: `<history>\n${renderWorkouts(options.workouts)}\n</history>` }],
  };
}

export type ModelReply = { raw: unknown; problem: string | null; inputTokens: number; outputTokens: number };

/** Asks once. Throws ProviderError when there is no answer at all. */
export async function askForSplit(
  provider: { fetchFn: FetchFn; apiKey: string; timeoutMs: number; deadline?: Deadline },
  request: ReturnType<typeof buildRequest>
): Promise<ModelReply> {
  const response = await createMessage(provider, request);
  const spent = { inputTokens: response.inputTokens, outputTokens: response.outputTokens };

  // max_tokens, refusal and schema_enforcement_failed all come as a 200.
  if (response.stopReason !== "end_turn") {
    return { raw: null, problem: `stop_${response.stopReason || "unknown"}`, ...spent };
  }

  const texts = response.content.filter((block) => block.type === "text" && typeof block.text === "string");

  try {
    return { raw: JSON.parse(String(texts[texts.length - 1]?.text ?? "")), problem: null, ...spent };
  } catch {
    return { raw: null, problem: "not_json", ...spent };
  }
}
