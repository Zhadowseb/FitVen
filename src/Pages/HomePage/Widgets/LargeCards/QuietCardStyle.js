import { StyleSheet } from "react-native";

export default StyleSheet.create({
  // Room for the remove button on the right.
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingLeft: 14,
    paddingRight: 44,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  copy: { flex: 1, minWidth: 0 },
  title: { fontSize: 16, lineHeight: 20, fontWeight: "700" },
  body: { marginTop: 1, fontSize: 13.5, lineHeight: 17 },
});
