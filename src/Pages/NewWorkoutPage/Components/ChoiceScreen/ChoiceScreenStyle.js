import { StyleSheet } from "react-native";

export default StyleSheet.create({
  content: {
    paddingHorizontal: 16,
    // Clear of the bottom bar, which floats over the page.
    paddingBottom: 120,
  },
  back: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "flex-start",
    gap: 6,
    height: 48,
    marginLeft: -4,
  },
  backLabel: {
    fontSize: 17,
    fontWeight: "800",
  },
  title: {
    fontSize: 24,
    fontWeight: "800",
    letterSpacing: -0.3,
    marginTop: 6,
  },
  intro: {
    fontSize: 13.5,
    lineHeight: 19,
    marginTop: 4,
  },
  choices: {
    gap: 10,
    marginTop: 16,
  },
});
