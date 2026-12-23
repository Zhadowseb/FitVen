// What import-fitven does for a request once the caller is known: usage and
// parse, in the order the contract (docs/AI-IMPORT.md) gives.
//
// Pure as far as Deno and Supabase go - the database call, the refund, fetch,
// the environment, the clock and the log are handed in - so
// scripts/test-ai-import-edge.js runs the whole flow in Node against fakes:
// the order of consent, claim and model call, that an import is refunded
// exactly once when it gives the person nothing, and that what it cost is kept
// all the same. ./index.ts is the Deno glue.
//
// The model call is Ask FitVen's (../ask-fitven/anthropic.ts createMessage):
// one call, no tools, the answer as structured output. No fallback model: a
// refusal is told to the person, so one import is never two paid calls.
//
// What can go wrong with the input goes wrong before anything is counted: the
// platform can end a function without a word, and then nothing is given back.

import { createMessage, ProviderError } from "../ask-fitven/anthropic.ts";
import type { FetchFn, RpcFn } from "../ask-fitven/anthropic.ts";
import {
  costOf,
  countInputTokens,
  DEFAULT_MODEL,
  MAX_INPUT_TOKENS,
  MAX_OUTPUT_TOKENS,
  PRICES,
  wasNotBilled,
} from "./cost.ts";
import { documentBlocks, documentOf } from "./document.ts";
import type { LinkDeps } from "./link.ts";
import { buildImportPrompt } from "./prompt.ts";
import { parseImport } from "./request.ts";
import { OUTPUT_SCHEMA, validateImportResult } from "./schema.ts";
import { SourceError } from "./source.ts";

export const MODEL_ENV_NAME = "IMPORT_MODEL";
// Writing a document down is not hard reasoning. Thinking cannot be turned off
// on this model, is billed as output and takes from the same two minutes the
// answer is written in, so the lowest level. IMPORT_EFFORT replaces it.
export const DEFAULT_EFFORT = "low";
export const EFFORT_ENV_NAME = "IMPORT_EFFORT";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
export const TIER = "import";
// The whole import. The platform ends a request at 150 s; this ends the model
// call first, so the function can still refund and answer. In practice this,
// not MAX_OUTPUT_TOKENS, is what a long document runs into: what the model can
// write in about two minutes (docs/AI-IMPORT.md, "How much fits").
export const TOTAL_BUDGET_MS = 140_000;

export type LogFields = {
  requestId: string;
  event: string;
  inputKind?: string;
  kind?: string;
  inputTokens?: number;
  outputTokens?: number;
  status?: number;
  errorKind?: string;
};

export type EnvReader = (name: string) => string | undefined;

export type ImportDeps = {
  requestId: string;
  rpc: RpcFn;
  // Gives back an import that was counted. index.ts makes this the one place a
  // service-role client exists. Throws when it cannot.
  refund: () => Promise<void>;
  // The month's money (public.ai_import_reserve / ai_import_settle, service
  // role too). reserve: an id, or null when the month has no room for another
  // import. settle: what the call did cost, in millionths of a dollar. Both
  // throw when they cannot.
  reserve: () => Promise<string | null>;
  settle: (id: string, cost: number) => Promise<void>;
  fetchFn: FetchFn;
  // Opens the page of a pasted address (link.ts): never with the API's fetch.
  link: LinkDeps;
  env: EnvReader;
  now: () => number;
  log: (fields: LogFields) => void;
  // The app's exercise names (public."Exercise"), for the prompt. An empty
  // list when they cannot be read: the import still works, with fewer names
  // the app already has.
  catalog?: () => Promise<string[]>;
};

// available: false when the imports or the month's money are used up. The app is
// never told which, and never an amount.
export type Usage = { month: string; used: number; limit: number; available: boolean };
export type Reply = { status: number; body: Record<string, unknown> };

function reply(status: number, body: Record<string, unknown>): Reply {
  return { status, body };
}

