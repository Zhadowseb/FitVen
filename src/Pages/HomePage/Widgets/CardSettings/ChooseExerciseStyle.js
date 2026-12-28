import { StyleSheet } from "react-native";

export default StyleSheet.create({
  header: {
    height: 56,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: 16,
  },
  back: {
    width: 48,
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: -0.4,
  },
  search: {
    minHeight: 44,
    marginHorizontal: 16,
    marginTop: 4,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  input: {
    flex: 1,
    padding: 0,
    fontSize: 14,
  },
  list: {
    paddingHorizontal: 16,
    paddingBottom: 60,
  },
  heading: {
    marginTop: 16,
    marginBottom: 2,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.9,
    textTransform: "uppercase",
  },
  row: {
    minHeight: 66,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderBottomWidth: 1,
  },
  figure: {
    width: 24,
    height: 56,
    alignItems: "center",
    justifyContent: "center",
  },
  body: {
    width: 22,
    maxWidth: 22,
  },
  words: {
    flex: 1,
  },
  name: {
    fontSize: 15,
    fontWeight: "700",
  },
  subtitle: {
    marginTop: 1,
    fontSize: 12.5,
  },
  quiet: {
    opacity: 0.45,
  },
  button: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 99,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontSize: 13,
    fontWeight: "700",
  },
  pressed: {
    opacity: 0.8,
  },
  taken: {
    fontSize: 13,
    fontWeight: "600",
  },
  fetching: {
    marginTop: 24,
    alignItems: "center",
    gap: 8,
  },
  fetchingText: {
    fontSize: 14,
    textAlign: "center",
  },
  none: {
    marginTop: 24,
    fontSize: 14,
    textAlign: "center",
  },
});
