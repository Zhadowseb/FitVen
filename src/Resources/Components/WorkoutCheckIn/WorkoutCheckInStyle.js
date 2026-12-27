import { StyleSheet } from "react-native";

// Layout only; the colours are set where the theme is known. The dialog's
// shape is ThemedConfirmModal's, with two answers that both mean something.
export default StyleSheet.create({
  modal: {
    width: "84%",
    maxWidth: 380,
  },
  message: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "600",
    textAlign: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 6,
  },
  button: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontSize: 13,
    fontWeight: "800",
    textAlign: "center",
  },
});
