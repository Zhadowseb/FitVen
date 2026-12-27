import { StyleSheet } from "react-native";

export default StyleSheet.create({
  card: {
    marginTop: 12,
    marginHorizontal: 20,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  copy: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  title: {
    fontSize: 16,
    lineHeight: 20,
    fontWeight: "800",
  },
  action: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "700",
  },
  line: {
    width: 150,
    height: 12,
    borderRadius: 6,
  },
});
