import { StyleSheet } from "react-native";

export default StyleSheet.create({
  postNoteInput: {
    minHeight: 84,
    textAlignVertical: "top",
  },


























  topArea: {
    width: "100%",
    overflow: "hidden",
    position: "relative",
  },

  // The light from the top right corner: its centre sits 5 above the screen
  // and 35 in from the right edge (Resistance.js, TOP_GLOW_WIDTH/HEIGHT).
  topGlow: {
    position: "absolute",
    top: -215,
    right: -225,
  },

  // The status bar's own height is the space above the buttons; the row adds
  // only a little, now that the top area runs up under the status bar.
  navRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 4,
  },

  // The buttons never shrink: a title too long for the row gives way
  // instead, so the options button cannot be pushed off it again.
  navButton: {
    flexShrink: 0,
    width: 40,
    height: 40,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },

  // The type above the title, in one column: two lines fit in the
  // buttons' 40, so the row does not grow.
  navTitleGroup: {
    flex: 1,
    minWidth: 0,
    justifyContent: "center",
  },

  navTypeTag: {
    fontSize: 10,
    lineHeight: 14,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },

  navTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: "800",
  },

  timerRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 12,
    paddingHorizontal: 16,
    marginTop: 16,
  },

  timerValue: {
    // fontSize is set on the element, stepped down for the hour formats.
    // Shrinking rather than pushing: the buttons beside it are the way to
    // pause and to finish, and neither may leave the screen.
    flexShrink: 1,
    minWidth: 0,
    lineHeight: 56,
    letterSpacing: -1,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },

  timerMeta: {
    gap: 4,
    paddingBottom: 6,
    flexShrink: 1,
    minWidth: 0,
  },

  timerMetaRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
  },

  timerMetaLabel: {
    minWidth: 32,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },

  timerMetaValue: {
    fontSize: 13,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },

  timerMetaTotal: {
    fontSize: 12,
    fontWeight: "700",
  },

  timerSpacer: {
    flex: 1,
  },

  timerActions: {
    flexDirection: "row",
    gap: 8,
    paddingBottom: 3,
    // Never squeezed, never pushed: whatever the clock reads, these stay.
    flexShrink: 0,
  },

  timerActionButton: {
    width: 44,
    height: 44,
    flexShrink: 0,
    borderRadius: 14,
    alignItems: "center",
    justifyContent: "center",
  },

  timerPauseIcon: {
    flexDirection: "row",
    gap: 4,
  },

  timerPauseBar: {
    width: 3,
    height: 14,
    borderRadius: 1,
  },

  timerPlayIcon: {
    width: 0,
    height: 0,
    borderTopWidth: 8,
    borderBottomWidth: 8,
    borderLeftWidth: 13,
    borderTopColor: "transparent",
    borderBottomColor: "transparent",
    marginLeft: 3,
  },

  topAreaSpacer: {
    height: 20,
  },

  progressTrack: {
    width: "100%",
    height: 4,
  },

  progressFill: {
    height: 4,
  },

  toolbar: {
    width: "100%",
    paddingHorizontal: 16,
    marginTop: 14,
    marginBottom: 6,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },

  toolbarLabel: {
    flexDirection: "row",
    alignItems: "center",
    minWidth: 0,
    paddingLeft: 2,
  },

  toolbarLabelText: {
    fontSize: 12,
    fontWeight: "900",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },

  toolbarLabelNumber: {
    fontSize: 12,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },

  toolbarActions: {
    flexDirection: "row",
    alignItems: "center",
  },

  toolbarButton: {
    width: 44,
    height: 44,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 8,
  },

  workingSets: {
    width: "100%",
    // The cards carry marginHorizontal: 6, so 10 here lines them up with the
    // 16dp inset used by the header and the toolbar.
    paddingHorizontal: 10,
    paddingBottom: 24,
  },
});
