import { StyleSheet } from "react-native";

import { MARKS_ROOM } from "@utils/homeEditing";

export default StyleSheet.create({
  layer: { position: "absolute", zIndex: 6, left: -MARKS_ROOM, top: -MARKS_ROOM, padding: MARKS_ROOM },
  // As large as the card.
  card: { flex: 1 },
  seen: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
  // Both have their middle 9 inside the card's right side.
  remove: {
    position: "absolute",
    top: -5,
    right: -5,
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  gear: { position: "absolute", bottom: -6, right: -6, borderRadius: 15 },
  field: { position: "absolute", right: -8, width: 44, height: 44 },
  high: { top: -8 },
  low: { bottom: -8 },
  size: { position: "absolute", left: 4, bottom: -17, paddingHorizontal: 6 },
  sizeText: { fontSize: 12, lineHeight: 14, fontWeight: "700" },
  // 44 high around the grip, which lies on the frame's lower line.
  handle: {
    position: "absolute",
    bottom: -32,
    left: "50%",
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  handleWide: { width: 88, marginLeft: -44 },
  // Narrower, so it does not reach the gear on a small phone.
  handleHalf: { width: 64, marginLeft: -32 },
  grip: { width: 44, height: 7, borderRadius: 4 },
});
