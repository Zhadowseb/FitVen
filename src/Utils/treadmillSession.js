// A treadmill interval workout while it runs: which step it is on, how long
// that step has gone, whether the clock is paused, and when a rest hands over
// to the next interval by itself.
//
// Plain state in, plain state out, with the time passed in, so
// scripts/test-treadmill-session.js can walk a whole workout through without a
// clock. Services/treadmillService.js keeps one of these in memory and tells
// the screens when it changes.
//
// The rules:
// - An interval, a warm-up or a cool-down is done when the runner says so.
//   Its worked-out time counts down, then counts up as "over".
// - A rest counts down (plus any "+30 sek") and then, when an interval comes
//   next, gives GET_READY_SECONDS to speed the belt up before that interval
//   starts on its own. A rest with nothing after it simply ends.
// - Pause stops every clock; nothing hands over while paused.

import { GET_READY_SECONDS, EXTRA_PAUSE_SECONDS } from "./treadmillPlan";

export const IDLE = Object.freeze({
  status: "idle",
  stepIndex: -1,
  stepBankedMs: 0,
  stepResumedAt: null,
  extraSeconds: 0,
});

/** Seconds the current step has run, at `now` (ms). */
export function stepElapsedSeconds(state, now) {
  const running = state?.stepResumedAt != null ? Math.max(0, now - state.stepResumedAt) : 0;

  return ((state?.stepBankedMs ?? 0) + running) / 1000;
}

export function start(state, { now, stepIndex }) {
  if (stepIndex < 0) {
    return { ...IDLE, status: "done" };
  }

  return { status: "running", stepIndex, stepBankedMs: 0, stepResumedAt: now, extraSeconds: 0 };
}

export function pause(state, { now }) {
  if (state?.status !== "running") {
    return state;
  }

  return {
    ...state,
    status: "paused",
    stepBankedMs: state.stepBankedMs + Math.max(0, now - (state.stepResumedAt ?? now)),
    stepResumedAt: null,
  };
}

export function resume(state, { now }) {
  if (state?.status !== "paused") {
    return state;
  }

  return { ...state, status: "running", stepResumedAt: now };
}

export function addExtraRest(state) {
  return { ...state, extraSeconds: (state?.extraSeconds ?? 0) + EXTRA_PAUSE_SECONDS };
}

/**
 * The current step is over. Returns the new state and what to write for the
 * step that ended: its index and the seconds it took.
 */
export function completeStep(state, { now, nextIndex }) {
  const seconds = Math.round(stepElapsedSeconds(state, now));
  const completed = { stepIndex: state.stepIndex, seconds };

  if (nextIndex < 0) {
    return { state: { ...IDLE, status: "done" }, completed };
  }

  return {
    state: {
      status: state.status,
      stepIndex: nextIndex,
      stepBankedMs: 0,
      stepResumedAt: state.status === "running" ? now : null,
      extraSeconds: 0,
    },
    completed,
  };
}

/**
 * When the running rest turns into "ready" and when it hands over, in ms, or
 * null when nothing hands over by itself: paused, or a step the runner ends.
 * `readyAt` is null when no interval comes next - the rest simply ends.
 *
 * The service waits for these, not the screen, so a run goes on while the
 * runner is somewhere else in the app (Services/treadmillService.js).
 */
export function handOverTimes(state, timeline) {
  const step = timeline?.[state?.stepIndex];

  if (state?.status !== "running" || step?.kind !== "pause" || state.stepResumedAt == null) {
    return null;
  }

  // When the rest began, had it never been paused.
  const startedAt = state.stepResumedAt - (state.stepBankedMs ?? 0);
  const restMs = (step.plannedSeconds + (state.extraSeconds ?? 0)) * 1000;
  const getsReady = timeline[state.stepIndex + 1]?.kind === "interval";

  return {
    readyAt: getsReady ? startedAt + restMs : null,
    handOverAt: startedAt + restMs + (getsReady ? GET_READY_SECONDS * 1000 : 0),
  };
}

/**
 * What the screen shows for the current step at `now`:
 * - phase: "warmup" | "interval" | "rest" | "ready" | "cooldown"
 * - countdown: the big number, in seconds (counting down)
 * - overSeconds: past the worked-out time (intervals only)
 * - handOver: true when a rest is over and the next step should start now
 */
export function describe(state, timeline, now) {
  const step = timeline?.[state?.stepIndex];

  if (!step) {
    return null;
  }

  const elapsed = stepElapsedSeconds(state, now);

  if (step.kind !== "pause") {
    const remaining = step.plannedSeconds - elapsed;

    return {
      phase: step.kind,
      step,
      elapsed,
      countdown: Math.max(0, remaining),
      overSeconds: remaining < 0 ? -remaining : 0,
      handOver: false,
    };
  }

  const restSeconds = step.plannedSeconds + (state.extraSeconds ?? 0);
  const next = timeline[state.stepIndex + 1] ?? null;
  const getsReady = next?.kind === "interval";

  if (elapsed < restSeconds) {
    return {
      phase: "rest",
      step,
      next,
      elapsed,
      countdown: restSeconds - elapsed,
      overSeconds: 0,
      handOver: false,
    };
  }

  if (getsReady && elapsed < restSeconds + GET_READY_SECONDS) {
    return {
      phase: "ready",
      step,
      next,
      elapsed,
      countdown: restSeconds + GET_READY_SECONDS - elapsed,
      overSeconds: 0,
      handOver: false,
    };
  }

  return { phase: getsReady ? "ready" : "rest", step, next, elapsed, countdown: 0, overSeconds: 0, handOver: true };
}
