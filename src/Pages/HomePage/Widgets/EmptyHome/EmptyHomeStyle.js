import { StyleSheet } from "react-native";

export default StyleSheet.create({
  box: {
    marginTop: 60,
    marginHorizontal: 16,
    alignItems: "center",
    paddingVertical: 30,
    paddingHorizontal: 20,
    borderRadius: 22,
    borderWidth: 2,
    borderStyle: "dashed",
  },
  title: { fontSize: 19, lineHeight: 24, fontWeight: "700", textAlign: "center" },
  body: { marginTop: 6, fontSize: 14, lineHeight: 20, textAlign: "center" },
  button: {
    marginTop: 18,
    minHeight: 44,
    paddingHorizontal: 18,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: { fontSize: 14, fontWeight: "800" },
});
