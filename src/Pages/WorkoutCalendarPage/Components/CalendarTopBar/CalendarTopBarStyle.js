import { StyleSheet } from "react-native";

export default StyleSheet.create({
  topBar: {
    overflow: "hidden",
  },
  // Centred on the top right corner of the screen.
  glow: {
    position: "absolute",
    top: -215,
    right: -225,
  },
  // Tight enough for the longest pair, "Septembre 2026" beside "Aujourd'hui",
  // on a 360 px wide phone.
  titleRow: {
    minHeight: 40,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 14,
    paddingHorizontal: 16,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  title: {
    flex: 1,
    minWidth: 0,
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  todayButton: {
    minHeight: 36,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingLeft: 8,
    paddingRight: 11,
    flexShrink: 0,
  },
  todayText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: "800",
  },
  arrowDown: {
    transform: [{ rotate: "180deg" }],
  },
  // The same side padding as the list, so each name stands over its days.
  weekdayRow: {
    flexDirection: "row",
    marginTop: 18,
    paddingHorizontal: 9.5,
    paddingBottom: 9,
  },
  weekday: {
    flex: 1,
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "800",
    textAlign: "center",
  },
});
