// What split-fitven does for a request once the caller is known. The database
// calls, fetch, the environment, the clock and the log are handed in, so
// scripts/test-split-ai-edge.js runs the whole flow in Node against fakes.
// ./index.ts is the Deno glue.
//
// The order: the request is checked, then the key, then the yes, and only
// then is a use counted - so nothing that was never going to be answered is
// counted. A call that gave no usable answer gives the use back, but not the
// attempt: the provider was paid all the same, and attempts have a limit of
// their own (public.ai_split_limits). What a call cost is written down
// whatever came of it.

import { ProviderError } from "../ask-fitven/anthropic.ts";
import type { FetchFn, RpcFn } from "../ask-fitven/anthropic.ts";
import { checkAnswer } from "./answer.ts";
import { askForSplit, buildRequest, costOf, modelFor } from "./model.ts";
import type { EnvReader } from "./model.ts";
import { parseSplit } from "./request.ts";

export const TIMEOUT_MS = 90_000;

export type LogFields = {
  requestId: string;
  event: string;
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  status?: number;
  errorKind?: string;
};

export type SplitDeps = {
  requestId: string;
  // As the caller.
  rpc: RpcFn;
  // public.ai_split_finish, with the service role: the cost in millionths of a
  // dollar, and whether the use is given back. Throws when it cannot.
  finish: (month: string, cost: number, giveBack: boolean) => Promise<void>;
  fetchFn: FetchFn;
  env: EnvReader;
  now: () => number;
  log: (fields: LogFields) => void;
};

export type Usage = { month: string; used: number; limit: number; available: boolean };
export type Reply = { status: number; body: Record<string, unknown> };

const failure = (status: number, code: string, extra: Record<string, unknown> = {}): Reply => ({
  status,
  body: { error: code, ...extra },
});

async function call(deps: SplitDeps, name: string): Promise<{ value: unknown } | null> {
  try {
    const { data, error } = await deps.rpc(name);

    return error ? null : { value: Array.isArray(data) ? data[0] : data };
  } catch {
    return null;
  }
}

function readUsage(value: unknown): Usage | null {
  const record = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;

  return typeof record.month === "string" && typeof record.used === "number" && typeof record.limit === "number"
    ? { month: record.month, used: record.used, limit: record.limit, available: record.available === true }
    : null;
}

export async function handleUsage(deps: SplitDeps): Promise<Reply> {
  const usage = readUsage((await call(deps, "public.ai_split_usage"))?.value);

  return usage ? { status: 200, body: { usage } } : failure(500, "error");
}

export async function handleRecognise(deps: SplitDeps, body: Record<string, unknown>): Promise<Reply> {
  const startedAt = deps.now();
  const parsed = parseSplit(body);

  if (!parsed.ok) {
    return failure(400, "bad_request", { reason: parsed.reason });
  }

  const apiKey = (deps.env("ANTHROPIC_API_KEY") ?? "").trim();

  if (!apiKey) {
    deps.log({ requestId: deps.requestId, event: "split", status: 503, errorKind: "no_api_key" });

    return failure(503, "unavailable");
  }

  const consent = await call(deps, "public.ai_get_consent");

  if (!consent) {
    return failure(500, "error");
  }

  if (!consent.value) {
    return failure(403, "consent_required");
  }

  const claimed = (await call(deps, "public.ai_split_claim"))?.value as Record<string, unknown> | null | undefined;
  const usage = readUsage(claimed);

  if (!claimed || !usage) {
    return failure(500, "error");
  }

  if (claimed.allowed !== true) {
    deps.log({ requestId: deps.requestId, event: "split", status: 429 });

    return failure(429, "quota_exceeded", { usage });
  }

  // From here a use is counted: every way out goes through `done`, once.
  const { model, effort } = modelFor(deps.env);
  let tokens = { inputTokens: 0, outputTokens: 0 };
  const done = async (reply: Reply, errorKind?: string): Promise<Reply> => {
    const giveBack = reply.status !== 200;
    const event = giveBack ? "split_failed" : "split";

    try {
      await deps.finish(usage.month, costOf(model, tokens.inputTokens, tokens.outputTokens), giveBack);
    } catch {
      deps.log({ requestId: deps.requestId, event: "finish_failed", errorKind: "finish" });
    }

    deps.log({ requestId: deps.requestId, event, model, ...tokens, status: reply.status, errorKind });

    return reply;
  };

  try {
    const reply = await askForSplit(
      { fetchFn: deps.fetchFn, apiKey, timeoutMs: TIMEOUT_MS, deadline: { now: deps.now, at: startedAt + TIMEOUT_MS } },
      buildRequest({ model, effort, language: parsed.language, workouts: parsed.workouts })
    );

    tokens = { inputTokens: reply.inputTokens, outputTokens: reply.outputTokens };

    const checked = reply.problem
      ? { ok: false as const, reason: reply.problem }
      : checkAnswer(reply.raw, parsed.workouts.map((workout) => workout.n));

    return checked.ok
      ? await done({ status: 200, body: { ...checked.answer, usage } })
      : await done(failure(422, "no_answer"), checked.reason);
  } catch (caught) {
    // Only a fixed word is kept, never error.message, which could hold anything.
    if (caught instanceof ProviderError) {
      return await done(caught.unavailable ? failure(503, "unavailable") : failure(502, "provider_error"), caught.kind);
    }

    return await done(failure(500, "error"), "internal");
  }
}

export async function dispatch(deps: SplitDeps, body: Record<string, unknown>): Promise<Reply> {
  if (body.action === "usage") {
    return await handleUsage(deps);
  }

  return body.action === "recognise" ? await handleRecognise(deps, body) : failure(400, "bad_request");
}
