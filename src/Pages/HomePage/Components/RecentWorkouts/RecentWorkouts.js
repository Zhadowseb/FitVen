import { TouchableOpacity, View, useColorScheme, useWindowDimensions } from "react-native";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import Plus from "@resources/Icons/UI-icons/Plus";
import Reload from "@resources/Icons/UI-icons/Reload";
import { ThemedText } from "@resources/ThemedComponents";
import { formatRelativeDay } from "@utils/dateUtils";
import { workoutDisplayName } from "@utils/workoutTypeLabel";
import HomeSectionHeader from "../HomeSectionHeader/HomeSectionHeader";
import styles from "./RecentWorkoutsStyle";

// About how wide a letter of the title is once it has been made as small as
// still looks right beside the button. Less room than that for all of them,
// and the button goes under the title, which then has the whole line.
const TITLE_LETTER_WIDTH = 8;
// The same for the words on the first card: less than this beside the button,
// and it goes under them.
const FIRST_CARD_COPY_WIDTH = 150;

/**
 * Home without a split: the last few different workouts, each one tap from
 * being done again, and a free workout beside the heading. With nothing
 * trained yet, one card that says so and starts the first.
 *
 * `workouts` is programService.getRecentWorkouts() with one row per name.
 */
export default function RecentWorkouts({ workouts, isStarting = false, onRepeat, onFreeWorkout }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { fontScale } = useWindowDimensions();
  const title = t("home.sections.recentWorkouts");
  const hasHistory = workouts.length > 0;
  const freeButton = (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={t("home.sections.freeWorkout")}
      activeOpacity={0.85}
      onPress={onFreeWorkout}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
      style={[
        hasHistory ? styles.freeOutline : styles.freeFilled,
        hasHistory ? { borderColor: theme.primary } : { backgroundColor: theme.primary },
      ]}
    >
      <Plus width={14} height={14} color={hasHistory ? theme.primaryText : theme.ink} thickness={2.6} />
      <ThemedText style={styles.freeText} setColor={hasHistory ? theme.title : theme.ink} numberOfLines={1}>
        {t("home.sections.freeWorkout")}
      </ThemedText>
    </TouchableOpacity>
  );

  if (!hasHistory) {
    return (
      <View>
        <HomeSectionHeader title={t("home.sections.firstWorkout")} />
        <View
          style={[
            styles.firstCard,
            { backgroundColor: theme.cardBackground, borderColor: withAlpha(theme.title, 0.2) },
          ]}
        >
          <View style={[styles.copy, { flexBasis: FIRST_CARD_COPY_WIDTH * fontScale }]}>
            <ThemedText style={styles.name} setColor={theme.title}>
              {t("home.sections.noWorkoutsYet")}
            </ThemedText>
            <ThemedText style={styles.meta} setColor={theme.quietText}>
              {t("home.sections.noWorkoutsYetSub")}
            </ThemedText>
          </View>
          {freeButton}
        </View>
      </View>
    );
  }

  return (
    <View>
      <View style={styles.headerRow}>
        <HomeSectionHeader
          title={title}
          style={[styles.header, { flexBasis: title.length * TITLE_LETTER_WIDTH * fontScale }]}
        />
        {freeButton}
      </View>

      <View style={styles.list}>
        {workouts.map((workout) => {
          const name = workoutDisplayName(workout.label, t, workout.workout_type) || workout.label;
          // A run's preview rows are its intervals, not exercises.
          const exerciseCount =
            workout.workout_type === "Resistance" ? workout.previewItems?.length ?? 0 : 0;
          const when = formatRelativeDay(workout.date_iso ?? workout.date);

          return (
            <View
              key={workout.workout_id}
              style={[styles.row, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
            >
              <View style={styles.copy}>
                <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
                  {name}
                </ThemedText>
                <ThemedText style={styles.meta} setColor={theme.quietText} numberOfLines={2}>
                  {exerciseCount > 0
                    ? t("home.sections.recentMeta", {
                        exercises: t("common.exercises", { count: exerciseCount }),
                        when,
                      })
                    : when}
                </ThemedText>
              </View>

              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel={t("home.sections.repeatA11y", { name })}
                accessibilityState={{ disabled: isStarting }}
                disabled={isStarting}
                activeOpacity={0.85}
                onPress={() => onRepeat?.(workout)}
                style={[styles.repeat, { backgroundColor: theme.primary }]}
              >
                <Reload width={15} height={15} color={theme.ink} thickness={2.6} />
                <ThemedText style={styles.repeatText} setColor={theme.ink} numberOfLines={1}>
                  {t("home.sections.repeat")}
                </ThemedText>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    </View>
  );
}
