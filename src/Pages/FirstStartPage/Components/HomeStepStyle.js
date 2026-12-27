import { StyleSheet } from "react-native";

export const FRAME_EDGE = 5;

export default StyleSheet.create({
  choices: {
    marginTop: 12,
    flexDirection: "row",
    gap: 4,
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
  },
  choice: {
    flex: 1,
    minHeight: 40,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  choiceText: {
    fontSize: 15,
    lineHeight: 19,
    fontWeight: "600",
    textAlign: "center",
  },
  chosenText: {
    fontWeight: "700",
  },
  line: {
    marginTop: 7,
    fontSize: 14,
    lineHeight: 19,
  },
  frame: {
    flex: 1,
    marginTop: 10,
    marginHorizontal: 16,
    borderRadius: 27,
    borderWidth: FRAME_EDGE,
    overflow: "hidden",
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 8,
  },
  later: {
    marginTop: 4,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
});
