import { StyleSheet } from "react-native";

// Between two cards; the rail snaps to a card's width plus this.
export const RAIL_GAP = 9;

// Layout only. Colours are read from `theme` in the component body:
// applyAccentTheme() mutates Colors at runtime, and StyleSheet.create runs once.
export default StyleSheet.create({
  rail: { paddingHorizontal: 20, gap: RAIL_GAP },
  placeholders: { flexDirection: "row", gap: RAIL_GAP },
});
