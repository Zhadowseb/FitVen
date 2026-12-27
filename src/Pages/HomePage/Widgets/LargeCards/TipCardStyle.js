import { StyleSheet } from "react-native";

export default StyleSheet.create({
  box: { flexDirection: "row", borderRadius: 18, borderWidth: 1, overflow: "hidden" },
  tip: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: 14 },
  pressed: { opacity: 0.7 },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, lineHeight: 20, fontWeight: "700" },
  body: { marginTop: 1, fontSize: 13.5, lineHeight: 17 },
  close: { width: 44, alignItems: "center", justifyContent: "center" },
});
