import { StyleSheet } from "react-native";

export const CARD_WIDTH = 172;
export const CARD_HEIGHT = 188;
// How far apart the cards sit on the fan, and how far a drag turns it by one.
export const CARD_STEP = 108;

export default StyleSheet.create({
  fan: {
    height: CARD_HEIGHT + 52,
    marginTop: 6,
    overflow: "hidden",
  },
  card: {
    position: "absolute",
    top: 8,
    left: "50%",
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    marginLeft: -CARD_WIDTH / 2,
    borderRadius: 22,
    borderWidth: 1.5,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 11,
    overflow: "hidden",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.35,
    shadowRadius: 14,
  },
  figure: {
    width: 52,
    alignItems: "center",
  },
  body: {
    width: 52,
    maxWidth: 52,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    height: CARD_HEIGHT - 32,
  },
  kicker: {
    fontSize: 8.5,
    lineHeight: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 3,
  },
  hidden: {
    opacity: 0,
  },
  title: {
    fontSize: 20,
    lineHeight: 23,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  subtitle: {
    fontSize: 13.5,
    lineHeight: 17,
    fontWeight: "700",
  },
  muscles: {
    marginTop: 9,
    gap: 2,
  },
  muscleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  dot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
  },
  muscle: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "600",
  },
  meta: {
    marginTop: "auto",
    fontSize: 11,
    lineHeight: 14,
    fontWeight: "700",
  },
  shade: {
    ...StyleSheet.absoluteFillObject,
  },
});
