import { StyleSheet } from "react-native";

// Layout only; the colours come from the theme in WorkoutPlayerBar.js.
export default StyleSheet.create({
  // In the column above the tabs, not over the screen: nothing on a screen
  // goes under it, and Android only takes a tap inside its parent's bounds.
  wrap: {
    paddingHorizontal: 10,
    paddingTop: 6,
    paddingBottom: 8,
  },
  bar: {
    minHeight: 58,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingLeft: 10,
    paddingRight: 14,
    paddingVertical: 8,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.35,
    shadowRadius: 18,
    elevation: 8,
  },
  toggle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  pauseGlyph: {
    flexDirection: "row",
    gap: 4,
  },
  pauseBar: {
    width: 4,
    height: 14,
    borderRadius: 1.5,
  },
  // Everything right of the square: the name, the line, the clock.
  open: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  text: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    fontWeight: "800",
  },
  subtitle: {
    fontSize: 12.5,
    marginTop: 2,
  },
  time: {
    fontSize: 19,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  chevron: {
    transform: [{ rotate: "-90deg" }],
  },
});
