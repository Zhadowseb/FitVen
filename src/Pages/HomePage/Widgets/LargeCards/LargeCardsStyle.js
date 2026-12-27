import { StyleSheet } from "react-native";

export const FRIEND_PLACEHOLDERS = [0, 1, 2, 3];

// The page's margin (20) on the parts, and the space over them, undone.
export default StyleSheet.create({
  sectionBleed: { marginHorizontal: -20, marginTop: -16 },
  explore: { marginHorizontal: -4, marginTop: -16 },
  steps: { marginHorizontal: -20, marginTop: -12 },
  fan: { marginTop: -6 },
  noSplit: { justifyContent: "center", paddingHorizontal: 16 },
  faces: { flexDirection: "row", gap: 12, marginHorizontal: 20 },
  face: { width: 66, height: 66, borderRadius: 33 },
});
