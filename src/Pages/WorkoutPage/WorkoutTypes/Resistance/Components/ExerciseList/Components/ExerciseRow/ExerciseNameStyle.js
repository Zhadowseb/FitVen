import { StyleSheet } from "react-native";

import { NAME_GAP, NAME_LINE_HEIGHT, OPEN_NAME_LINE_HEIGHT } from "./exerciseNameRule";

export default StyleSheet.create({
  touch: {
    flex: 1,
    minWidth: 0,
    paddingRight: NAME_GAP,
  },
  // The whole height of the header, with the name in its middle.
  touchOpen: {
    justifyContent: "center",
  },
  name: {
    fontSize: 19,
    fontWeight: "600",
    lineHeight: NAME_LINE_HEIGHT,
    marginBottom: 0,
  },
  nameOpen: {
    lineHeight: OPEN_NAME_LINE_HEIGHT,
  },
});
