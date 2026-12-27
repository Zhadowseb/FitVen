// The layouts Home can start with, by name, and which one it is when nobody has
// picked. Only data, in the format of docs/HOME-WIDGETS.md: add or change one here
// and nothing else has to know. They are drawn at the `width` written on them and
// fitted to the phone like any kept layout.

export const DEFAULT_START_LAYOUT = "temporary";

export const START_LAYOUTS = {
  // TEMPORARY. The real ones are being drawn; this one is not approved by the owner.
  temporary: {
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
};
