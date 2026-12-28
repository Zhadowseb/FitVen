import { StyleSheet } from "react-native";

// Layout only, for the import page and its components: every colour is set
// inline from the theme (see src/Pages/AGENTS.md). Nothing that is tapped is
// under 44 high, and text sits in boxes that grow with it.
export default StyleSheet.create({
  screen: {
    flex: 1,
  },

  /* header */
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 10,
    paddingTop: 8,
    borderBottomWidth: 1,
  },
  backButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  headerTitle: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  headerTitleText: {
    flexShrink: 1,
    fontSize: 17,
    lineHeight: 22,
    fontWeight: "800",
  },

  /* the body */
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 14,
  },
  intro: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  textArea: {
    minHeight: 180,
    maxHeight: 320,
    borderWidth: 1,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 12,
    fontSize: 15,
    lineHeight: 21,
    textAlignVertical: "top",
  },
  counter: {
    alignSelf: "flex-end",
    marginTop: -8,
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  pickRow: {
    flexDirection: "row",
    gap: 8,
  },
  pickButton: {
    flex: 1,
    minHeight: 56,
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 9,
    justifyContent: "center",
    gap: 2,
  },
  pickTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  pickHint: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "600",
  },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: 52,
    borderRadius: 14,
    borderWidth: 1,
    paddingLeft: 14,
    paddingRight: 4,
  },
  fileName: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 19,
    fontWeight: "700",
  },
  fileRemove: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  quiet: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: "600",
  },
  errorText: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: "700",
  },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    gap: 8,
    borderTopWidth: 1,
  },
  footerRow: {
    flexDirection: "row",
    gap: 8,
  },
  footerButton: {
    flex: 1,
  },

  /* consent */
  consentTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
  },
  consentCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 3,
  },
  consentCardTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
  },
  consentCardBody: {
    fontSize: 14.5,
    lineHeight: 20,
    fontWeight: "600",
  },

  /* reading */
  reading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
    gap: 10,
  },
  readingTitle: {
    fontSize: 18,
    lineHeight: 24,
    fontWeight: "800",
    marginTop: 8,
  },
  readingBody: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },

  /* the preview */
  previewStack: {
    gap: 14,
  },
  titleBlock: {
    gap: 6,
  },
  kindRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  kindPill: {
    minHeight: 24,
    borderRadius: 12,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  kindText: {
    fontSize: 11.5,
    lineHeight: 15,
    fontWeight: "800",
  },
  previewTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: "800",
  },
  summary: {
    fontSize: 14.5,
    lineHeight: 21,
  },
  stats: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  stat: {
    minHeight: 30,
    borderRadius: 10,
    paddingHorizontal: 10,
    justifyContent: "center",
  },
  statText: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  warnings: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 6,
  },
  warningsTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
  },
  warningLine: {
    fontSize: 13.5,
    lineHeight: 19,
  },
  where: {
    fontSize: 13.5,
    lineHeight: 19,
    fontWeight: "600",
  },
  sectionLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "800",
    marginTop: 4,
  },
  workoutCard: {
    borderRadius: 14,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  workoutHead: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 8,
  },
  workoutLabel: {
    flex: 1,
    minWidth: 0,
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: "800",
  },
  workoutWhen: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: "700",
  },
  exerciseRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  exerciseName: {
    flex: 1,
    minWidth: 0,
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "700",
  },
  exerciseSets: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
    textAlign: "right",
    maxWidth: "48%",
  },
  newBadge: {
    minHeight: 18,
    borderRadius: 9,
    paddingHorizontal: 7,
    justifyContent: "center",
  },
  newBadgeText: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "800",
  },
  more: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: "700",
  },
});
