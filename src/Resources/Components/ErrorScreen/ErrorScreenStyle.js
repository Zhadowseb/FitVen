import { StyleSheet } from "react-native";

// Layout only; the colours are set inline in ErrorScreen.js, from the theme.
export default StyleSheet.create({
  root: { flex: 1, justifyContent: "center", paddingHorizontal: 28 },
  title: { fontSize: 24, lineHeight: 30, fontWeight: "800" },
  body: { marginTop: 10, marginBottom: 24, fontSize: 16, lineHeight: 23 },
});
