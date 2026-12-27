import { StyleSheet } from "react-native";

const over = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 };

export default StyleSheet.create({
  // Where it stands is a movement from the corner (useCardPlace).
  holder: { position: "absolute", left: 0, top: 0 },
  card: { flex: 1 },
  pressed: { opacity: 0.88 },
  field: over,
  surface: { ...over, top: -7, bottom: -5, left: -8, right: -8, borderRadius: 20, borderWidth: 1 },
  // The row of faces runs to the edge of the screen; here it ends with the surface.
  inSurface: {
    marginTop: -7,
    marginBottom: -5,
    marginHorizontal: -8,
    paddingTop: 7,
    paddingHorizontal: 8,
    borderRadius: 20,
    overflow: "hidden",
  },
  still: { ...over, top: -1, bottom: -1, left: -1, right: -1, borderRadius: 19 },
  // In place of the rocking, with reduced motion.
  edge: { borderWidth: 2 },
});
