import { StyleSheet } from "react-native";

import { CARD_HEIGHT, CARD_WIDTH } from "../ExploreCarousel/ExploreCarouselCardStyle";

export default StyleSheet.create({
  card: {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    borderRadius: 16,
    borderWidth: 1,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  kicker: {
    fontSize: 12,
    lineHeight: 15,
    fontWeight: "600",
  },
  name: {
    fontSize: 17,
    lineHeight: 21,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  stats: {
    flexDirection: "row",
    gap: 14,
    marginTop: "auto",
  },
  stat: {
    flexShrink: 1,
    minWidth: 0,
  },
  value: {
    fontSize: 17,
    lineHeight: 20,
    fontWeight: "800",
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
  },
});
