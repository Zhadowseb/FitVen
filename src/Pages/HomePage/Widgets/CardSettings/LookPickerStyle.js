import { StyleSheet } from "react-native";

// Three across on a phone 360 wide; the tiles take what other phones have.
export const TILE_WIDTH = 98;
export const TILE_GAP = 17;

export default StyleSheet.create({
  looks: {
    flexDirection: "row",
    flexWrap: "wrap",
    columnGap: TILE_GAP,
    rowGap: 18,
  },
  // Three of ring with three of air inside it.
  ring: {
    position: "absolute",
    left: -6,
    right: -6,
    top: -6,
    bottom: -6,
    borderWidth: 3,
    borderRadius: 17,
  },
  edge: {
    position: "absolute",
    left: -1,
    right: -1,
    top: -1,
    bottom: -1,
    borderWidth: 1,
    borderRadius: 12,
  },
  check: {
    position: "absolute",
    right: -16,
    top: -16,
    width: 31,
    height: 31,
    borderRadius: 16,
    borderWidth: 3,
    alignItems: "center",
    justifyContent: "center",
  },
});