function failure(status: number, code: string, extra: Record<string, unknown> = {}): Reply {
  return reply(status, { error: code, ...extra });
}

export function modelFor(env: EnvReader): string {
  const override = env(MODEL_ENV_NAME);
  const trimmed = typeof override === "string" ? override.trim() : "";

  // Only a model whose price is known (cost.ts): the cap could not hold another.
  return Object.hasOwn(PRICES, trimmed) ? trimmed : DEFAULT_MODEL;
}

export function effortFor(env: EnvReader): string {
  const value = (env(EFFORT_ENV_NAME) ?? "").trim();

  return EFFORTS.includes(value) ? value : DEFAULT_EFFORT;
}

async function readCatalog(deps: ImportDeps): Promise<string[]> {
  if (!deps.catalog) {
    return [];
  }

  try {
    return await deps.catalog();
  } catch {
    return [];
  }
}

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

export function readUsage(raw: unknown): Usage | null {
  const value = Array.isArray(raw) ? raw[0] : raw;

  if (!value || typeof value !== "object") {
    return null;
  }

  const record = value as Record<string, unknown>;
  const used = count(record.used);
  const limit = count(record.limit);

  if (typeof record.month !== "string" || used === null || limit === null) {
    return null;
  }

  return { month: record.month, used, limit, available: record.available === true && used < limit };
}

async function readUsageSummary(deps: ImportDeps): Promise<Usage | null> {
  try {
    const { data, error } = await deps.rpc("public.ai_import_usage");

    return error ? null : readUsage(data);
  } catch {
    return null;
  }
}

// null: could not be read. false: has not said yes.
async function readConsent(deps: ImportDeps): Promise<boolean | null> {
  try {
    const { data, error } = await deps.rpc("public.ai_get_consent");

    if (error) {
      return null;
    }

    const value = Array.isArray(data) ? data[0] : data;

    return value !== null && value !== undefined && value !== false && value !== "";
  } catch {
    return null;
  }
}

async function claimImport(deps: ImportDeps): Promise<boolean | null> {
  try {
    const { data, error } = await deps.rpc("public.ai_claim_question", { p_tier: TIER });

    if (error) {
      return null;
    }

    const row = Array.isArray(data) ? data[0] : data;

    return !!row && typeof row === "object" && (row as Record<string, unknown>).allowed === true;
  } catch {
    return null;
  }
}

function apiKeyOf(deps: ImportDeps): string | null {
  const key = deps.env("ANTHROPIC_API_KEY");

  return typeof key === "string" && key.trim() ? key.trim() : null;
}

// The person got nothing: what they are told, and the word that is logged.
class ImportFailed extends Error {
  status: number;
  code: string;
  kind: string;

  constructor(status: number, code: string, kind: string) {
    super(kind);
    this.status = status;
    this.code = code;
    this.kind = kind;
  }
}

// The answer is the last text block; thinking blocks can come before it.
function answerText(content: Record<string, unknown>[]): string {
  const texts = content.filter((block) => block.type === "text" && typeof block.text === "string");

  return texts.length ? (texts[texts.length - 1].text as string).trim() : "";
}

// Gives the counted import back. -> whether it did; a refund that fails is
// logged, never tried again.
async function giveBack(deps: ImportDeps): Promise<boolean> {
  try {
    await deps.refund();

    return true;
  } catch {
    deps.log({ requestId: deps.requestId, event: "refund_failed", errorKind: "refund" });

    return false;
  }
}

// Sets the reservation to what the call cost. When that fails the reservation
// stays, which is more than the call cost: the cap still holds.
async function settleCost(deps: ImportDeps, id: string, cost: number): Promise<void> {
  try {
    await deps.settle(id, cost);
  } catch {
    deps.log({ requestId: deps.requestId, event: "settle_failed", errorKind: "settle" });
  }
}

