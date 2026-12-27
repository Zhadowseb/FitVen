import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "../FirstStartPageStyle";
import { Colors } from "@resources/GlobalStyling/colors";
import ChevronLeft from "@resources/Icons/UI-icons/ChevronLeft";
import { ThemedText } from "@resources/ThemedComponents";

/**
 * How far, back and "Skip". The line is the whole width on the last step. `note` is a
 * short line under it, or null.
 */
export default function StepHeader({ index, total, onBack, onSkip, note = null }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View>
      <View
        style={[
          styles.progress,
          { width: `${((index + 1) / total) * 100}%`, backgroundColor: theme.primary },
        ]}
      />
      <View style={styles.header}>
        <View style={styles.headerSide}>
          {onBack ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("firstStart.back")}
              onPress={onBack}
              style={styles.back}
            >
              <ChevronLeft width={24} height={24} color={theme.title} />
            </TouchableOpacity>
          ) : null}
        </View>
        <ThemedText style={styles.count} setColor={theme.quietText}>
          {t("firstStart.count", { step: index + 1, total })}
        </ThemedText>
        <View style={[styles.headerSide, styles.headerEnd]}>
          <TouchableOpacity accessibilityRole="button" onPress={onSkip} style={styles.skip}>
            <ThemedText style={styles.skipText} setColor={theme.title} numberOfLines={1}>
              {t("firstStart.skip")}
            </ThemedText>
          </TouchableOpacity>
        </View>
      </View>
      {note ? (
        <ThemedText style={styles.note} setColor={theme.quietText}>
          {note}
        </ThemedText>
      ) : null}
    </View>
  );
}
