import { StyleSheet } from "react-native";

// The rail snaps to this plus the gap, so it lives here with the card.
export const CARD_WIDTH = 200;
// Every card on the rail is this tall - the cards, your centre and the
// placeholders - so the rail is one even row (design: the "M" Explore card).
export const CARD_HEIGHT = 96;
// Inside Home's cards the text follows the phone up to a limit, and this with it.
export const cardHeightFor = (textScale) => CARD_HEIGHT + Math.round(60 * (textScale - 1));

// Layout only. Colours are read from `theme` in the component body:
// applyAccentTheme() mutates Colors at runtime, and StyleSheet.create runs once.
export default StyleSheet.create({
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 16,
    borderWidth: 1,
    overflow: "hidden",
    flexDirection: "row",
  },
  media: { width: 62, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  fill: { ...StyleSheet.absoluteFillObject },
  body: { flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 11, gap: 2 },
  kicker: {
    fontSize: 9,
    fontWeight: "800",
    letterSpacing: 0.7,
    lineHeight: 12,
    textTransform: "uppercase",
  },
  // Two lines' room whatever the title, so the line under it sits in the
  // same place on every card.
  title: { fontSize: 14, fontWeight: "800", lineHeight: 18, minHeight: 36 },
  meta: { fontSize: 11, fontWeight: "700", lineHeight: 14 },

  // The placeholder: the same boxes, with a bar in each line.
  line: { justifyContent: "center" },
  kickerLine: { height: 12 },
  titleLine: { height: 18 },
  metaLine: { height: 14 },
  bar: { borderRadius: 4 },
  kickerBar: { width: 64, height: 7 },
  titleBar: { width: "84%", height: 11 },
  titleBarShort: { width: "56%", height: 11 },
  metaBar: { width: "50%", height: 8 },
});
