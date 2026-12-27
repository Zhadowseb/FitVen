import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./AddWidgetBoxStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import Plus from "@resources/Icons/UI-icons/Plus";
import { ThemedText } from "@resources/ThemedComponents";

/**
 * The way to add a widget from the page itself: a Home without a card, which has none
 * to hold, and one with only the friends ("Build the rest yourself"). Not a card.
 */
export default function AddWidgetBox({ title, body, onAdd, onLayout, style }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View
      onLayout={onLayout}
      style={[styles.box, { borderColor: withAlpha(theme.title, 0.16) }, style]}
    >
      <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
        {title}
      </ThemedText>
      <ThemedText style={styles.body} setColor={theme.quietText}>
        {body}
      </ThemedText>
      {onAdd ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("home.widgets.add")}
          activeOpacity={0.85}
          onPress={onAdd}
          style={[styles.button, { backgroundColor: theme.primary }]}
        >
          <Plus width={18} height={18} color={theme.ink} thickness={2.6} />
          <ThemedText style={styles.buttonText} setColor={theme.ink}>
            {t("home.widgets.add")}
          </ThemedText>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
