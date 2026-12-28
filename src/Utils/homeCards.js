// What the cards on Home are given, from what Home has loaded. The format is in
// docs/HOME-WIDGETS.md.
import { HOME_WIDGETS } from "./homeWidgets";

/** The first letters of a centre's first two words; "" without a name. */
export function centreInitials(name) {
  return (String(name ?? "").match(/[\p{L}\p{N}]+/gu) ?? [])
    .slice(0, 2)
    .map((word) => [...word][0].toLocaleUpperCase())
    .join("");
}

/**
 * -> { state, data } for the centre's card. `gym` is gymService.mapGym; it comes
 * with the friends, so `people` is null until there is an answer. `failed` is that
 * none came, and then nobody is asked where they train: they may have said.
 */
export function centreCard({ people, failed = false, gym }) {
  if (!gym) {
    return { state: failed ? "failed" : people === null ? "loading" : "empty", data: null };
  }

  return {
    state: "ready",
    data: {
      gymId: gym.id,
      name: gym.shortName || gym.name || "",
      photo: gym.imageUrl ?? null,
      users: gym.memberCount ?? null,
    },
  };
}

/** The card that starts a workout. `lastTrained` is useHomeData's, null until read. */
export function startCard({ lastTrained, workout = null }) {
  return {
    state: "ready",
    data: { workout, isFirst: lastTrained !== null && lastTrained.days === null },
  };
}

/** Days since the last workout. `lastTrained` is { days, name, workoutType }; no days is never. */
export function daysCard({ lastTrained }) {
  if (lastTrained === null) {
    return { state: "loading", data: null };
  }

  return lastTrained.days === null
    ? { state: "empty", data: null }
    : { state: "ready", data: lastTrained };
}

/** The friends training now. `training` is useHomeData's; without anybody it hides. */
export function nowCard({ training, layout }) {
  return training.people.length > 0
    ? { state: "ready", data: { people: training.people, cheers: training.cheers, layout } }
    : { state: "hidden", data: null };
}

/** The tip's card. `tip` is the name of the one to show; without one it hides. */
export function tipCard({ tip }) {
  return tip ? { state: "ready", data: { tip } } : { state: "hidden", data: null };
}

/**
 * Whether a card hides itself for now: it has nothing to say. It is still in the
 * layout, and seen while Home is edited. Only the person removes a card.
 */
export const isHidden = (card) => card?.state === "hidden";

/**
 * The kinds that are not drawn now, and take no room: the ones this version cannot
 * draw (`drawn` is the ones it can), and the steps on a phone that has none.
 */
export function kindsAway({ drawn, hasSteps }) {
  return Object.keys(HOME_WIDGETS).filter(
    (kind) => !drawn.includes(kind) || (kind === "steps" && !hasSteps)
  );
}
