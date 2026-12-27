import { StyleSheet } from "react-native";

import { HISTORY_CELL_GAP } from "@utils/exerciseHistoryTable";

// The sheet's own side padding (ThemedBottomSheet), which the gold row runs
// out over so it reaches both edges.
export const SHEET_PADDING = 16;

export default StyleSheet.create({
  overline: {
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  title: {
    marginTop: 2,
    marginBottom: 14,
    fontSize: 20,
    fontWeight: "700",
  },

  best: {
    minHeight: 54,
    marginHorizontal: -SHEET_PADDING,
    paddingHorizontal: SHEET_PADDING,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  bestLift: {
    flex: 1,
    minWidth: 0,
  },
  bestDate: {
    fontSize: 11.5,
    fontWeight: "700",
  },
  bestValue: {
    fontSize: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  // Gives way to a long lift by taking a second line, never the whole row.
  bestLink: {
    maxWidth: "48%",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  bestLinkText: {
    flexShrink: 1,
    fontSize: 12.5,
    fontWeight: "700",
    textAlign: "right",
  },

  list: {
    flex: 1,
  },
  listContent: {
    paddingTop: 8,
    paddingBottom: 16,
  },
  session: {
    paddingVertical: 8,
    flexDirection: "row",
    alignItems: "flex-start",
    gap: HISTORY_CELL_GAP,
  },
  sessionStacked: {
    flexDirection: "column",
    alignItems: "stretch",
  },
  sessionDivider: {
    borderTopWidth: 1,
  },
  date: {
    paddingTop: 2,
  },
  dateLabel: {
    fontSize: 12.5,
    fontWeight: "700",
  },
  dateDetail: {
    fontSize: 11,
    fontWeight: "700",
  },
  sets: {
    flex: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: HISTORY_CELL_GAP,
  },
  setsStacked: {
    flex: 0,
  },
  cell: {
    minHeight: 32,
    paddingHorizontal: 3,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  cellWeight: {
    fontSize: 14,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  cellReps: {
    fontSize: 11,
    fontWeight: "700",
  },

  // Always as tall while there are older sessions, so reading them moves
  // nothing.
  footer: {
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },

  message: {
    paddingTop: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  messageTall: {
    paddingTop: 20,
  },
  messageIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  messageText: {
    flex: 1,
    minWidth: 0,
  },
  messageTitle: {
    fontSize: 15.5,
    fontWeight: "700",
  },
  messageDetail: {
    marginTop: 3,
    fontSize: 13,
    lineHeight: 18,
  },
  retry: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: "700",
  },
});
