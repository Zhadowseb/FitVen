import { StyleSheet } from "react-native";

export default StyleSheet.create({
  row: { flexDirection: "row", gap: 10 },
  // To both sides of the screen, so the third one peeks in at the edge.
  rail: { marginHorizontal: -16 },
  railContent: { gap: 10, paddingHorizontal: 16 },
  card: { flexGrow: 1, borderRadius: 18, borderWidth: 1, overflow: "hidden" },
  // As wide as the page leaves it, however long the texts are.
  shared: { flexBasis: 0, minWidth: 0 },
  railCard: { flexGrow: 0 },
  beside: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12 },
  stacked: { justifyContent: "space-between", padding: 9 },
  who: { flexDirection: "row", alignItems: "center", gap: 9 },
  whoBeside: { flex: 1, minWidth: 0, alignSelf: "stretch", gap: 12 },
  copy: { flex: 1, minWidth: 0 },
  nameLine: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  name: { flexShrink: 1, fontSize: 16, lineHeight: 20, fontWeight: "700" },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  // In the ring of the card's own colour that lifts it off the face.
  faceDot: {
    position: "absolute",
    right: -4,
    bottom: -4,
    width: 13,
    height: 13,
    borderRadius: 6.5,
    borderWidth: 2,
  },
  minutes: { flexShrink: 0, fontSize: 13, lineHeight: 20 },
  below: { flexShrink: 1, fontSize: 13, lineHeight: 17 },
  cheer: {
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  cheerHalf: { paddingHorizontal: 4 },
  cheerTight: { paddingHorizontal: 0 },
  cheerText: { flexShrink: 1, fontSize: 13.5, lineHeight: 18, fontWeight: "700" },
  sending: { opacity: 0.5 },
});
