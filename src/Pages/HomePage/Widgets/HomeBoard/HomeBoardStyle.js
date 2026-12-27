import { StyleSheet } from "react-native";

export default StyleSheet.create({
  page: { width: "100%" },
  // In the middle of what the top has left, when the page is as high as the screen.
  empty: { flexGrow: 1, justifyContent: "center", paddingVertical: 24 },
  emptyBox: { paddingTop: 30, paddingBottom: 26 },
  restBox: { marginTop: 16 },
});
