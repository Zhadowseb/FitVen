import { StyleSheet } from "react-native";

export default StyleSheet.create({
  exerciseCardFrame: {
    marginBottom: 8,
    marginHorizontal: 6,
    overflow: "visible",
    position: "relative",
  },

  exerciseCard: {
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 12,
    overflow: "hidden",
    position: "relative",
  },

  exerciseCardExpanded: {
    overflow: "visible",
  },

  // From the top: a name on more lines grows down, and the dots and the arrow
  // stay beside its first.
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    // Over the card's own padding, so what is tapped above the name is inside.
    marginTop: -12,
    paddingTop: 12,
  },

  headerRowExpanded: {
    position: "relative",
    zIndex: 2,
  },

  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
  },

  collapsedExpandButton: {
    width: 24,
    height: 32,
    marginLeft: 8,
    alignItems: "center",
    justifyContent: "center",
  },

  // As tall as the row, so a folded card with a note is no taller than one
  // without, and nothing moves when it opens. Its hitSlop makes up the rest.
  actionButton: {
    width: 40,
    height: 32,
    justifyContent: "center",
    alignItems: "center",
    marginLeft: 4,
  },

  summaryCollapsedRow: {
    marginTop: 4,
    marginBottom: -4,
    flexDirection: "row",
    alignItems: "center",
    width: "100%",
  },

  summaryRow: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 0,
    paddingVertical: 2,
    flexDirection: "row",
    alignItems: "center",
  },

  firstSetActionSlot: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
    justifyContent: "center",
    paddingLeft: 26,
  },

  firstSetButton: {
    minHeight: 30,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 10,
  },

  firstSetButtonDisabled: {
    opacity: 0.6,
  },

  firstSetButtonText: {
    fontWeight: "800",
  },

  summaryTextBlock: {
    flex: 1,
    minWidth: 0,
    paddingRight: 2,
    justifyContent: "center",
  },

  summaryChipRow: {
    width: "100%",
    minWidth: 0,
    flexShrink: 1,
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    rowGap: 8,
  },

  summarySetItem: {
    flexDirection: "row",
    alignItems: "center",
  },

  summaryChip: {
    minHeight: 0,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 4,
    paddingVertical: 3,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },

  summarySetConnector: {
    width: 14,
    height: 1,
    position: "relative",
  },


  summaryChipText: {
    fontWeight: "700",
  },

  summaryWeightText: {
    fontWeight: "800",
  },

  summaryUnitText: {
    marginLeft: 3,
    fontWeight: "600",
  },

  summaryExpandButton: {
    width: 24,
    height: 28,
    flexShrink: 0,
    marginLeft: 2,
    justifyContent: "center",
    alignItems: "center",
  },

  // The clipping lives here so the animated height can trim the content
  // vertically. The negative horizontal margins sit on this layer too, so the
  // bleed past the card edge is outside the clip.
  expandedAnimator: {
    marginHorizontal: -12,
    marginBottom: -12,
    overflow: "hidden",
  },

  // Back inside the card's padding, so the note starts where the name does. Its
  // heading has room of its own above it, and its text below.
  notePanel: {
    marginTop: -4,
    marginHorizontal: 12,
  },

  expandedSection: {
    overflow: "visible",
    position: "relative",
    zIndex: 1,
  },
});
