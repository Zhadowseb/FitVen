import { StyleSheet } from "react-native";

export default StyleSheet.create({
  box: {
    marginHorizontal: 16,
    alignItems: "center",
    paddingTop: 22,
    paddingHorizontal: 20,
    paddingBottom: 20,
    borderRadius: 18,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  title: { fontSize: 19, lineHeight: 24, fontWeight: "700", textAlign: "center" },
  body: {
    maxWidth: 260,
    marginTop: 4,
    marginBottom: 16,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  button: {
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 15,
    paddingRight: 20,
    borderRadius: 22,
  },
  buttonText: { flexShrink: 1, fontSize: 15, lineHeight: 20, fontWeight: "700" },
});
