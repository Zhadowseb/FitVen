import { StyleSheet } from "react-native";

export default StyleSheet.create({
  // The space down to what comes next is the text's own, so it is tapped too:
  // 44 in all on one line, with the 12 above it.
  note: {
    paddingBottom: 12,
  },
  overlineRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 28,
  },
  overline: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  spacer: {
    flex: 1,
  },
  doneButton: {
    height: 28,
    paddingHorizontal: 12,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  doneText: {
    fontSize: 12,
    fontWeight: "800",
  },
  noteText: {
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 20,
  },
  // Laid out as the text it takes the place of, so no word moves as it opens.
  input: {
    minHeight: 32,
    fontSize: 14,
    fontWeight: "600",
    lineHeight: 20,
    borderWidth: 0,
    borderRadius: 0,
    paddingHorizontal: 0,
    paddingTop: 0,
    paddingBottom: 12,
  },
  previous: {
    paddingBottom: 12,
  },
  previousDate: {
    fontSize: 10.5,
    fontWeight: "700",
  },
  previousText: {
    fontSize: 12.5,
    fontWeight: "600",
    lineHeight: 18,
  },
});
