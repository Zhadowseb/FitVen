import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./EmptyHomeStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";

/**
 * A Home without a card, and the way to add one: with none there is none to hold.
 * The button is there when `onAdd` is.
 */
export default function EmptyHome({ onAdd }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View style={[styles.box, { borderColor: withAlpha(theme.title, 0.22) }]}>
      <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
        {t("home.widgets.emptyTitle")}
      </ThemedText>
      <ThemedText style={styles.body} setColor={theme.quietText}>
        {t("home.widgets.emptyBody")}
      </ThemedText>
      {onAdd ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("home.widgets.add")}
          activeOpacity={0.85}
          onPress={onAdd}
          style={[styles.button, { backgroundColor: theme.primary }]}
        >
          <ThemedText style={styles.buttonText} setColor={theme.ink}>
            {`+ ${t("home.widgets.add")}`}
          </ThemedText>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}
