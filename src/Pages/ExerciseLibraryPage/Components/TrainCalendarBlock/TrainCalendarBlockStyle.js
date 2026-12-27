import { StyleSheet } from "react-native";

// Layout only: the colours are applied inline (see src/Pages/AGENTS.md).
export default StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },

  headerCopy: {
    flex: 1,
    minWidth: 0,
  },

  title: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: "800",
  },

  // The height is held while the week loads, so the title does not jump.
  subtitle: {
    minHeight: 16,
    marginTop: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },

  // Out by the slots' own side padding, so the first and the last day stand on
  // the page's edges.
  weeks: {
    marginHorizontal: -2.5,
  },

  week: {
    flexDirection: "row",
  },

  weekday: {
    flex: 1,
    paddingTop: 12,
    paddingBottom: 3,
    fontSize: 11,
    lineHeight: 13,
    fontWeight: "800",
    textAlign: "center",
    textTransform: "uppercase",
  },

  daySlot: {
    flex: 1,
    paddingHorizontal: 2.5,
    paddingVertical: 3,
  },
});
