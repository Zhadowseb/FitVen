import { StyleSheet } from "react-native";

// Layout only; colours come from `theme` in the components.
export const PAGE_SIDE = 16;
export const CARD_GAP = 10;
// Below this the page is packed tighter, so all of it fits on a small phone.
export const SHORT_PAGE = 740;

export default StyleSheet.create({
  page: {
    flex: 1,
  },
  fill: {
    flex: 1,
  },
  wait: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },

  progress: {
    height: 2,
  },
  header: {
    height: 48,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: PAGE_SIDE,
  },
  headerSide: {
    flex: 1,
    alignItems: "flex-start",
  },
  headerEnd: {
    alignItems: "flex-end",
  },
  back: {
    width: 44,
    height: 44,
    marginLeft: -10,
    alignItems: "center",
    justifyContent: "center",
  },
  count: {
    fontSize: 14,
    fontWeight: "500",
    marginHorizontal: 8,
  },
  skip: {
    height: 44,
    justifyContent: "center",
  },
  skipText: {
    fontSize: 14,
    fontWeight: "600",
  },

  note: {
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: PAGE_SIDE,
    paddingBottom: 8,
  },

  content: {
    paddingHorizontal: PAGE_SIDE,
    paddingBottom: 12,
  },
  title: {
    padding: 0,
    fontSize: 26,
    lineHeight: 32,
    fontWeight: "700",
    letterSpacing: -0.4,
  },
  label: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "500",
    marginBottom: 12,
  },
  labelTall: {
    marginTop: 48,
  },
  labelShort: {
    marginTop: 24,
  },
  pictures: {
    flexDirection: "row",
    gap: CARD_GAP,
  },
  picture: {
    borderRadius: 14,
    borderWidth: 1,
    overflow: "hidden",
  },
  // Around the picture, so it covers none of it. The picture is 88 and its edge 2.
  pictureRing: {
    position: "absolute",
    top: -4,
    left: -4,
    right: -4,
    height: 98,
    borderRadius: 18,
    borderWidth: 2,
  },
  pictureName: {
    marginTop: 8,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "500",
    textAlign: "center",
  },
  chosenName: {
    fontWeight: "700",
  },
  colours: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "space-between",
    rowGap: CARD_GAP,
  },
  colour: {
    width: "48.5%",
    height: 54,
    borderRadius: 15,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingLeft: 14,
    paddingRight: 5,
  },
  // One less at the side for the thicker edge, or the text would move.
  colourChosen: {
    borderWidth: 2,
    paddingLeft: 13,
    paddingRight: 4,
  },
  swatch: {
    width: 33,
    height: 33,
  },
  swatchFirst: {
    width: 22,
    height: 22,
    borderRadius: 11,
  },
  swatchSecond: {
    position: "absolute",
    right: 0,
    bottom: 0,
    width: 21,
    height: 21,
    borderRadius: 11,
    borderWidth: 2,
  },
  colourName: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
  },
  footer: {
    paddingHorizontal: PAGE_SIDE,
    paddingTop: 10,
    paddingBottom: 16,
  },

  top: {
    paddingHorizontal: PAGE_SIDE,
    paddingBottom: 4,
  },
  sub: {
    marginTop: 5,
    fontSize: 14,
    lineHeight: 19,
  },
  search: {
    marginTop: 12,
    height: 48,
    borderRadius: 14,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 15,
  },
  searchInput: {
    flex: 1,
    height: "100%",
    fontSize: 15,
    paddingVertical: 0,
  },
  error: {
    marginTop: 8,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "600",
  },
  rows: {
    paddingHorizontal: PAGE_SIDE,
    paddingBottom: 16,
  },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  rowLast: {
    borderBottomWidth: 0,
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "700",
  },
  rowMeta: {
    fontSize: 13.5,
    lineHeight: 18,
  },
});
