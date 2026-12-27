// The layouts Home can start with, by name, and which one it is when nobody has
// picked. Only data, in the format of docs/HOME-WIDGETS.md: add or move a card here
// and nothing else has to know. They are drawn at the `width` written on them and
// fitted to the phone like any kept layout.
//
// They only decide what is put on Home the first time. Whoever has picked one, or
// changed anything, keeps a layout of their own, and a change here never reaches it.

export const DEFAULT_START_LAYOUT = "standard";

export const START_LAYOUTS = {
  standard: {
    v: 1,
    width: 360,
    snap: true,
    items: [
      { id: "friends-start", kind: "friends", size: "W", col: "full", y: 16 },
      { id: "start-start", kind: "start", size: "W", col: "full", y: 172 },
      { id: "center-start", kind: "center", size: "L", col: "full", y: 276 },
      { id: "tip-start", kind: "tip", size: "W", col: "full", y: 416 },
      { id: "days-start", kind: "days", size: "W", col: "full", y: 504 },
    ],
  },
  // "Build your own".
  own: {
    v: 1,
    width: 360,
    snap: true,
    items: [{ id: "friends-start", kind: "friends", size: "W", col: "full", y: 16 }],
  },
};
