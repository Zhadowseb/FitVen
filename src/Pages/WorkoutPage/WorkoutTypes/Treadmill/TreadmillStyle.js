import { StyleSheet } from "react-native";

// Layout only; the colours are set where the theme is known.
const TABULAR = { fontVariant: ["tabular-nums"] };

export default StyleSheet.create({
  flex: {
    flex: 1,
  },

  /* ---------------------------------------------------------- header -- */
  header: {
    flexDirection: "row",
    alignItems: "center",
    height: 64,
    paddingHorizontal: 12,
  },
  headerButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitleGroup: {
    flex: 1,
    alignItems: "center",
  },
  headerEyebrow: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: "800",
  },

  /* ------------------------------------------------------------ plan -- */
  // Clear of the bottom bar, which floats over the page.
  planContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 120,
    gap: 12,
  },
  eyebrow: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.4,
    textTransform: "uppercase",
  },
  sectionCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  sectionIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  sectionText: {
    flex: 1,
    minWidth: 0,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: "800",
  },
  intervalsCard: {
    borderRadius: 18,
    borderWidth: 1,
    paddingTop: 14,
    paddingHorizontal: 10,
    paddingBottom: 6,
  },
  intervalsTitle: {
    fontSize: 18,
    fontWeight: "800",
    paddingHorizontal: 4,
    marginBottom: 6,
  },
  tableRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  tableHead: {
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bodyRow: {
    minHeight: 48,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headCell: {
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    textAlign: "center",
  },
  cell: {
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
    ...TABULAR,
  },
  unit: {
    fontSize: 11,
    fontWeight: "700",
  },
  colSet: {
    width: 44,
    alignItems: "center",
  },
  colDistance: {
    flex: 1,
  },
  colSpeed: {
    flex: 1.15,
  },
  colTime: {
    flex: 1.05,
  },
  colDone: {
    width: 30,
    alignItems: "center",
  },
  setBadge: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  setNumber: {
    fontSize: 15,
    fontWeight: "900",
  },
  pauseGlyph: {
    flexDirection: "row",
    gap: 2,
    height: 9,
  },
  pauseBar: {
    width: 3,
    height: 9,
    borderRadius: 1,
  },
  doneRing: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
  },
  empty: {
    fontSize: 13,
    paddingVertical: 14,
    textAlign: "center",
  },
  addInterval: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    width: 48,
    height: 44,
  },
  totalCard: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
  },
  totalEyebrow: {
    textAlign: "center",
  },
  totalRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-around",
    marginVertical: 12,
  },
  totalValue: {
    fontSize: 24,
    fontWeight: "900",
    ...TABULAR,
  },
  totalDivider: {
    width: StyleSheet.hairlineWidth,
    height: 34,
  },
  startButton: {
    height: 52,
    borderRadius: 26,
    alignItems: "center",
    justifyContent: "center",
  },
  startLabel: {
    fontSize: 17,
    fontWeight: "900",
  },

  /* ---------------------------------------------------- edit a segment -- */
  modalFields: {
    flexDirection: "row",
    gap: 12,
  },
  modalField: {
    flex: 1,
    gap: 6,
  },
  modalLabel: {
    fontSize: 12,
    fontWeight: "700",
  },
  modalHint: {
    fontSize: 13,
    marginTop: 10,
  },
  modalActions: {
    flexDirection: "row",
    gap: 12,
    marginTop: 16,
  },
  modalAction: {
    flex: 1,
  },

  /* ------------------------------------------------------------ live -- */
  liveContent: {
    paddingHorizontal: 16,
    paddingBottom: 120,
  },
  liveTopBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    height: 60,
  },
  closeGlyph: {
    width: 16,
    height: 16,
    alignItems: "center",
    justifyContent: "center",
  },
  closeBar: {
    position: "absolute",
    width: 18,
    height: 2,
    borderRadius: 1,
  },
  roundButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
  },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
  },
  pillText: {
    fontSize: 13,
    fontWeight: "900",
  },
  liveTopSpacer: {
    flex: 1,
  },
  // One line across the width; the slots and the font are sized on the
  // screen (Utils/treadmillNumberRow).
  numberRow: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "stretch",
    minHeight: 48,
    marginBottom: 12,
  },
  numberItem: {
    flexDirection: "row",
    alignItems: "center",
  },
  numberSlot: {
    alignItems: "center",
  },
  numberCell: {
    minWidth: 34,
    height: 38,
    borderRadius: 19,
    borderWidth: 2,
    borderColor: "transparent",
    alignItems: "center",
    justifyContent: "center",
  },
  numberText: {
    fontSize: 18,
    fontWeight: "900",
    ...TABULAR,
  },
  restTrack: {
    height: 6,
    borderRadius: 3,
    overflow: "hidden",
  },
  restFill: {
    height: 6,
    borderRadius: 3,
  },
  mainCard: {
    borderRadius: 24,
    borderWidth: 2,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 16,
  },
  mainCardTop: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  phaseLabel: {
    fontSize: 22,
    fontWeight: "900",
    letterSpacing: 3,
    textTransform: "uppercase",
  },
  workoutClock: {
    fontSize: 18,
    fontWeight: "800",
    ...TABULAR,
  },
  bigNumber: {
    fontSize: 104,
    lineHeight: 118,
    fontWeight: "900",
    textAlign: "center",
    marginVertical: 18,
    ...TABULAR,
  },
  mainCardDivider: {
    height: StyleSheet.hairlineWidth,
    marginBottom: 12,
  },
  footerLine: {
    fontSize: 14,
    fontWeight: "800",
    textAlign: "center",
  },
  overLine: {
    marginBottom: 8,
  },
  progressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  progressLabel: {
    fontSize: 13,
    fontWeight: "800",
    ...TABULAR,
  },
  progressTrack: {
    flex: 1,
    height: 8,
    borderRadius: 4,
    overflow: "hidden",
  },
  progressFill: {
    height: 8,
    borderRadius: 4,
  },
  tileRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  tile: {
    flex: 1,
    minHeight: 112,
    borderRadius: 20,
    borderWidth: 1,
    padding: 12,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
  },
  tileValue: {
    fontSize: 30,
    fontWeight: "900",
    ...TABULAR,
  },
  tileValueSmall: {
    fontSize: 24,
    fontWeight: "900",
    ...TABULAR,
  },
  tileUnit: {
    fontSize: 13,
    fontWeight: "800",
  },
  tileSub: {
    fontSize: 13,
    fontWeight: "800",
  },
  tileDivider: {
    alignSelf: "stretch",
    height: StyleSheet.hairlineWidth,
    marginVertical: 4,
  },
  buttonRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  actionButton: {
    flex: 1,
    height: 92,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  outlineButton: {
    borderWidth: 2,
  },
  pauseButton: {
    flex: 0.75,
  },
  doneButton: {
    gap: 2,
  },
  doneLabel: {
    fontSize: 16,
    fontWeight: "900",
  },
  addRestValue: {
    fontSize: 24,
    fontWeight: "900",
  },
  addRestUnit: {
    fontSize: 13,
    fontWeight: "800",
  },
  pauseGlyphLarge: {
    flexDirection: "row",
    gap: 8,
  },
  pauseBarLarge: {
    width: 10,
    height: "100%",
    borderRadius: 2,
  },

  /* ------------------------------------------------------------ done -- */
  doneContent: {
    flex: 1,
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 48,
  },
  doneBadge: {
    width: 84,
    height: 84,
    borderRadius: 42,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
  doneTitle: {
    fontSize: 26,
    fontWeight: "900",
    marginTop: 18,
  },
  doneSummary: {
    fontSize: 15,
    marginTop: 6,
    textAlign: "center",
  },
  doneButtonWide: {
    alignSelf: "stretch",
    marginTop: 28,
  },
  // The button under "Share in the feed".
  doneButtonNext: {
    marginTop: 12,
  },
  postNoteInput: {
    minHeight: 84,
    textAlignVertical: "top",
  },
});
