// The sums behind a treadmill interval workout (WorkoutTypes/Treadmill/).
//
// A treadmill shows speed, not pace, and nothing on the phone measures the
// belt. So every segment is planned as a distance and a speed, and its time is
// worked out from the two: 0.4 km at 13.3 km/h is 1:48. During the workout the
// clock counts that time down and the distance shown is an estimate from the
// speed - "ca. 340 m" - until the runner says the interval is done.
//
// The segments are rows in the Run table, as a walk's one segment is: distance
// in km, `pace` as "m:ss" per km (the table's own format, so a treadmill row
// reads like any other run row), `time` in minutes. The speed is not stored;
// it is the pace turned round.
//
// Pure, so scripts/test-treadmill-plan.js runs it in Node.

export const TREADMILL_WORKOUT_TYPE = "Treadmill";

// What a new segment starts as. Numbers a runner would change, not advice.
export const DEFAULT_INTERVAL = { distanceKm: 0.4, speedKmh: 13 };
export const DEFAULT_PAUSE = { distanceKm: 0.2, speedKmh: 8 };
export const DEFAULT_WARMUP = { distanceKm: 1, speedKmh: 9 };
export const DEFAULT_COOLDOWN = { distanceKm: 1, speedKmh: 8 };

// The seconds of "get ready" before an interval that follows a pause, and
// what "+30 sek pause" adds.
export const GET_READY_SECONDS = 5;
export const EXTRA_PAUSE_SECONDS = 30;

const toNumber = (value) => {
  const number = Number(String(value ?? "").replace(",", "."));

  return Number.isFinite(number) ? number : NaN;
};

/** Speed in km/h, one decimal, from a pace in minutes per km. */
export function speedFromPaceMinutes(paceMinutes) {
  const pace = toNumber(paceMinutes);

  if (!(pace > 0)) {
    return null;
  }

  return Math.round((60 / pace) * 10) / 10;
}

