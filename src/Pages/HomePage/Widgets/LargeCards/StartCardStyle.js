import { StyleSheet } from "react-native";

export default StyleSheet.create({
  box: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    borderRadius: 18,
    // Said, and not left out: the edge a workout in progress has goes away while the card
    // stands there, and Android hides all that is on it if the width is gone and not 0.
    borderWidth: 0,
    overflow: "hidden",
  },
  copy: { flex: 1, minWidth: 0 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 9 },
  title: { flexShrink: 1, fontSize: 20, lineHeight: 25, fontWeight: "800", letterSpacing: -0.2 },
  sub: { fontSize: 14, lineHeight: 19, fontWeight: "500" },
  quietSub: { fontWeight: "400" },
  dot: { width: 10, height: 10, borderRadius: 5 },
  paused: { flexDirection: "row", gap: 4 },
  pausedBar: { width: 3.5, height: 12 },
  circle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    borderWidth: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  small: { alignItems: "flex-end", paddingHorizontal: 14, paddingBottom: 12 },
  smallCopy: { flex: 1, minWidth: 0 },
  smallTitle: { fontSize: 17, lineHeight: 20 },
  smallSub: { fontSize: 12.5, lineHeight: 16 },
  smallCircle: {
    position: "absolute",
    top: 12,
    right: 12,
    width: 36,
    height: 36,
    borderRadius: 18,
  },
});
