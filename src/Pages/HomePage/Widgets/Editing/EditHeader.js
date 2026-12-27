import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./EditHeaderStyle";
import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";

/** Over the top of Home while it is edited, however far the page is scrolled. */
export default function EditHeader({ onDone }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View style={[styles.header, { backgroundColor: theme.background }]}>
      <ThemedText
        style={styles.title}
        setColor={theme.title}
        accessibilityRole="header"
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        // The longest ones fill the row on a narrow phone.
        maxFontSizeMultiplier={1.1}
      >
        {t("home.widgets.edit.title")}
      </ThemedText>
      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.85}
        hitSlop={4}
        onPress={onDone}
        style={[styles.done, { backgroundColor: theme.primary }]}
      >
        <ThemedText style={styles.doneText} setColor={theme.ink} maxFontSizeMultiplier={1.1}>
          {t("home.widgets.edit.done")}
        </ThemedText>
      </TouchableOpacity>
    </View>
  );
}
