// "Find my split": the split read out of the history by AI, with the app's own
// guess when the AI has no usable answer. Nothing is saved here and nothing
// changes: a suggestion is for the person to correct and save.
//
// NOT USED BY A SCREEN YET. It is only to be called when the person taps, and
// after they have said yes. The contract is docs/AI-SPLIT.md.
import { supabase } from "@database/supaBaseClient";
import { classifyAskFailure, looksOffline } from "@utils/askResponse";
import { guessSplitGroups } from "@utils/splitGuess";
import { buildSplitRequest, readSplitAnswer } from "@utils/splitRequest";
import * as workoutService from "./workoutService";

const SPLIT_FUNCTION = "split-fitven";
const TIMEOUT_MS = 100000;

// -> { data } | { code }. Never throws.
async function callFunction(body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const { data, error } = await supabase.functions.invoke(SPLIT_FUNCTION, { body, signal: controller.signal });

    if (!error) {
      return { data };
    }

    if (typeof error.context?.text === "function") {
      const text = await error.context.text().catch(() => "");
      let answer = null;

      try {
        answer = JSON.parse(text);
      } catch {
        // Not JSON: the status says enough.
      }

      if (answer?.error === "no_answer") {
        return { code: "no_answer" };
      }

      return { code: classifyAskFailure({ status: error.context.status ?? null, body: answer }).code };
    }

    return { code: looksOffline(error) ? "offline" : "error" };
  } catch (error) {
    return { code: looksOffline(error) ? "offline" : "error" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * -> { source: "ai" | "guess", groups, code }. `groups` is the shape of
 * workoutService.getSplitGroups, [] for no clear split. `code` says why it is
 * the guess: "too_few" (nothing was sent), "consent_required",
 * "quota_exceeded", "offline" ..., "no_answer" when the answer was thrown away.
 */
export async function suggestSplit(db, { language = "en", now = Date.now() } = {}) {
  const history = await workoutService.getSplitHistory(db, { now });
  const guess = (code) => ({ source: "guess", groups: guessSplitGroups(history, { now }), code });
  const request = buildSplitRequest(history, { language });

  if (!request) {
    return guess("too_few");
  }

  const { data, code } = await callFunction(request.body);

  if (code) {
    return guess(code);
  }

  const groups = readSplitAnswer(data, { history, idByNumber: request.idByNumber, now });

  return groups ? { source: "ai", groups, code: null } : guess("no_answer");
}
