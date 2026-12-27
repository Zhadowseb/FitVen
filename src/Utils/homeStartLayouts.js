// The layouts Home can start with, by name, and which one it is when nobody has
// picked. Only data, in the format of docs/HOME-WIDGETS.md: add or change one here
// and nothing else has to know. They are drawn at the `width` written on them and
// fitted to the phone like any kept layout.
//
// A name is kept on people's phones when they pick it, so one that has been in the
// shop is never renamed or removed.

export const DEFAULT_START_LAYOUT = "standard";

export const START_LAYOUTS = {
  // TEMPORARY, both of them. The real ones are being drawn; neither is approved by the
  // owner.
  standard: {
    v: 1,
    width: 360,
    snap: true,
    items: [
      { id: "friends-start", kind: "friends", size: "W", col: "full", y: 16 },
      { id: "quick-start", kind: "quick", size: "X", col: "full", y: 164 },
      { id: "center-start", kind: "center", size: "L", col: "full", y: 420 },
      { id: "explore-start", kind: "explore", size: "X", col: "full", y: 560 },
      { id: "days-start", kind: "days", size: "W", col: "full", y: 708 },
      { id: "steps-start", kind: "steps", size: "W", col: "full", y: 828 },
    ],
  },
  // "Build your own".
  own: { v: 1, width: 360, snap: true, items: [] },
};
