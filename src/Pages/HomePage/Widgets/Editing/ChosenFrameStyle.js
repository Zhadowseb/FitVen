import { StyleSheet } from "react-native";

export default StyleSheet.create({
  frame: { position: "absolute" },
  size: { position: "absolute", left: 4, bottom: -17, paddingHorizontal: 6 },
  sizeText: { fontSize: 12, lineHeight: 14, fontWeight: "700" },
  // 44 high around the grip, which lies on the lower line.
  handle: {
    position: "absolute",
    bottom: -32,
    left: "50%",
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  handleWide: { width: 88, marginLeft: -44 },
  // Narrower, so it does not reach the gear on a small phone.
  handleHalf: { width: 64, marginLeft: -32 },
  grip: { width: 44, height: 7, borderRadius: 4 },
});
