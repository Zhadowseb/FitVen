import { StyleSheet } from "react-native";

export const PICTURE_HEIGHT = 88;

export default StyleSheet.create({
  page: {
    height: PICTURE_HEIGHT,
    paddingHorizontal: 11,
    paddingTop: 12,
  },
  half: {
    position: "absolute",
    top: 0,
    right: 0,
    height: PICTURE_HEIGHT,
    overflow: "hidden",
  },
  heading: {
    width: "60%",
    height: 6,
    borderRadius: 3,
    marginBottom: 6,
  },
  row: {
    height: 18,
    borderRadius: 5,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 5,
    marginBottom: 6,
  },
  line: {
    width: "70%",
    height: 4,
    borderRadius: 2,
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    borderWidth: 1.5,
  },
  button: {
    height: 14,
    borderRadius: 4,
  },
});