// What the person is told of a failure, and the fixed word that is logged.
// Never error.message from anywhere else, which could hold anything.
function failureOf(caught: unknown): { status: number; code: string; kind: string } {
  if (caught instanceof ImportFailed) {
    return { status: caught.status, code: caught.code, kind: caught.kind };
  }

  if (caught instanceof SourceError) {
    return { status: 422, code: caught.code, kind: caught.kind };
  }

  if (!(caught instanceof ProviderError)) {
    return { status: 500, code: "error", kind: "internal" };
  }

  // Out of time is a document too long to write down in one go, almost
  // always: the person is told to split it, not to try the same again.
  if (caught.kind === "timeout" || caught.kind === "deadline") {
    return { status: 422, code: "too_long", kind: caught.kind };
  }

  // A 400 or 413 from the provider is, here, nearly always the file itself (a
  // locked PDF, too many pages, a picture it cannot open): trying again will
  // not help.
  if (caught.kind === "http_400" || caught.kind === "http_413") {
    return { status: 422, code: "unreadable", kind: caught.kind };
  }

  return caught.unavailable
    ? { status: 503, code: "unavailable", kind: caught.kind }
    : { status: 502, code: "provider_error", kind: caught.kind };
}

export async function handleUsage(deps: ImportDeps): Promise<Reply> {
  const usage = await readUsageSummary(deps);

  deps.log({ requestId: deps.requestId, event: "usage", status: usage ? 200 : 500 });

  return usage ? reply(200, { usage }) : failure(500, "error");
}

