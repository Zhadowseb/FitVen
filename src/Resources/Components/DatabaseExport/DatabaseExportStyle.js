import { StyleSheet } from "react-native";

export default StyleSheet.create({
  card: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 10,
  },
  title: {
    fontSize: 16,
    lineHeight: 21,
    fontWeight: "800",
  },
  body: {
    fontSize: 13,
    lineHeight: 19,
  },
  warning: {
    fontSize: 13,
    lineHeight: 19,
    fontWeight: "700",
  },
  result: {
    gap: 4,
  },

  screen: {
    flex: 1,
  },
  screenContent: {
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 24,
    gap: 16,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
  },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
});
