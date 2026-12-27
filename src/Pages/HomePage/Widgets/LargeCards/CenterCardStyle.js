import { StyleSheet } from "react-native";

export const PHOTO_WIDTH = 104;

export default StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
  },
  large: { gap: 16, paddingRight: 8 },
  noPhoto: { width: PHOTO_WIDTH, alignItems: "center", justifyContent: "center" },
  letters: { fontSize: 26, lineHeight: 32, fontWeight: "900", letterSpacing: -0.5 },
  copy: { flex: 1, minWidth: 0 },
  kicker: {
    fontSize: 9.5,
    lineHeight: 12,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  name: { marginTop: 4, fontSize: 19, lineHeight: 23, fontWeight: "700", letterSpacing: -0.2 },
  chooseBody: { fontSize: 13, lineHeight: 17 },
  choose: { marginTop: 9, fontSize: 14, lineHeight: 18, fontWeight: "700" },
  users: { marginTop: 12 },
  number: { flexDirection: "row", alignItems: "center", gap: 7 },
  value: { fontSize: 22, lineHeight: 24, fontWeight: "700", fontVariant: ["tabular-nums"] },
  valueLabel: { fontSize: 12, lineHeight: 15 },
  small: { gap: 12, paddingHorizontal: 14 },
  smallCopy: { flex: 1, minWidth: 0 },
  smallKicker: { fontSize: 11, lineHeight: 14 },
  smallName: { fontSize: 14.5, lineHeight: 18, fontWeight: "700" },
  smallUsers: { flexShrink: 0, fontSize: 12.5, lineHeight: 16, fontWeight: "700" },
});
