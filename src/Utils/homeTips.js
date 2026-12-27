// Which short tip Home shows (docs/HOME-WIDGETS.md). Without React or storage, so it can
// be tested (scripts/test-home-tips.js).
//
// What is kept for an account is { done, tip, days, day }: the tips that are over, the
// one being shown, how many days it has been, and the last day anything here changed.
import { HOME_WIDGETS } from "./homeWidgets";

/** In the order they come. The first stays until Home is edited or it is closed. */
export const TIPS = ["edit", "record", "look", "split"];

// The later ones are shown on so many days at most.
const MOST_DAYS = 3;

export const FIRST_TIPS = { done: [], tip: "edit", days: 1, day: null };

export function readTips(stored) {
  try {
    const kept = JSON.parse(stored);

    return kept && Array.isArray(kept.done)
      ? { done: kept.done, tip: kept.tip ?? null, days: Number(kept.days) || 0, day: kept.day ?? null }
      : FIRST_TIPS;
  } catch {
    return FIRST_TIPS;
  }
}

/** The first card on Home that has looks to choose from, or null. */
export const cardWithLooks = (items) =>
  items.find((item) => HOME_WIDGETS[item.kind]?.startLook) ?? null;

/**
 * Whether a tip has anything to say. `items` is the cards on Home that can be drawn,
 * `drawn` the kinds that can be added; `hasRecord` and `hasSplit` are functions, asked
 * only when it matters.
 */
async function fits(tip, { items, drawn, hasRecord, hasSplit }) {
  const canAdd = (kind) => drawn.includes(kind) && !items.some((item) => item.kind === kind);

  if (tip === "record") {
    return canAdd("pr") && (await hasRecord());
  }

  if (tip === "look") {
    return cardWithLooks(items) !== null;
  }

  return tip === "split" ? canAdd("quick") && (await hasSplit()) : true;
}

/**
 * The tip for `today` (any text that is the same all day), asked when the app opens and
 * never while somebody looks at Home. At most one new tip a day. -> { kept, tip }
 */
export async function pickTip(kept, { today, ...home }) {
  if (!kept.done.includes("edit")) {
    return { kept, tip: "edit" };
  }

  let { done } = kept;
  const isNewDay = kept.day !== today;

  if (kept.tip && !done.includes(kept.tip)) {
    const days = kept.days + (isNewDay ? 1 : 0);

    if (days > MOST_DAYS) {
      done = [...done, kept.tip];
    } else if (await fits(kept.tip, home)) {
      return { kept: { ...kept, days, day: today }, tip: kept.tip };
    }
  }

  if (isNewDay) {
    for (const tip of TIPS) {
      if (!done.includes(tip) && (await fits(tip, home))) {
        return { kept: { done, tip, days: 1, day: today }, tip };
      }
    }
  }

  return { kept: { ...kept, done, tip: null }, tip: null };
}

/** The tip is over: closed, or the first one because Home has been edited. */
export function endTip(kept, tip, today) {
  return kept.done.includes(tip)
    ? kept
    : { ...kept, done: [...kept.done, tip], tip: null, day: today };
}
