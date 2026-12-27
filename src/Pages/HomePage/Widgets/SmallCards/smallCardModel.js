// Which look draws which card, and what a card is given. Pure: see parts.js.
// The states and the data are in docs/HOME-WIDGETS.md.
import {
  followersFaces,
  oneRepMaxBlock,
  recordPlate,
  streakChain,
  totalCounter,
} from "./looks/lookA";
import {
  followersCrowd,
  followersPhotos,
  followersRings,
  followersWall,
} from "./looks/followersLooks";
import {
  oneRepMaxArc,
  oneRepMaxDots,
  oneRepMaxFilled,
  oneRepMaxMountain,
} from "./looks/oneRepMaxLooks";
import { recordLifter, recordMedal, recordRays, recordRuler } from "./looks/recordLooks";
import { streakFire, streakPlant, streakRoad, streakWave } from "./looks/streakLooks";
import { totalGoal, totalLightBoard, totalPunchCard, totalRaceNumber } from "./looks/totalLooks";
import { MAX_TEXT_SCALE, cardFrame } from "./parts";

const LOOKS = {
  pr: { A: recordPlate, B: recordMedal, C: recordRuler, D: recordLifter, E: recordRays },
  orm: {
    A: oneRepMaxBlock,
    B: oneRepMaxDots,
    C: oneRepMaxArc,
    D: oneRepMaxMountain,
    E: oneRepMaxFilled,
  },
  streak: { A: streakChain, B: streakWave, C: streakPlant, D: streakFire, E: streakRoad },
  total: {
    A: totalCounter,
    B: totalGoal,
    C: totalPunchCard,
    D: totalRaceNumber,
    E: totalLightBoard,
  },
  followers: {
    A: followersFaces,
    B: followersRings,
    C: followersCrowd,
    D: followersPhotos,
    E: followersWall,
  },
};

const count = (value) => (Number(value) > 0 ? Math.trunc(Number(value)) : 0);
const kilos = (value) => (Number(value) > 0 ? Number(value) : null);

/** The card's data with every field in place. Without data it is empty. */
function readData(kind, state, data, words) {
  const given = data ?? {};

  switch (kind) {
    case "pr":
      return { exercise: given.exercise || words.title, weight: kilos(given.weight) };
    case "orm": {
      const set = { weight: kilos(given.set?.weight), reps: count(given.set?.reps) };

      return {
        exercise: given.exercise || words.title,
        value: set.weight && set.reps ? kilos(given.value) : null,
        set,
      };
    }
    case "streak":
      return {
        weeks: count(given.weeks),
        thisWeek: count(given.thisWeek),
        goal: count(given.goal) || 1,
      };
    case "total":
      return { count: count(given.count) };
    default:
      return {
        // Null is "not known", which is not the same as nobody.
        count: state === "offline" ? null : count(given.count),
        people: Array.isArray(given.people) ? given.people : [],
        fresh: Number.isFinite(given.fresh) ? count(given.fresh) : null,
      };
  }
}

/** Everything a card says, in the language `t` speaks. */
function readWords(kind, { state, data, t, number }) {
  const words = (key, values) => t(`smallCards.${key}`, values);
  const choose = state === "choose" ? words("chooseExercise") : null;
  const noSet = choose ?? (data?.trainedBefore ? words("noRecentSet") : null);
  const set = (weight, reps) => `${number(weight)}×${number(reps)}`;

  return {
    title: words(`title.${kind}`),
    streak: words("title.streak"),
    total: words("title.total"),
    followers: words("title.followers"),
    kg: words("kg"),
    noRecord: choose ?? words("noRecord"),
    oneRepMax: words("oneRepMax"),
    kgOneRepMax: words("kgOneRepMax"),
    oneRepMaxEmpty: noSet ?? words("afterFirstSet"),
    oneRepMaxEmptyShort: noSet ?? words("oneRepMaxAfterFirstSet"),
    followersOffline: words("followersOffline"),
    set,
    fromSet: (weight, reps) => words("fromSet", { set: set(weight, reps) }),
    toGo: (left, goal) => words("toGo", { left: number(left), goal: number(goal) }),
    firstGoal: (goal) => words("firstGoal", { goal: number(goal) }),
  };
}

/**
 * One card as a description to draw: { frame, background, border, nodes }.
 * `fontScale` is the phone's text size. While loading there is only the card
 * and its name, so nothing on it can be taken for a number.
 */
export function buildSmallCard({
  kind,
  look,
  state = "ready",
  data = null,
  width,
  colors,
  fontScale = 1,
  t,
  number,
}) {
  const say = readWords(kind, { state, data, t, number });
  const frame = cardFrame(width);
  const { background, border = null, nodes } = LOOKS[kind][look]({
    data: readData(kind, state, data, say),
    frame,
    scale: Math.min(MAX_TEXT_SCALE, Math.max(0.85, Number(fontScale) || 1)),
    colors,
    say,
    number,
  });

  return {
    frame,
    background,
    border,
    nodes: nodes.filter((node) => node && (state !== "loading" || node.keep)),
  };
}
