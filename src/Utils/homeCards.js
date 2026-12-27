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
 * with the friends, so `people` is null until there is an answer, and `failed` when
 * none came.
 */
export function centreCard({ people, failed = false, gym }) {
  if (!gym) {
    return { state: people === null && !failed ? "loading" : "empty", data: null };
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

/**
 * The kinds that are not drawn now, and take no room: the ones this version cannot
 * draw (`drawn` is the ones it can), the steps on a phone that has none, and the
 * centre when none is chosen - not before that is known, or the page would jump.
 */
export function kindsAway({ drawn, hasSteps, centre }) {
  return Object.keys(HOME_WIDGETS).filter(
    (kind) =>
      !drawn.includes(kind) ||
      (kind === "steps" && !hasSteps) ||
      (kind === "center" && centre.state === "empty")
  );
}
