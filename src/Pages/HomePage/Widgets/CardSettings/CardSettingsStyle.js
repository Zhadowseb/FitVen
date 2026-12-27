import { StyleSheet } from "react-native";

export default StyleSheet.create({
  title: {
    fontSize: 20,
    lineHeight: 25,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: 2,
    fontSize: 13,
    lineHeight: 18,
  },
  exercise: {
    minHeight: 56,
    marginTop: 14,
    paddingLeft: 16,
    paddingRight: 14,
    borderRadius: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  exerciseLabel: {
    fontSize: 15,
  },
  exerciseName: {
    flex: 1,
    fontSize: 15,
    fontWeight: "700",
    textAlign: "right",
  },
  pressed: {
    opacity: 0.7,
  },
  heading: {
    marginTop: 18,
    marginBottom: 13,
    fontSize: 15,
    fontWeight: "700",
  },
});
