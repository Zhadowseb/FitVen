// When a finger on Home is a tap and when it only scrolls the page: one rule for
// every card. Android does not end a tap when the page starts to scroll, so
// without a limit a quick swipe opens whatever it started on. No default values in
// the functions: on the UI thread TAP is only known inside them.
export const TAP = {
  ms: 300, // longer than this is not a tap
  slop: 9, // how far the finger may move; Android starts to scroll after 8
  rest: 120, // still for this long, the page has come to rest
  scroll: 1, // how little the page may have moved while the finger was down
};

export function scrolled(from, to, limit) {
  "worklet";
  return Math.abs(to - from) > limit;
}
// Was the page still moving when the finger landed? Then it only stops it.
export function stillRolling(movedAt, now) {
  "worklet";
  return now - movedAt < TAP.rest;
}
export function touchIsTap(rolling, from, to) {
  "worklet";
  return !rolling && !scrolled(from, to, TAP.scroll);
}
