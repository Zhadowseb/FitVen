// Which look draws which card, and what a card is given. Pure: see parts.js.
import {
  followersFaces,
  oneRepMaxBlock,
  recordPlate,
  streakChain,
  totalCounter,
} from "./looks/lookA";
import { MAX_TEXT_SCALE, cardFrame } from "./parts";

export const SMALL_CARD_TYPES = ["pr", "orm", "streak", "total", "followers"];
export const SMALL_CARD_LOOKS = ["A", "B", "C", "D", "E"];

/** What a card added today starts as. Written into the card, never assumed. */
export const START_LOOKS = { pr: "E", orm: "D", streak: "D", total: "D", followers: "D" };

const LOOKS = {
  pr: { A: recordPlate },
  orm: { A: oneRepMaxBlock },
  streak: { A: streakChain },
  total: { A: totalCounter },
  followers: { A: followersFaces },
};

/**
 * The look to draw. A card without one, or with one from a newer version of
 * the app, is drawn as A - never as the start look, or old cards would change
 * by themselves.
 */
export function resolveSmallCardLook(type, look) {
  return LOOKS[type]?.[look] ? look : "A";
}

const count = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.trunc(Number(value))) : 0);
const weight = (value) => (Number(value) > 0 ? Number(value) : null);

/** The card's data with every field in place, whatever came in. */
export function normalizeSmallCardData(type, data, say) {
  const given = data ?? {};

  switch (type) {
    case "pr":
      return { name: given.name || say.pr, weight: weight(given.weight) };
    case "orm": {
      const value = weight(given.value);
      const set = given.set;

      return {
        name: given.name || say.orm,
        value: value && weight(set?.weight) && count(set?.reps) ? value : null,
        set: { weight: weight(set?.weight), reps: count(set?.reps) },
        trainedBefore: Boolean(given.trainedBefore),
      };
    }
    case "streak":
      return { weeks: count(given.weeks), thisWeek: count(given.thisWeek), goal: count(given.goal) || 1 };
    case "total":
      return { count: count(given.count) };
    default:
      return {
        // null is "not known", which is not the same as nobody.
        count: given.count === null || given.count === undefined ? null : count(given.count),
        people: Array.isArray(given.people) ? given.people : [],
        fresh: given.fresh === null || given.fresh === undefined ? null : count(given.fresh),
        offline: Boolean(given.offline),
      };
  }
}

/** Everything a card says, in the language `t` speaks. */
export function smallCardWords(t, number) {
  const words = (key, values) => t(`smallCards.${key}`, values);

  return {
    pr: words("title.pr"),
    orm: words("title.orm"),
    streak: words("title.streak"),
    total: words("title.total"),
    followers: words("title.followers"),
    kg: words("kg"),
    noRecord: words("noRecord"),
    oneRepMax: words("oneRepMax"),
    kgOneRepMax: words("kgOneRepMax"),
    afterFirstSet: words("afterFirstSet"),
    oneRepMaxAfterFirstSet: words("oneRepMaxAfterFirstSet"),
    noRecentSet: words("noRecentSet"),
    followersOffline: words("followersOffline"),
    set: (kilos, reps) => `${number(kilos)}×${number(reps)}`,
    fromSet: (kilos, reps) => words("fromSet", { set: `${number(kilos)}×${number(reps)}` }),
    toGo: (left, goal) => words("toGo", { left: number(left), goal: number(goal) }),
    firstGoal: (goal) => words("firstGoal", { goal: number(goal) }),
  };
}

/** The card for a screen reader. The same whatever it looks like. */
export function smallCardLabel(type, data, t, number) {
  const say = (key, values) => t(`smallCards.a11y.${key}`, values);
  const { name } = data;

  switch (type) {
    case "pr":
      return data.weight ? say("pr", { name, weight: number(data.weight) }) : say("prEmpty", { name });
    case "orm":
      if (data.value) {
        return say("orm", {
          name,
          value: number(data.value),
          weight: number(data.set.weight),
          reps: number(data.set.reps),
        });
      }

      return say(data.trainedBefore ? "ormNoRecentSet" : "ormEmpty", { name });
    case "streak":
      return say("streak", {
        count: data.weeks,
        weeks: number(data.weeks),
        done: number(data.thisWeek),
        goal: number(data.goal),
      });
    case "total":
      return say("total", { count: data.count, total: number(data.count) });
    default:
      if (data.count === null) return say("followersOffline");

      return say("followers", { count: data.count, total: number(data.count) }) +
        (data.fresh ? say("followersFresh", { count: data.fresh, fresh: number(data.fresh) }) : "");
  }
}

/**
 * One card as a description to draw: { frame, background, border, nodes, label }.
 * `fontScale` is the phone's text size.
 */
export function buildSmallCard({ type, look, data, width, colors, fontScale = 1, t, number }) {
  const words = smallCardWords(t, number);
  const given = normalizeSmallCardData(type, data, words);
  const frame = cardFrame(width);
  const say =
    type === "orm"
      ? {
          ...words,
          oneRepMaxEmpty: given.trainedBefore ? words.noRecentSet : words.afterFirstSet,
          oneRepMaxEmptyShort: given.trainedBefore ? words.noRecentSet : words.oneRepMaxAfterFirstSet,
        }
      : words;
  const drawn = LOOKS[type][resolveSmallCardLook(type, look)]({
    data: given,
    frame,
    scale: Math.min(MAX_TEXT_SCALE, Math.max(0.85, Number(fontScale) || 1)),
    colors,
    say,
    number,
  });

  return {
    border: null,
    ...drawn,
    nodes: drawn.nodes.filter(Boolean),
    frame,
    label: smallCardLabel(type, given, t, number),
  };
}