/** "m:ss" per km for a speed in km/h - the Run table's pace format. */
export function paceTextFromSpeed(speedKmh) {
  const speed = toNumber(speedKmh);

  if (!(speed > 0)) {
    return null;
  }

  const totalSeconds = Math.round(3600 / speed);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/** Minutes per km from "m:ss", "m'ss" or a plain number of minutes. */
export function paceMinutesFromText(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const text = String(value).trim().replace(",", ".");
  const split = text.match(/^(\d+)[:'](\d{1,2})$/);

  if (split) {
    return Number(split[1]) + Number(split[2]) / 60;
  }

  const number = Number(text);

  return Number.isFinite(number) && number > 0 ? number : null;
}

/** Speed in km/h of a stored row, or null when it has no pace. */
export function speedOfRow(row) {
  return speedFromPaceMinutes(paceMinutesFromText(row?.pace));
}

/** Whole seconds to run `distanceKm` at `speedKmh`. 0 when either is missing. */
export function segmentSeconds({ distanceKm, speedKmh }) {
  const distance = toNumber(distanceKm);
  const speed = toNumber(speedKmh);

  if (!(distance > 0) || !(speed > 0)) {
    return 0;
  }

  return Math.round((distance / speed) * 3600);
}

/** "1:48", "12:05", "1:02:30". Negative time is shown as 0:00. */
export function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const ss = String(seconds).padStart(2, "0");

  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}`
    : `${minutes}:${ss}`;
}

/** "0,4" / "0.4" - a distance in km with one decimal, two below 0.1 km. */
export function formatKm(distanceKm, decimalSeparator = ",") {
  const distance = toNumber(distanceKm);

  if (!(distance > 0)) {
    return `0${decimalSeparator}0`;
  }

  const text = distance < 0.1 ? distance.toFixed(2) : distance.toFixed(1);

  return text.replace(".", decimalSeparator);
}

/** "13,3" / "13.3" - a speed in km/h with one decimal. */
export function formatSpeed(speedKmh, decimalSeparator = ",") {
  const speed = toNumber(speedKmh);

  return speed > 0 ? speed.toFixed(1).replace(".", decimalSeparator) : "–";
}

const SECTION_ORDER = { WARMUP: 1, WORKING_SET: 2, COOLDOWN: 3 };

function sectionOf(row) {
  const type = String(row?.type ?? "").trim().toUpperCase().replace(/[- ]/g, "_");

  if (type === "WARMUP" || type === "WARM_UP") return "WARMUP";
  if (type === "COOLDOWN" || type === "COOL_DOWN") return "COOLDOWN";

  return "WORKING_SET";
}

/**
 * The rows of a workout as the steps it is run in: warm-up, the intervals
 * with their pauses, cool-down. Each step has its distance, speed and planned
 * seconds. Intervals are numbered 1, 2, 3; pauses, warm-up and cool-down are
 * not.
 */
export function buildTimeline(rows = []) {
  const ordered = [...rows].sort((a, b) => {
    const section = SECTION_ORDER[sectionOf(a)] - SECTION_ORDER[sectionOf(b)];

    if (section !== 0) return section;

    const setNumber = Number(a.set_number ?? 0) - Number(b.set_number ?? 0);

    if (setNumber !== 0) return setNumber;

    // A pause belongs before the interval with the same number.
    const pause = Number(b.is_pause ?? 0) - Number(a.is_pause ?? 0);

    if (pause !== 0) return pause;

    return Number(a.Run_id ?? 0) - Number(b.Run_id ?? 0);
  });

  let intervalNumber = 0;

  return ordered.map((row) => {
    const section = sectionOf(row);
    const isPause = Number(row.is_pause ?? 0) === 1;
    const kind =
      section === "WARMUP"
        ? "warmup"
        : section === "COOLDOWN"
          ? "cooldown"
          : isPause
            ? "pause"
            : "interval";

    if (kind === "interval") {
      intervalNumber += 1;
    }

    const distanceKm = toNumber(row.distance) > 0 ? toNumber(row.distance) : 0;
    const speedKmh = speedOfRow(row);

    return {
      runId: row.Run_id ?? null,
      kind,
      number: kind === "interval" ? intervalNumber : null,
      distanceKm,
      speedKmh,
      plannedSeconds: segmentSeconds({ distanceKm, speedKmh }),
      done: Number(row.done ?? 0) === 1,
      // How long it really took, once it is done.
      actualSeconds: Number(row.actual_duration_seconds) > 0 ? Number(row.actual_duration_seconds) : null,
      // And how far it went - less than planned when the run was ended in it.
      actualKm: Number(row.actual_distance) > 0 ? Number(row.actual_distance) : null,
    };
  });
}

/** What the summary card shows: the intervals, the time and the distance. */
export function planTotals(timeline = []) {
  return timeline.reduce(
    (totals, step) => ({
      intervals: totals.intervals + (step.kind === "interval" ? 1 : 0),
      seconds: totals.seconds + step.plannedSeconds,
      distanceKm: totals.distanceKm + step.distanceKm,
    }),
    { intervals: 0, seconds: 0, distanceKm: 0 }
  );
}

/**
 * Where a step stands `elapsedSeconds` after it began.
 *
 * An interval or a warm-up/cool-down counts its planned time down; past it,
 * it counts up as "over" until the runner presses Done. The distance is the
 * speed times the time, so it is an estimate, and it may pass the target.
 *
 * A pause counts down too (with any extra seconds added), and then the next
 * interval gets GET_READY_SECONDS of "get ready" before it starts by itself.
 */
export function stepProgress(step, elapsedSeconds, { extraSeconds = 0 } = {}) {
  const elapsed = Math.max(0, Number(elapsedSeconds) || 0);
  const planned = Math.max(0, (step?.plannedSeconds ?? 0) + (Number(extraSeconds) || 0));
  const estimatedKm = step?.speedKmh > 0 ? (step.speedKmh * elapsed) / 3600 : 0;
  const ratio = step?.distanceKm > 0 ? estimatedKm / step.distanceKm : planned > 0 ? elapsed / planned : 0;

  return {
    remainingSeconds: Math.max(0, planned - elapsed),
    overSeconds: Math.max(0, elapsed - planned),
    isOver: planned > 0 && elapsed > planned,
    estimatedKm,
    ratio: Math.max(0, Math.min(1, ratio)),
  };
}

/** The index of the first step not done, or -1 when every step is. */
export function firstOpenStepIndex(timeline = []) {
  return timeline.findIndex((step) => !step.done);
}
