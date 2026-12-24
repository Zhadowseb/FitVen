import { StyleSheet } from "react-native";

export default StyleSheet.create({
  // In the expanded section, which bleeds 12 past the card's padding on each
  // side; 4 less, for the touch area around the first button.
  row: {
    flexDirection: "row",
    marginLeft: 8,
    marginBottom: -2,
    zIndex: 1,
  },
  // 48 x 44 to hit, with the 40 x 30 button in it: 4 to the name above, 8 to
  // what is below (the last 2 lie over it), 8 between the two. Padding and not
  // hitSlop, which would end at the edge of the section that clips the card's
  // animation.
  touch: {
    width: 48,
    height: 44,
    paddingTop: 4,
    paddingHorizontal: 4,
  },
  button: {
    height: 30,
    borderWidth: 1,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
});
