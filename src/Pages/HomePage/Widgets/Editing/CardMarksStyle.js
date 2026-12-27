import { StyleSheet } from "react-native";

// Both have their middle 9 inside the card's right side.
export default StyleSheet.create({
  place: { position: "absolute", zIndex: 6 },
  seen: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 },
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
});
