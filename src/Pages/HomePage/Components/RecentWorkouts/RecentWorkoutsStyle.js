import { StyleSheet } from "react-native";

export default StyleSheet.create({
  // The button goes under the title when the two do not fit side by side: a
  // small phone, large text, a long language.
  headerRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "flex-end",
    paddingHorizontal: 20,
  },
  header: {
    flexGrow: 1,
    flexShrink: 1,
    marginLeft: 0,
    marginRight: 10,
  },
  list: {
    gap: 9,
    marginHorizontal: 20,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingVertical: 11,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  copy: {
    flex: 1,
    minWidth: 0,
  },
  name: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "800",
  },
  meta: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 17,
  },
  repeat: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
  },
  repeatText: {
    fontSize: 13,
    fontWeight: "800",
  },
  freeOutline: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 32,
    marginBottom: 10,
    paddingLeft: 9,
    paddingRight: 12,
    borderRadius: 16,
    borderWidth: 1.5,
  },
  freeFilled: {
    flexShrink: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    minHeight: 36,
    paddingLeft: 10,
    paddingRight: 13,
    borderRadius: 18,
  },
  freeText: {
    fontSize: 13,
    fontWeight: "800",
  },
  firstCard: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    paddingVertical: 28,
    paddingHorizontal: 14,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
});
