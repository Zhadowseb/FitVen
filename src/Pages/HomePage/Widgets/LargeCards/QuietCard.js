import { View, useColorScheme } from "react-native";

import CardDrawing from "./CardDrawing";
import styles from "./QuietCardStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";

/** A card that hides itself, as it stands while Home is edited: what it is and when it shows. */
export default function QuietCard({ drawing, title, body, width, height }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View
      style={[
        styles.box,
        {
          width,
          height,
          backgroundColor: theme.cardBackground,
          borderColor: withAlpha(theme.title, 0.16),
        },
      ]}
    >
      <CardDrawing name={drawing} />
      <View style={styles.copy}>
        <ThemedText style={styles.title} setColor={theme.title} numberOfLines={1}>
          {title}
        </ThemedText>
        <ThemedText style={styles.body} setColor={theme.quietText} numberOfLines={2}>
          {body}
        </ThemedText>
      </View>
    </View>
  );
}
