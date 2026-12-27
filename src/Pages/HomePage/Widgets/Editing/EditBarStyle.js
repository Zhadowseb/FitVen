import { StyleSheet } from "react-native";

export default StyleSheet.create({
  bar: { position: "absolute", left: 16, right: 16, bottom: 18, gap: 14 },
  note: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderRadius: 16,
    borderWidth: 1,
    paddingLeft: 16,
    paddingVertical: 3,
  },
  noteCopy: { flexShrink: 1 },
  noteText: { fontSize: 14, lineHeight: 18, fontWeight: "700" },
  noteSub: { fontSize: 12, lineHeight: 16 },
  undo: { minHeight: 44, justifyContent: "center", paddingHorizontal: 16 },
  buttons: { flexDirection: "row", alignItems: "center", justifyContent: "flex-end", gap: 12 },
  snap: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    paddingHorizontal: 15,
    borderRadius: 24,
  },
  snapText: { fontSize: 14, lineHeight: 18, fontWeight: "700" },
  add: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center" },
});
