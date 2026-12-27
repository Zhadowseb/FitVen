import { StyleSheet } from "react-native";

export default StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 18,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
  },
  number: {
    minWidth: 26,
    fontSize: 44,
    lineHeight: 46,
    fontWeight: "800",
    letterSpacing: -2,
    fontVariant: ["tabular-nums"],
  },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: "700" },
  sub: { fontSize: 13.5, lineHeight: 18 },
});
