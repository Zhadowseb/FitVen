import { Pressable, View, useColorScheme } from "react-native";

import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import { ThemedText } from "../../../../Resources/ThemedComponents";
import ChevronRight from "../../../../Resources/Icons/UI-icons/ChevronRight";
import styles from "./ChoiceCardStyle";

// One choice on the Workout types, Treadmill and Intervals pages: a ring in
// the type's colour with a figure or an icon in it, an optional eyebrow, the
// name, an optional line under it, and a chevron.
export default function ChoiceCard({
  title,
  eyebrow = null,
  detail = null,
  color,
  icon,
  onPress,
  disabled = false,
  accessibilityLabel,
}) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const accent = color ?? theme.primaryText;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.card,
        {
          backgroundColor: theme.cardBackground,
          borderColor: theme.cardBorder,
          opacity: disabled ? 0.5 : pressed ? 0.8 : 1,
        },
      ]}
    >
      <View
        style={[
          styles.ring,
          { borderColor: accent, backgroundColor: withAlpha(accent, 0.08) },
        ]}
      >
        {icon}
      </View>

      <View style={styles.text}>
        {!!eyebrow && (
          <ThemedText style={styles.eyebrow} setColor={accent} numberOfLines={1}>
            {eyebrow}
          </ThemedText>
        )}
        <ThemedText style={styles.title} setColor={theme.title} numberOfLines={1}>
          {title}
        </ThemedText>
        {!!detail && (
          <ThemedText style={styles.detail} setColor={theme.quietText} numberOfLines={2}>
            {detail}
          </ThemedText>
        )}
      </View>

      <ChevronRight width={20} height={20} color={theme.quietText} />
    </Pressable>
  );
}