export async function handleParse(deps: ImportDeps, body: Record<string, unknown>): Promise<Reply> {
  const startedAt = deps.now();
  const parsed = parseImport(body, new Date(startedAt));

  if (!parsed.ok) {
    return failure(400, "bad_request", { reason: parsed.reason });
  }

  const { input, context } = parsed;
  const inputKind = input.kind === "file" ? input.mediaType : input.kind;
  const apiKey = apiKeyOf(deps);

  // Before anything is counted: a function with no key cannot read anything.
  if (!apiKey) {
    deps.log({ requestId: deps.requestId, event: "parse", inputKind, status: 503, errorKind: "no_api_key" });

    return failure(503, "unavailable");
  }

  const consent = await readConsent(deps);

  if (consent === null) {
    return failure(500, "error");
  }

  if (!consent) {
    return failure(403, "consent_required");
  }

  // Asked before anything is read, so an account with nothing left cannot keep
  // the function busy. What decides is the claim and the reservation below.
  const before = await readUsageSummary(deps);

  if (!before) {
    return failure(500, "error");
  }

  if (!before.available) {
    deps.log({ requestId: deps.requestId, event: "parse", inputKind, status: 429, errorKind: "used_up" });

    return failure(429, "quota_exceeded", { usage: before });
  }

  const model = modelFor(deps.env);
  let request: Record<string, unknown>;
  let source: string | undefined;

  // Nothing is counted yet: a way out here has nothing to give back. Opening a
  // page and unpacking a file belong here for that reason.
  try {
    const document = await documentOf(input, deps.link);

    source = document.source;
    request = {
      model,
      system: buildImportPrompt(context, await readCatalog(deps)),
      output_config: {
        effort: effortFor(deps.env),
        format: { type: "json_schema", schema: OUTPUT_SCHEMA },
      },
      messages: [{ role: "user", content: documentBlocks(document) }],
    };

    const inputTokens = await countInputTokens({ fetchFn: deps.fetchFn, apiKey }, request);

    if (inputTokens > MAX_INPUT_TOKENS) {
      throw new ImportFailed(422, "too_long", "input_tokens");
    }
  } catch (caught) {
    const { status, code, kind } = failureOf(caught);

    deps.log({ requestId: deps.requestId, event: "parse_not_started", inputKind, status, errorKind: kind });

    return failure(status, code);
  }

  const allowed = await claimImport(deps);

  if (allowed === null) {
    return failure(500, "error");
  }

  if (!allowed) {
    deps.log({ requestId: deps.requestId, event: "parse", inputKind, status: 429 });

    return failure(429, "quota_exceeded", { usage: await readUsageSummary(deps) });
  }

  // From here an import has been counted: every way out that is not a result
  // gives it back, once. The money is another matter: a reservation is only
  // ever set to what the call cost.
  let reservation: string | null = null;

  try {
    reservation = await deps.reserve();
  } catch {
    await giveBack(deps);
    deps.log({ requestId: deps.requestId, event: "parse_failed", inputKind, status: 500, errorKind: "reserve" });

    return failure(500, "error");
  }

  if (!reservation) {
    await giveBack(deps);
    deps.log({ requestId: deps.requestId, event: "parse", inputKind, status: 429, errorKind: "month_cost" });

    return failure(429, "quota_exceeded", { usage: await readUsageSummary(deps) });
  }

  let response;

  try {
    response = await createMessage(
      {
        fetchFn: deps.fetchFn,
        apiKey,
        timeoutMs: TOTAL_BUDGET_MS,
        deadline: { now: deps.now, at: startedAt + TOTAL_BUDGET_MS },
      },
      { ...request, max_tokens: MAX_OUTPUT_TOKENS }
    );
  } catch (caught) {
    // No answer, so no usage. Turned away before it ran: it cost nothing. Any
    // other way it may have been billed, and the reservation stays.
    if (wasNotBilled(caught)) {
      await settleCost(deps, reservation, 0);
    }

    const refunded = await giveBack(deps);
    const { status, code, kind } = failureOf(caught);

    deps.log({
      requestId: deps.requestId,
      event: refunded ? "parse_failed_refunded" : "parse_failed",
      inputKind,
      status,
      errorKind: kind,
    });

    return failure(status, code);
  }

  const cost = costOf(model, response.usage);

  if (cost !== null) {
    await settleCost(deps, reservation, cost);
  }

  const spent = { inputTokens: response.inputTokens, outputTokens: response.outputTokens };

  try {
    // Read before the answer is: all of these come as a 200, and are billed.
    if (response.stopReason === "max_tokens") {
      throw new ImportFailed(422, "too_long", "max_tokens");
    }

    if (response.stopReason === "refusal") {
      throw new ImportFailed(422, "unreadable", "refusal");
    }

    // The model could not hold its answer to the schema. The same document can
    // work the next time.
    if (response.stopReason === "schema_enforcement_failed") {
      throw new ImportFailed(502, "provider_error", "schema_enforcement_failed");
    }

    let raw: unknown;

    try {
      raw = JSON.parse(answerText(response.content));
    } catch {
      throw new ImportFailed(422, "unreadable", "not_json");
    }

    const checked = validateImportResult(raw, context.localDate);

    if (!checked.ok) {
      throw new ImportFailed(422, "unreadable", `check_${checked.reason}`);
    }

    // Nothing found is not counted: the screen says so.
    const refunded = checked.result.kind === "none" && (await giveBack(deps));

    deps.log({
      requestId: deps.requestId,
      event: refunded ? "parse_none_refunded" : "parse",
      inputKind,
      kind: checked.result.kind,
      ...spent,
      status: 200,
    });

    return reply(200, {
      result: checked.result,
      usage: await readUsageSummary(deps),
      // Which page was read, for the preview. Only to the person who asked.
      ...(source ? { source } : {}),
    });
  } catch (caught) {
    const refunded = await giveBack(deps);
    const { status, code, kind } = failureOf(caught);

    deps.log({
      requestId: deps.requestId,
      event: refunded ? "parse_failed_refunded" : "parse_failed",
      inputKind,
      ...spent,
      status,
      errorKind: kind,
    });

    return failure(status, code);
  }
}

export async function dispatch(deps: ImportDeps, body: Record<string, unknown>): Promise<Reply> {
  if (body.action === "usage") {
    return await handleUsage(deps);
  }

  if (body.action === "parse") {
    return await handleParse(deps, body);
  }

  return failure(400, "bad_request");
}
