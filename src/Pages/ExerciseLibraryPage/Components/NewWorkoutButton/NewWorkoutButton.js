import { Pressable, Text, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import { Colors } from "../../../../Resources/GlobalStyling/colors";
import Plus from "../../../../Resources/Icons/UI-icons/Plus";
import styles from "./NewWorkoutButtonStyle";

// The way to start a new workout, high on the Train page. It used to be the
// plus in the middle of the bottom bar; the bar has only the four tabs now.
export default function NewWorkoutButton({ onPress, disabled = false }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t("train.newWorkout")}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: theme.primary,
          shadowColor: theme.primary,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
      ]}
    >
      <View style={styles.row}>
        <Plus width={22} height={22} color={theme.textInverted} thickness={2.6} />
        <Text style={[styles.label, { color: theme.textInverted }]}>
          {t("train.newWorkout")}
        </Text>
      </View>
    </Pressable>
  );
}
