// The "Training now" card on Home: how high it is, and the cheer on it. Without React,
// so it can be tested (scripts/test-home-training.js).
import { MARGIN } from "./homeBoard";

export const CHEER_PRESET = "good_workout";

const LOW = 72;
const HIGH = 104;
// How much taller each gets for a whole step of larger text: 95 and 126 at 1.3.
const LOW_GROWS = 77;
const HIGH_GROWS = 73;
// One friend: the button stands beside the name when the name keeps this much.
const NAME_ROOM = 110;
// The card's border and padding, the face, and the gaps on both sides of the name.
const TAKEN = 26 + 44 + 24;
const BUTTON_PADDING = 24;
// Two or more: the gap between them, the width of one in the row, and in each the border
// and padding, the face and the gap to the name.
const PAIR_GAP = 10;
export const RAIL_CARD = 148;
const TAKEN_STACKED = 20 + 36 + 9;
// Less than this beside the face is a name or the minutes, not both.
const BOTH_ROOM = 80;
const MINUTE_MS = 60 * 1000;
// Close to what the app's bold text takes at 13.5, and the arm with its space.
const LETTER = 6.4;
const EMOJI = 20.4;

/** The label without the arm, which half a card has no room for with larger text. */
export const plainCheer = (label) => String(label ?? "").replace(/^[^\p{L}¡]+/u, "").trim();

/**
 * How the card is laid out for this many friends on a page this wide:
 * - "none": nobody, seen only while Home is edited
 * - "beside": one friend, and the button to the right
 * - "below": one friend, and the button under the name
 * - "pair": two, side by side
 * - "rail": three or more, sideways
 * `cheerLabel` is empty when nobody can be cheered. The words are measured by their
 * length: the height has to be known before anything is drawn. `isNarrow` is that the
 * minutes have no room after the name.
 */
export function trainingLayout({ count, cheerLabel = "", pageWidth, text = 1 }) {
  const low = LOW + Math.round(LOW_GROWS * (text - 1));
  const high = HIGH + Math.round(HIGH_GROWS * (text - 1));

  if (count === 0) {
    return { mode: "none", height: low };
  }

  if (count > 1) {
    const wide = count === 2 ? (pageWidth - 2 * MARGIN - PAIR_GAP) / 2 : RAIL_CARD;

    return {
      mode: count === 2 ? "pair" : "rail",
      height: high,
      isNarrow: wide - TAKEN_STACKED < BOTH_ROOM * text,
    };
  }

  const letters = [...plainCheer(cheerLabel)].length;
  const button = letters === 0 ? 0 : BUTTON_PADDING + (letters * LETTER + EMOJI) * text;
  const room = pageWidth - 2 * MARGIN - TAKEN - button;

  // Beside each other nothing is higher than two lines of text.
  return room >= NAME_ROOM * text || letters === 0
    ? { mode: "beside", height: LOW }
    : { mode: "below", height: high };
}

/**
 * The whole minutes a friend has trained, at least one, or null when nobody knows.
 * `person` is from buildCloudActivityPreview.
 */
export function minutesTrained(person, now = Date.now()) {
  const seconds = Number.isFinite(person?.trainedFrom)
    ? (now - person.trainedFrom) / 1000
    : person?.trainedSeconds;

  return Number.isFinite(seconds) ? Math.max(1, Math.floor(seconds / 60)) : null;
}

/** How long until the minutes of one of them change, or null when all stand still. */
export function nextMinuteIn(people, now = Date.now()) {
  const waits = people
    .filter((person) => Number.isFinite(person?.trainedFrom))
    .map(({ trainedFrom }) =>
      now < trainedFrom ? trainedFrom - now : MINUTE_MS - ((now - trainedFrom) % MINUTE_MS)
    );

  return waits.length > 0 ? Math.min(...waits) : null;
}

/**
 * The two lines about a friend: { beside, below }, where `beside` stands after the name.
 * Without a gym the minutes go below, and there too when it is narrow. With neither, both
 * are null.
 */
export function trainingLines({ minutes, gym, isNarrow }) {
  return minutes && gym && !isNarrow
    ? { beside: minutes, below: gym }
    : { beside: null, below: minutes || gym || null };
}

/**
 * What the button on a friend is: "none", "ready", "sending", "sent" or "failed".
 * `cheer` is { eventId, sent } from cheerService.getCheerableWorkouts, and `progress`
 * what has happened on Home since, by event.
 */
export function cheerState(cheer, progress = {}) {
  if (!cheer?.eventId) {
    return "none";
  }

  return cheer.sent ? "sent" : progress[cheer.eventId] ?? "ready";
}

/** The cheer for a friend's workout, or null when it takes none. */
export function cheerOf(person, cheers) {
  return person?.workoutId == null ? null : cheers?.[String(person.workoutId)] ?? null;
}

/**
 * Sends cheers, one at a time for each workout: a second tap while one is on its way,
 * or after it arrived, sends nothing. One that failed can be sent again. `send` is
 * cheerService.sendCheer and `onChange(eventId, state)` what Home shows.
 */
export function createCheerer({ send, onChange }) {
  const busy = new Set();

  return async function cheer(eventId) {
    if (!eventId || busy.has(eventId)) {
      return;
    }

    busy.add(eventId);
    onChange(eventId, "sending");

    let sent = false;

    try {
      const result = await send({ eventId, preset: CHEER_PRESET });

      sent = result === "sent" || result === "already_sent";
    } catch (error) {
      console.warn("Could not send the cheer:", error);
    }

    if (!sent) {
      busy.delete(eventId);
    }

    onChange(eventId, sent ? "sent" : "failed");
  };
}
