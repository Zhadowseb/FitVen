import { StyleSheet } from "react-native";

export default StyleSheet.create({
  // 12 of yellow in a ring of 2, on the button's corner. Over it and not beside
  // it, so nothing moves; 4 out, short of the next button.
  badge: {
    position: "absolute",
    top: -4,
    right: -4,
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
    gap: 1,
  },
  stem: {
    width: 2,
    height: 5,
    borderRadius: 1,
  },
  dot: {
    width: 2,
    height: 2,
    borderRadius: 1,
  },
});
