// A finished treadmill run as a post in the feed (WorkoutSummaryCard's
// TreadmillSummaryBody), and the sums the card draws from it.
//
// The numbers are the ones the finish screen shows: the intervals that were
// run, the time on the workout's clock, and about how far - the distance of
// the steps that were done, rests included, since the belt keeps moving and
// the phone cannot see it. Every step's speed is the one it was planned at.
//
// Pure, so scripts/test-treadmill-post.js runs it in Node.

export const TREADMILL_POST_VERSION = 1;

const positive = (value) => {
  const number = Number(value);

  return Number.isFinite(number) && number > 0 ? number : null;
};

// What a done step ran: what was written when it ended, and the plan when
// nothing was - the same as the finish screen counts.
const kmOf = (step) => positive(step?.actualKm) ?? positive(step?.distanceKm) ?? 0;
const secondsOf = (step) => positive(step?.actualSeconds) ?? positive(step?.plannedSeconds) ?? 0;

/**
 * The payload of a treadmill run's post, from its steps (buildTimeline in
 * Utils/treadmillPlan.js) and the seconds on the workout's clock. Null when
 * nothing was run, so a workout with no record of its steps on this phone
 * never posts zeros, nor overwrites a good post with them.
 *
 * The time is `durationSeconds`, the name a strength post uses, so an app
 * from before the treadmill card still shows the right minutes on it.
 * `summaryOnly` (the "summary only" post setting) leaves the steps out.
 */
export function buildTreadmillPayload(timeline = [], { elapsedSeconds = 0, summaryOnly = false } = {}) {
  const steps = Array.isArray(timeline) ? timeline : [];
  const done = steps.filter((step) => step?.done);

  if (done.length === 0) {
    return null;
  }

  const meters = Math.round(done.reduce((sum, step) => sum + kmOf(step), 0) * 1000);
  const stepSeconds = done.reduce((sum, step) => sum + secondsOf(step), 0);
  // The clock is the time of the run: it holds the "get ready" seconds and
  // any extra rest that the steps' own times do not. Without it, the steps'.
  const seconds = Math.round(positive(elapsedSeconds) ?? stepSeconds);

  if (!(meters > 0) && !(seconds > 0)) {
    return null;
  }

  return {
    version: TREADMILL_POST_VERSION,
    intervalCount: done.filter((step) => step.kind === "interval").length,
    plannedIntervalCount: steps.filter((step) => step?.kind === "interval").length,
    distanceMeters: meters > 0 ? meters : null,
    durationSeconds: seconds,
    steps: summaryOnly
      ? []
      : done.map((step) => ({
          kind: step.kind,
          number: step.kind === "interval" ? step.number ?? null : null,
          distanceMeters: Math.round(kmOf(step) * 1000),
          speedKmh: positive(step.speedKmh) === null ? null : Math.round(step.speedKmh * 10) / 10,
          seconds: Math.round(secondsOf(step)),
        })),
  };
}

/* --------------------------------------------------------------- drawing -- */

/**
 * What the card shows, from the payload alone. A number that cannot be
 * worked out is null, never 0 or Infinity: the average speed and the pace
 * need both a distance and a time, the top speed needs the steps (a "summary
 * only" post has none).
 */
export function treadmillPostStats(payload) {
  const distanceMeters = positive(payload?.distanceMeters);
  const seconds = positive(payload?.durationSeconds);
  const intervals = Math.max(0, Math.round(Number(payload?.intervalCount) || 0));
  const plannedIntervals = Math.max(intervals, Math.round(Number(payload?.plannedIntervalCount) || 0));
  const steps = Array.isArray(payload?.steps) ? payload.steps : [];
  const intervalSpeeds = steps
    .filter((step) => step?.kind === "interval")
    .map((step) => positive(step?.speedKmh))
    .filter((speed) => speed !== null);

  return {
    distanceMeters,
    seconds,
    intervals,
    plannedIntervals,
    // Over the whole run, rests and all: the distance over the clock.
    avgSpeedKmh: distanceMeters && seconds ? (distanceMeters / seconds) * 3.6 : null,
    paceSecondsPerKm: distanceMeters && seconds ? seconds / (distanceMeters / 1000) : null,
    topSpeedKmh: intervalSpeeds.length > 0 ? Math.max(...intervalSpeeds) : null,
  };
}

/**
 * The run as bars for the card: one a step, as wide as the step took and as
 * tall as its speed against the fastest (from zero, so a rest at half the
 * speed is half the height). Empty when there are fewer than two steps to
 * draw - there is no shape to one.
 */
export function treadmillSpeedProfile(payload) {
  const steps = (Array.isArray(payload?.steps) ? payload.steps : []).filter(
    (step) => positive(step?.seconds) !== null && positive(step?.speedKmh) !== null
  );

  if (steps.length < 2) {
    return [];
  }

  const fastest = Math.max(...steps.map((step) => Number(step.speedKmh)));

  return steps.map((step) => ({
    kind: step.kind,
    weight: Number(step.seconds),
    ratio: Number(step.speedKmh) / fastest,
  }));
}

/** The interval count as the card writes it: "6", or "4/6" for a run ended early. */
export function formatIntervalCount({ intervals, plannedIntervals }) {
  return plannedIntervals > intervals ? `${intervals}/${plannedIntervals}` : String(intervals);
}
