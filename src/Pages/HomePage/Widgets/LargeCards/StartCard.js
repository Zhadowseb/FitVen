import { View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./StartCardStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import ChevronRight from "@resources/Icons/UI-icons/ChevronRight";
import Plus from "@resources/Icons/UI-icons/Plus";
import { ThemedText } from "@resources/ThemedComponents";
import { startTexts } from "@utils/homeCardTexts";

/**
 * Starts a workout, or goes back to the one in progress. `data` is
 * { workout: { isPaused } | null, isFirst }. `size` "S" is half the width, and says
 * only the title until a workout is in progress.
 */
export default function StartCard({ size, width, height, data }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { workout } = data;
  const { title, sub } = startTexts(data, t);
  const small = size === "S";
  const quietLine = withAlpha(theme.title, 0.16);
  const ink = workout ? theme.title : theme.ink;
  const Icon = workout ? ChevronRight : Plus;
  const iconSize = (small ? 20 : 24) - (workout ? 2 : 0);

  return (
    <View
      style={[
        styles.box,
        small && styles.small,
        workout
          ? {
              backgroundColor: theme.cardBackground,
              borderWidth: 1.5,
              borderColor: workout.isPaused ? quietLine : theme.primary,
            }
          : { backgroundColor: theme.primary },
        { width, height },
      ]}
    >
      <View style={small ? styles.smallCopy : styles.copy}>
        <View style={styles.titleRow}>
          {workout ? (
            workout.isPaused ? (
              <View style={styles.paused}>
                <View style={[styles.pausedBar, { backgroundColor: theme.quietText }]} />
                <View style={[styles.pausedBar, { backgroundColor: theme.quietText }]} />
              </View>
            ) : (
              <View style={[styles.dot, { backgroundColor: theme.primary }]} />
            )
          ) : null}
          <ThemedText
            style={[styles.title, small && styles.smallTitle]}
            setColor={ink}
            numberOfLines={small ? 2 : 1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {title}
          </ThemedText>
        </View>
        {small && !workout ? null : (
          <ThemedText
            style={[styles.sub, small && styles.smallSub, workout && styles.quietSub]}
            setColor={workout ? theme.quietText : theme.ink}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {sub}
          </ThemedText>
        )}
      </View>
      <View
        style={[
          styles.circle,
          small && styles.smallCircle,
          workout
            ? { borderWidth: 1.5, borderColor: quietLine }
            : { backgroundColor: theme.ink },
        ]}
      >
        <Icon
          width={iconSize}
          height={iconSize}
          color={workout ? theme.title : theme.primary}
          thickness={workout ? 2.4 : 2.6}
        />
      </View>
    </View>
  );
}
