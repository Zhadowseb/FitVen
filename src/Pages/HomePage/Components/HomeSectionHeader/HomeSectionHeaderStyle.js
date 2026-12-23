import { StyleSheet } from "react-native";

export default StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    marginHorizontal: 20,
    marginTop: 16,
    marginBottom: 9,
  },
  title: {
    flexShrink: 1,
    fontSize: 20,
    lineHeight: 25,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  action: {
    fontSize: 14,
    fontWeight: "700",
  },
});
