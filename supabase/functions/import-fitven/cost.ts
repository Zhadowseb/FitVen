// What an import costs, and how big one may be. Pure - no Deno, no network of
// its own - so scripts/test-ai-import-edge.js runs this file in Node.
//
// THE PRICES ARE HERE AND NOWHERE ELSE. The monthly cap in kroner, the
// exchange rate and what one import reserves are in SQL
// (public.ai_import_money(), 20261221120000_ai-import.sql). The test checks
// that the most one import can cost here fits in what SQL reserves for it.

import { ANTHROPIC_VERSION, ProviderError } from "../ask-fitven/anthropic.ts";
import type { FetchFn } from "../ask-fitven/anthropic.ts";

export const DEFAULT_MODEL = "claude-sonnet-5-6";

// US dollars per million tokens, which is also millionths of a dollar per
// token. From platform.claude.com/docs/en/about-claude/pricing, 23 Dec 2026.
// Thinking is billed as output and is in output_tokens. Nothing is cached
// today; the cache prices are here so a cost is right if it ever is (writes at
// the dearer, one-hour price).
//
// Only a model in this list can be used: one without a known price could not
// be held under the cap. A dearer one needs a bigger reservation in SQL first.
type Price = { input: number; output: number; cacheRead: number; cacheWrite: number };

export const PRICES: Record<string, Price> = {
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 4 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 4 },
};

// Room for a long program; a document that needs more is too long (422).
export const MAX_OUTPUT_TOKENS = 24_000;
// The instructions, the exercise list and the document. Counted by the
// provider before the paid call; more than this is too long (422).
export const MAX_INPUT_TOKENS = 120_000;

// The provider calls its count an estimate that can be off "by a small
// amount"; this much more is reserved for.
export function withCountMargin(tokens: number): number {
  return Math.ceil(tokens * 1.05) + 1000;
}

/** The most one import can cost, in millionths of a dollar. */
export function worstCaseCost(model: string): number {
  const price = PRICES[model];

  return Math.ceil(withCountMargin(MAX_INPUT_TOKENS) * price.input + MAX_OUTPUT_TOKENS * price.output);
}

function tokens(value: unknown): number | null {
  if (value === undefined || value === null) {
    return 0;
  }

  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * What a call cost, in millionths of a dollar, from the `usage` of its answer.
 * null when the usage does not say: then what was reserved stays spent.
 */
export function costOf(model: string, usage: Record<string, unknown> | undefined): number | null {
  const price = PRICES[model];

  if (!price || !usage || typeof usage.input_tokens !== "number" || typeof usage.output_tokens !== "number") {
    return null;
  }

  const input = tokens(usage.input_tokens);
  const output = tokens(usage.output_tokens);
  const cacheRead = tokens(usage.cache_read_input_tokens);
  const cacheWrite = tokens(usage.cache_creation_input_tokens);

  if (input === null || output === null || cacheRead === null || cacheWrite === null) {
    return null;
  }

  return Math.ceil(
    input * price.input + output * price.output + cacheRead * price.cacheRead + cacheWrite * price.cacheWrite
  );
}

/**
 * Whether a failed call certainly cost nothing: it was never made, or the
 * provider turned it away before running it. A timeout, a broken connection or
 * a 500 may have been billed.
 */
export function wasNotBilled(error: unknown): boolean {
  return error instanceof ProviderError && /^(deadline|http_4\d\d|http_503|http_529)$/.test(error.kind);
}

const COUNT_URL = "https://api.anthropic.com/v1/messages/count_tokens";
const COUNT_TIMEOUT_MS = 15_000;

/** How many input tokens a request is, from the provider. Free. Throws ProviderError. */
export async function countInputTokens(
  deps: { fetchFn: FetchFn; apiKey: string; timeoutMs?: number },
  body: Record<string, unknown>
): Promise<number> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), deps.timeoutMs ?? COUNT_TIMEOUT_MS);

  try {
    let response;
    let parsed: unknown;

    try {
      response = await deps.fetchFn(COUNT_URL, {
        method: "POST",
        headers: {
          "x-api-key": deps.apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch {
      throw new ProviderError("count_network");
    }

    if (!response.ok) {
      const status = response.status;

      throw new ProviderError(`http_${status}`, status === 401 || status === 403 || status === 503 || status === 529);
    }

    try {
      parsed = await response.json();
    } catch {
      throw new ProviderError("count_bad_response");
    }

    const count = (parsed as { input_tokens?: unknown } | null)?.input_tokens;

    if (typeof count !== "number" || !Number.isFinite(count) || count < 0) {
      throw new ProviderError("count_bad_response");
    }

    return count;
  } finally {
    clearTimeout(timer);
  }
}
