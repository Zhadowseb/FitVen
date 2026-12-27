import { StyleSheet } from "react-native";

export default StyleSheet.create({
  day: {
    borderWidth: 1.5,
    borderRadius: 13,
    alignItems: "center",
    paddingTop: 5,
  },
  date: {
    fontSize: 13,
    lineHeight: 15,
    fontWeight: "800",
  },
  marks: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
  },
  count: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: "800",
  },
  initials: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "800",
  },
});
