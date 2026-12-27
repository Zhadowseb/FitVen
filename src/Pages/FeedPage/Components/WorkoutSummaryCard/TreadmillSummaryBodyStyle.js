import { StyleSheet } from "react-native";

// Layout only; the colours are applied inline (src/Pages/AGENTS.md). The hero
// and the small row are the walk post's (WalkSummaryBody), so the two read as
// one family in the feed.
export default StyleSheet.create({
  hero: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 14,
  },
  heroColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingHorizontal: 4,
  },
  heroDivider: {
    width: StyleSheet.hairlineWidth,
    alignSelf: "stretch",
    marginHorizontal: 12,
  },
  heroLabel: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase",
  },
  heroValueRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 4,
  },
  heroValue: {
    flexShrink: 1,
    fontSize: 34,
    lineHeight: 40,
    fontWeight: "800",
    letterSpacing: -1,
    fontVariant: ["tabular-nums"],
  },
  heroUnit: {
    fontSize: 14,
    fontWeight: "800",
  },
  // The run step by step: as wide as each step took, as tall as its speed.
  profile: {
    height: 44,
    flexDirection: "row",
    alignItems: "flex-end",
    marginHorizontal: 16,
    marginBottom: 14,
  },
  profileSlot: {
    minWidth: 2,
    height: "100%",
    justifyContent: "flex-end",
    paddingHorizontal: 1,
  },
  profileBar: {
    borderTopLeftRadius: 3,
    borderTopRightRadius: 3,
  },
  smallRow: {
    flexDirection: "row",
    marginHorizontal: 16,
    marginBottom: 14,
    paddingVertical: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  smallColumn: {
    flex: 1,
    alignItems: "center",
    gap: 1,
  },
  smallColumnDivider: {
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  smallValue: {
    fontSize: 16,
    fontWeight: "800",
    fontVariant: ["tabular-nums"],
  },
  smallLabel: {
    fontSize: 10.5,
    fontWeight: "700",
    textAlign: "center",
  },
});
