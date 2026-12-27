// The cards Home can hold: their sizes, their looks and where a tap leads. The
// layout's format and what a card gets are in docs/HOME-WIDGETS.md.
import { MARGIN, noteHeight } from "./homeBoard";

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
// `grows` is how much taller a card gets for each whole step of larger text.
const tall = (height, grows) => (_width, text) => height + Math.round(grows * (text - 1));
const full = (height, key = "W", grows = 0) => ({ key, room: "full", height: tall(height, grows) });

// Text in the cards follows the phone's text size up to here, and the cards that
// need it grow with it. Above it both stay: a known limit, since a row of faces or
// a rail breaks sideways where more height does not help.
export const MAX_CARD_TEXT = 1.3;

/** The text size cards are laid out for. Smaller text leaves them as they are. */
export function cardTextScale(fontScale) {
  const scale = Number.isFinite(fontScale) ? fontScale : 1;

  return Math.round(Math.min(MAX_CARD_TEXT, Math.max(1, scale)) * 100) / 100;
}

// `room`: half of the width, full, or edge (to both sides of the screen). The
// first size is the one a new card gets, unless `startSize` says otherwise. More
// than one size gives the lifted card a handle. `changes`: what is on the card decides
// its height, so the page says how high it is now. `many`: Home can hold several,
// each about its own `exercise`.
export const HOME_WIDGETS = {
  friends: { sizes: [full(140, "W", 60)] },
  // As high as the friends on it need (Utils/homeTraining.js); this is without any.
  now: { sizes: [full(72, "W", 77)], changes: true },
  // Start a workout, or go back to the one in progress.
  start: {
    sizes: [full(88, "W", 30), { key: "S", room: "half", height: tall(104, 40) }],
  },
  // The split's fan, with room for a name on two lines.
  quick: { sizes: [{ key: "X", room: "edge", height: 240 }] },
  center: { sizes: [full(54, "S", 20), full(124, "L", 40)], startSize: "L" },
  explore: { sizes: [{ key: "X", room: "edge", height: tall(132, 80) }] },
  // One short tip at a time (Utils/homeTips.js). It hides itself without one.
  tip: { sizes: [full(72, "W", 77)] },
  days: { sizes: [full(72, "W", 24)] },
  steps: { sizes: [full(92, "W", 40)] },
  // Its height is `lines`, not a size.
  note: { sizes: [], startLines: 4 },
  pr: { sizes: [HALF, WIDE], startLook: "E", exercise: true, many: true },
  orm: { sizes: [HALF, WIDE], startLook: "D", exercise: true, many: true },
  streak: { sizes: [HALF], startLook: "D" },
  total: { sizes: [HALF], startLook: "D" },
  followers: { sizes: [HALF, WIDE], startLook: "D" },
};

/** Where each card is found on the page that adds them, in this order. */
export const WIDGET_GROUPS = {
  social: ["friends", "now"],
  training: ["start", "quick", "days", "steps", "note"],
  explore: ["center", "explore"],
  you: ["pr", "orm", "streak", "total", "followers", "tip"],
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

/**
 * A card's width and height on a page this wide, with text this large. `heights` is
 * how high the kinds that change are, by kind.
 */
export function boxOf(item, pageWidth, text = 1, heights = {}) {
  const inside = pageWidth - 2 * MARGIN;

  if (item.kind === "note") {
    return { w: inside, h: noteHeight(item.lines) };
  }

  const size = sizeOf(item);
  const w =
    size.room === "edge" ? pageWidth : size.room === "full" ? inside : (inside - COLUMN_GAP) / 2;

  if (HOME_WIDGETS[item.kind].changes && Number.isFinite(heights[item.kind])) {
    return { w, h: heights[item.kind] };
  }

  return { w, h: typeof size.height === "function" ? size.height(w, text) : size.height };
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

// Where a tap leads: a screen and what it is told, or null for nowhere. The
// small cards' five are approved, scripts/test-home-taps.js holds them to it. The
// large cards with several places to tap are not in the table.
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
  followers: () => ({ screen: "SocialPage", params: { open: "followers", fromHome: true } }),
  start: (_item, data) =>
    data?.workout
      ? { screen: "WorkoutPage", params: data.workout.params }
      : { screen: "NewWorkoutPage" },
  center: (_item, data) =>
    data?.gymId ? { screen: "GymLeaderboardPage", params: { gym_id: data.gymId } } : null,
};

export function tapTarget(item, data = null) {
  if (HOME_WIDGETS[item?.kind]?.exercise && !item.exercise) {
    return null;
  }

  return HOME_WIDGET_TAPS[item?.kind]?.(item, data) ?? null;
}
