import { StyleSheet } from "react-native";

export default StyleSheet.create({
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 9.5,
  },
  heading: {
    justifyContent: "flex-end",
    paddingHorizontal: 6.5,
  },
  headingText: {
    fontSize: 18,
    lineHeight: 22,
    fontWeight: "800",
    letterSpacing: -0.3,
  },
  week: {
    flexDirection: "row",
  },
  // The gap between two days is inside the slot, so the whole slot takes the
  // touch: 48 x 64 on a 360 px wide phone.
  daySlot: {
    flex: 1,
    paddingHorizontal: 2.5,
    paddingVertical: 3,
  },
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
