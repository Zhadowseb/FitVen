import { StyleSheet } from "react-native";

export default StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
  },
  // Each face gets a quarter of the row, whatever the screen's width.
  friend: {
    flex: 1,
    minWidth: 0,
    alignItems: "center",
  },
  // Four or more friends scroll sideways. A fixed width, so four fit on a
  // narrow phone and the fifth peeks in at the edge to show there is more.
  rail: {
    gap: 12,
    paddingHorizontal: 20,
  },
  railFriend: {
    width: 70,
    alignItems: "center",
  },
  name: {
    marginTop: 6,
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "700",
  },
  when: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  // The same height as a face with its ring, so the "+" lines up with them.
  plusSlot: {
    padding: 5,
  },
  plusCircle: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    alignItems: "center",
    justifyContent: "center",
  },
  plus: {
    fontWeight: "800",
  },
  more: {
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    height: 66,
    paddingHorizontal: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  moreTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: "800",
  },
  moreSub: {
    fontSize: 12.5,
    lineHeight: 16,
  },
  invite: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginHorizontal: 20,
    minHeight: 92,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 16,
    borderWidth: 1.5,
    borderStyle: "dashed",
  },
  inviteCopy: {
    flex: 1,
    minWidth: 0,
  },
  inviteTitle: {
    fontSize: 15.5,
    lineHeight: 20,
    fontWeight: "800",
  },
  inviteSub: {
    marginTop: 2,
    fontSize: 12.5,
    lineHeight: 17,
  },
  pill: {
    flexShrink: 0,
    minHeight: 36,
    paddingHorizontal: 13,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
  },
  pillText: {
    fontSize: 13,
    fontWeight: "800",
  },
});
