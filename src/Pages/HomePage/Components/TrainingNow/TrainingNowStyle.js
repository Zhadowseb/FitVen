import { StyleSheet } from "react-native";

export default StyleSheet.create({
  row: {
    flexDirection: "row",
    gap: 10,
    marginHorizontal: 20,
  },
  rail: {
    gap: 10,
    paddingHorizontal: 20,
  },
  card: {
    flex: 1,
    minWidth: 0,
    borderRadius: 18,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  cardPair: {
    flexBasis: 0,
  },
  cardRail: {
    flex: 0,
    width: 160,
  },
  top: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  who: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "800",
  },
  liveLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 1,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  detail: {
    flexShrink: 1,
    fontSize: 13,
    lineHeight: 17,
    fontWeight: "600",
  },
  placeRow: {
    minHeight: 18,
    marginTop: 8,
  },
  placeLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  place: {
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 16,
  },
  cheer: {
    marginTop: 9,
    minHeight: 36,
    borderRadius: 11,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  cheerWide: {
    marginTop: 0,
    flexShrink: 0,
    paddingHorizontal: 14,
  },
  cheerText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
});
