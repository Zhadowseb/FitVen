// What import-fitven does for a request once the caller is known: usage and
// parse, in the order the contract (docs/AI-IMPORT.md) gives.
//
// Pure as far as Deno and Supabase go - the database call, the refund, fetch,
// the environment, the clock and the log are handed in - so
// scripts/test-ai-import-edge.js runs the whole flow in Node against fakes:
// the order of consent, claim and model call, and that an import is refunded
// exactly once when it gives the person nothing. ./index.ts is the Deno glue.
//
// The model call is Ask FitVen's (../ask-fitven/anthropic.ts createMessage):
// one call, no tools, the answer as structured output.

import { createMessage, ProviderError } from "../ask-fitven/anthropic.ts";
import type { FetchFn, RpcFn } from "../ask-fitven/anthropic.ts";
import { buildImportPrompt } from "./prompt.ts";
import { parseImport } from "./request.ts";
import type { ImportInput } from "./request.ts";
import { OUTPUT_SCHEMA, validateImportResult } from "./schema.ts";

export const DEFAULT_MODEL = "claude-opus-5-5";
export const MODEL_ENV_NAME = "IMPORT_MODEL";
// Writing a document down is not hard reasoning; a low effort leaves more of
// the time for the answer itself. IMPORT_EFFORT replaces it.
export const DEFAULT_EFFORT = "low";
export const EFFORT_ENV_NAME = "IMPORT_EFFORT";
const EFFORTS = ["low", "medium", "high", "xhigh", "max"];
export const TIER = "import";
// Room for a long program; a document that needs more is too long (422).
export const MAX_OUTPUT_TOKENS = 24_000;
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
  fetchFn: FetchFn;
  env: EnvReader;
  now: () => number;
  log: (fields: LogFields) => void;
  // The app's exercise names (public."Exercise"), for the prompt. An empty
  // list when they cannot be read: the import still works, with fewer names
  // the app already has.
  catalog?: () => Promise<string[]>;
};

export type Usage = { month: string; used: number; limit: number };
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

  // A model id is a short token; anything else is a typo in a secret and must
  // not become part of an API request.
  if (trimmed && trimmed.length <= 100 && /^[A-Za-z0-9._:-]+$/.test(trimmed)) {
    return trimmed;
  }

  return DEFAULT_MODEL;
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

  return { month: record.month, used, limit };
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

// The person's text or file, as the first block of the user turn. A text goes
// as a plain-text document, so it is as plainly the document as a PDF is.
export function inputBlock(input: ImportInput): Record<string, unknown> {
  if (input.kind === "text") {
    return { type: "document", source: { type: "text", media_type: "text/plain", data: input.text } };
  }

  if (input.mediaType === "application/pdf") {
    return { type: "document", source: { type: "base64", media_type: input.mediaType, data: input.data } };
  }

  return { type: "image", source: { type: "base64", media_type: input.mediaType, data: input.data } };
}

// A failure after the import was counted: the person got nothing.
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

function answerText(content: Record<string, unknown>[]): string {
  return content
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text as string)
    .join("")
    .trim();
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
  const inputKind = input.kind === "text" ? "text" : input.mediaType;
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

  const allowed = await claimImport(deps);

  if (allowed === null) {
    return failure(500, "error");
  }

  if (!allowed) {
    deps.log({ requestId: deps.requestId, event: "parse", inputKind, status: 429 });

    return failure(429, "quota_exceeded", { usage: await readUsageSummary(deps) });
  }

  const catalog = await readCatalog(deps);

  // From here an import has been counted: every way out that is not a result
  // gives it back, once.
  try {
    const response = await createMessage(
      {
        fetchFn: deps.fetchFn,
        apiKey,
        timeoutMs: TOTAL_BUDGET_MS,
        deadline: { now: deps.now, at: startedAt + TOTAL_BUDGET_MS },
      },
      {
        model: modelFor(deps.env),
        max_tokens: MAX_OUTPUT_TOKENS,
        system: buildImportPrompt(context, catalog),
        output_config: {
          effort: effortFor(deps.env),
          format: { type: "json_schema", schema: OUTPUT_SCHEMA },
        },
        messages: [
          {
            role: "user",
            content: [
              inputBlock(input),
              { type: "text", text: "Write down the strength training in the document above." },
            ],
          },
        ],
      }
    );

    if (response.stopReason === "max_tokens") {
      throw new ImportFailed(422, "too_long", "max_tokens");
    }

    if (response.stopReason === "refusal") {
      throw new ImportFailed(422, "unreadable", "refusal");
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

    // Nothing found is not counted: the screen says so. Given back here, on
    // its own, so a failed refund is not then given back a second time below.
    let refunded = false;

    if (checked.result.kind === "none") {
      try {
        await deps.refund();
        refunded = true;
      } catch {
        deps.log({ requestId: deps.requestId, event: "refund_failed", errorKind: "refund" });
      }
    }

    deps.log({
      requestId: deps.requestId,
      event: refunded ? "parse_none_refunded" : "parse",
      inputKind,
      kind: checked.result.kind,
      inputTokens: response.inputTokens,
      outputTokens: response.outputTokens,
      status: 200,
    });

    return reply(200, { result: checked.result, usage: await readUsageSummary(deps) });
  } catch (caught) {
    // Out of time is a document too long to write down in one go, almost
    // always: the person is told to split it, not to try the same again. A
    // 400 or 413 from the provider is, here, nearly always the file itself
    // (a locked PDF, too many pages, a picture it cannot open): trying again
    // will not help. The log keeps the provider's status either way.
    const error =
      caught instanceof ProviderError && (caught.kind === "timeout" || caught.kind === "deadline")
        ? new ImportFailed(422, "too_long", caught.kind)
        : caught instanceof ProviderError && (caught.kind === "http_400" || caught.kind === "http_413")
          ? new ImportFailed(422, "unreadable", caught.kind)
          : caught;
    const providerError = error instanceof ProviderError ? error : null;
    const importFailed = error instanceof ImportFailed ? error : null;
    // Only a fixed word is kept of what went wrong - never error.message from
    // anywhere else, which could hold anything.
    const errorKind = providerError ? providerError.kind : importFailed ? importFailed.kind : "internal";
    let refunded = false;

    try {
      await deps.refund();
      refunded = true;
    } catch {
      deps.log({ requestId: deps.requestId, event: "refund_failed", errorKind: "refund" });
    }

    const status = importFailed
      ? importFailed.status
      : providerError
        ? providerError.unavailable
          ? 503
          : 502
        : 500;

    deps.log({
      requestId: deps.requestId,
      event: refunded ? "parse_failed_refunded" : "parse_failed",
      inputKind,
      status,
      errorKind,
    });

    if (importFailed) {
      return failure(importFailed.status, importFailed.code);
    }

    if (!providerError) {
      return failure(500, "error");
    }

    return providerError.unavailable ? failure(503, "unavailable") : failure(502, "provider_error");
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
