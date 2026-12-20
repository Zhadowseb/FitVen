import { TouchableOpacity, View, useColorScheme } from "react-native";

import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import styles from "./HomeSectionHeaderStyle";

// "See all" is one short word in small type: this makes it 44 pt to hit.
const ACTION_HIT_SLOP = { top: 14, bottom: 14, left: 12, right: 12 };

/**
 * A section's title on Home - "Friends", "Explore" - and, on the right, the
 * way to all of it. The same on every section, so the page reads as one list
 * of things rather than a stack of differently made cards.
 */
export default function HomeSectionHeader({ title, actionLabel, actionA11yLabel, onAction, style }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View style={[styles.header, style]}>
      <ThemedText
        style={styles.title}
        setColor={theme.title}
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
      >
        {title}
      </ThemedText>

      {actionLabel && onAction ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={actionA11yLabel ?? actionLabel}
          hitSlop={ACTION_HIT_SLOP}
          onPress={onAction}
        >
          <ThemedText style={styles.action} setColor={theme.primaryText}>
            {actionLabel}
          </ThemedText>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
