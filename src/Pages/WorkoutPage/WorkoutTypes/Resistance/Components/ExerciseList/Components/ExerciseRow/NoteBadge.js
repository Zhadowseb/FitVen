import { View, useColorScheme } from "react-native";

import { Colors } from "@resources/GlobalStyling/colors";

import styles from "./NoteBadgeStyle";

/**
 * The yellow "!" that says there is a note. Drawn and not written, so large
 * text does not push it out of its circle. The ring is in the card's own
 * colour, which cuts it free of the button it sits on.
 */
export default function NoteBadge({ cardColor }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const ink = colorScheme === "dark" ? theme.background : theme.title;

  return (
    <View
      pointerEvents="none"
      style={[styles.badge, { backgroundColor: theme.planned, borderColor: cardColor }]}
    >
      <View style={[styles.stem, { backgroundColor: ink }]} />
      <View style={[styles.dot, { backgroundColor: ink }]} />
    </View>
  );
}
