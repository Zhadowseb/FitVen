import { StyleSheet } from "react-native";

export default StyleSheet.create({
  row: {
    flexDirection: "row",
    flexShrink: 0,
  },
  // 48 x 44 to hit, with the 40 x 30 button in its middle.
  touch: {
    width: 48,
    height: 44,
    paddingVertical: 7,
    paddingHorizontal: 4,
  },
  // 6 between the two buttons: their touch areas share the 2 in the middle.
  nextTouch: {
    marginLeft: -2,
  },
  button: {
    height: 30,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
});
