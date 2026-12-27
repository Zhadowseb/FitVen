import { StyleSheet } from "react-native";

import { NAME_GAP, NAME_LINE_HEIGHT } from "./exerciseNameRule";

export default StyleSheet.create({
  touch: {
    flex: 1,
    minWidth: 0,
    paddingRight: NAME_GAP,
  },
  name: {
    fontSize: 19,
    fontWeight: "600",
    lineHeight: NAME_LINE_HEIGHT,
    marginBottom: 0,
  },
  // As wide as the name is, on top of it, taking no room and never seen.
  measure: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    opacity: 0,
  },
  letters: {
    position: "absolute",
    top: 0,
    left: 0,
  },
  // Over the "…", from the card's edge down to the buttons under the name.
  cutTouch: {
    position: "absolute",
    top: 0,
  },
});
