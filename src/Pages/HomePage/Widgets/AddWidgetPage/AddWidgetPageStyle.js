import { StyleSheet } from "react-native";

export default StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", minHeight: 52, paddingRight: 16 },
  back: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 20, lineHeight: 26, fontWeight: "700", letterSpacing: -0.3 },
  groups: { gap: 6, paddingHorizontal: 16, paddingVertical: 6 },
  group: { minHeight: 34, justifyContent: "center", paddingHorizontal: 13, borderRadius: 17 },
  groupText: { fontSize: 13, lineHeight: 17, fontWeight: "700" },
  list: { paddingHorizontal: 16 },
  widget: { marginTop: 16 },
  row: {
    minHeight: 36,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 7,
  },
  name: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: "700" },
  onHome: { fontSize: 13, lineHeight: 17, fontWeight: "700" },
  add: { minHeight: 34, justifyContent: "center", paddingHorizontal: 14, borderRadius: 17 },
  addText: { fontSize: 13.5, lineHeight: 18, fontWeight: "700" },
  card: { flexDirection: "row", alignItems: "center", gap: 12 },
  dimmed: { opacity: 0.4 },
  // To both sides of the screen, as on Home.
  edge: { marginHorizontal: -16 },
  about: { flex: 1, fontSize: 13, lineHeight: 18 },
});
