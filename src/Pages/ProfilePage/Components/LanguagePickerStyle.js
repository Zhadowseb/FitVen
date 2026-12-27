import { StyleSheet } from "react-native";

// Layout only. Colours are read from `theme` in the component body.
export default StyleSheet.create({
  title: { fontSize: 20, lineHeight: 25, fontWeight: "800", letterSpacing: -0.4, paddingBottom: 14 },
  choices: { gap: 8 },
  row: {
    minHeight: 50,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  copy: { flex: 1, minWidth: 0, gap: 1 },
  name: { fontSize: 14.5, lineHeight: 19, fontWeight: "800" },
  detail: { fontSize: 11.5, lineHeight: 15, fontWeight: "600" },
  check: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
});
