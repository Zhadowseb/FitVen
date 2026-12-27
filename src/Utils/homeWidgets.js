// The cards Home can hold: their sizes, their looks and where a tap leads. The
// layout's format and what a card gets are in docs/HOME-WIDGETS.md.
import { GAP, MARGIN, noteHeight } from "./homeBoard";

export const LOOKS = ["A", "B", "C", "D", "E"];

// The five small cards are drawn 159 x 104, half of a 360 wide phone. With less
// room the whole card is scaled down, and its height with it.
const SMALL_WIDTH = 159;
const SMALL_HEIGHT = 104;
// Between two half-width cards.
const COLUMN_GAP = 10;

export function smallCardHeight(width) {
  return Math.round(SMALL_HEIGHT * Math.min(1, width / SMALL_WIDTH));
}

const HALF = { key: "S", room: "half", height: smallCardHeight };
const WIDE = { key: "W", room: "full", height: smallCardHeight };
const full = (height, key = "W") => ({ key, room: "full", height });

// `room`: half of the width, full, or edge (to both sides of the screen). The
// first size is the one a new card gets, unless `startSize` says otherwise. More
// than one size gives the lifted card a handle. `many`: Home can hold several,
// each about its own `exercise`.
export const HOME_WIDGETS = {
  friends: { sizes: [full(132)] },
  now: { sizes: [full(132)] },
  // The split's fan, with room for a name on two lines.
  quick: { sizes: [{ key: "X", room: "edge", height: 240 }] },
  center: { sizes: [full(54, "S"), full(124, "L")], startSize: "L" },
  explore: { sizes: [{ key: "X", room: "edge", height: 132 }] },
  days: { sizes: [HALF, WIDE] },
  steps: { sizes: [full(92)] },
  // Its height is `lines`, not a size.
  note: { sizes: [], startLines: 4 },
  pr: { sizes: [HALF, WIDE], startLook: "E", exercise: true, many: true },
  orm: { sizes: [HALF, WIDE], startLook: "D", exercise: true },
  streak: { sizes: [HALF], startLook: "D" },
  total: { sizes: [HALF], startLook: "D" },
  followers: { sizes: [HALF, WIDE], startLook: "D" },
};

export function isKnownKind(kind) {
  return typeof kind === "string" && Object.prototype.hasOwnProperty.call(HOME_WIDGETS, kind);
}

/** The size a card is drawn in: its own, or the kind's first when unknown. */
export function sizeOf(item) {
  const { sizes } = HOME_WIDGETS[item.kind];

  return sizes.find((size) => size.key === item.size) ?? sizes[0] ?? null;
}

/** The look a small card is drawn in. No look, or an unknown one, is A. */
export function lookOf(item) {
  if (!HOME_WIDGETS[item.kind]?.startLook) {
    return null;
  }

  return LOOKS.includes(item.look) ? item.look : "A";
}

/** A card's width and height on a page this wide. */
export function boxOf(item, pageWidth) {
  const inside = pageWidth - 2 * MARGIN;

  if (item.kind === "note") {
    return { w: inside, h: noteHeight(item.lines) };
  }

  const size = sizeOf(item);
  const w =
    size.room === "edge" ? pageWidth : size.room === "full" ? inside : (inside - COLUMN_GAP) / 2;

  return { w, h: typeof size.height === "function" ? size.height(w) : size.height };
}

/** A new card, before it has a place. The start look is written here and only here. */
export function newItem(kind, { id, exercise = null }) {
  const widget = HOME_WIDGETS[kind];
  const item = { id, kind };

  if (widget.startLines) {
    item.lines = widget.startLines;
  } else {
    item.size = widget.startSize ?? widget.sizes[0].key;
  }

  if (widget.startLook) {
    item.look = widget.startLook;
  }

  if (widget.exercise && exercise) {
    item.exercise = exercise;
  }

  return item;
}

export function sameExercise(left, right) {
  const clean = (name) => String(name ?? "").trim().toLocaleLowerCase();

  return clean(left) === clean(right);
}

/** Whether Home already holds this card: the kind, and for a record its exercise. */
export function isOnHome(items, { kind, exercise }) {
  return items.some(
    (item) =>
      item?.kind === kind &&
      (!HOME_WIDGETS[kind]?.many || sameExercise(item.exercise, exercise))
  );
}

// Where a tap leads: a screen and what it is told, or null for nowhere. Not
// confirmed by the owner yet, so it is one table. The large cards with several
// places to tap are not in it.
export const HOME_WIDGET_TAPS = {
  pr: (item) => ({ screen: "RecordsExercisePage", params: { exerciseName: item.exercise } }),
  orm: (item, data) => ({
    screen: "OneRepMaxCalculatorPage",
    params: data?.set
      ? { exerciseName: item.exercise, weight: data.set.weight, reps: data.set.reps }
      : undefined,
  }),
  streak: () => ({ screen: "StatisticsPage" }),
  total: () => ({ screen: "WorkoutCalendarPage" }),
  followers: () => ({ screen: "SocialPage", params: { open: "followers" } }),
  center: (_item, data) =>
    data?.gymId ? { screen: "GymLeaderboardPage", params: { gym_id: data.gymId } } : null,
};

export function tapTarget(item, data = null) {
  if (HOME_WIDGETS[item?.kind]?.exercise && !item.exercise) {
    return null;
  }

  return HOME_WIDGET_TAPS[item?.kind]?.(item, data) ?? null;
}

// What Home shows before anybody has changed it, top to bottom. The owner has not
// confirmed it, so it is only this list; the places are worked out from it.
export const START_KINDS = ["friends", "quick", "center", "explore", "days", "steps"];

/** The start layout's cards with a y each. Two half cards in a row share one. */
export function startItems(pageWidth) {
  let y = GAP;
  let left = null;

  return START_KINDS.map((kind) => {
    const item = newItem(kind, { id: `${kind}-start` });

    // The start layout has a wide counter: half of one would leave a hole.
    if (kind === "days") {
      item.size = "W";
    }

    const box = boxOf(item, pageWidth);
    const half = sizeOf(item)?.room === "half";

    if (half && left !== null) {
      const placed = { ...item, col: "right", y: left };

      left = null;
      return placed;
    }

    const placed = { ...item, col: half ? "left" : "full", y };

    left = half ? y : null;
    y += box.h + GAP;
    return placed;
  });
}
