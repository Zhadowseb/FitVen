import { StyleSheet } from "react-native";

// The outer measures are the post card's (WorkoutSummaryCardStyle.js), so the
// real posts land where the placeholders were.
export default StyleSheet.create({
  cardWrapper: {
    marginHorizontal: 14,
    marginTop: 14,
  },
  card: {
    borderWidth: 1,
    borderRadius: 18,
    overflow: "hidden",
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 16,
    gap: 16,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 11,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  headerCopy: {
    flex: 1,
    gap: 7,
  },
  name: {
    width: "46%",
    height: 13,
    borderRadius: 6,
  },
  meta: {
    width: "30%",
    height: 10,
    borderRadius: 5,
  },
  title: {
    width: "62%",
    height: 18,
    borderRadius: 6,
  },
  lines: {
    gap: 10,
  },
  line: {
    width: "88%",
    height: 11,
    borderRadius: 5,
  },
  lineShort: {
    width: "72%",
  },
  lineShorter: {
    width: "54%",
  },
  statsRow: {
    flexDirection: "row",
    gap: 10,
  },
  stat: {
    flex: 1,
    height: 40,
    borderRadius: 10,
  },
});
