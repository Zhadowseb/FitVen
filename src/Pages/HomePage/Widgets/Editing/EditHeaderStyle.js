import { StyleSheet } from "react-native";

import { HEADER_HEIGHT } from "@utils/homeEditing";

export default StyleSheet.create({
  // As high as the row it covers (GreetingHeader).
  header: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    minHeight: HEADER_HEIGHT,
    paddingTop: 6,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  words: { flexShrink: 1 },
  hint: { fontSize: 12.5, lineHeight: 16 },
  title: { fontSize: 20, lineHeight: 26, fontWeight: "700", letterSpacing: -0.3 },
  done: { minHeight: 36, justifyContent: "center", paddingHorizontal: 16, borderRadius: 18 },
  doneText: { fontSize: 14, lineHeight: 18, fontWeight: "700" },
});
