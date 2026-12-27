import { useMemo } from "react";
import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./SplitCardStyle";
import SplitFan from "@resources/Components/SplitFan/SplitFan";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";

/**
 * The split, for somebody without an active program: the sessions they
 * rotate through - chosen, or guessed from their last workouts until they
 * choose - as the same fan of cards as on Home, turned to the one that is
 * longest since. The card in front repeats it today; Edit chooses the split.
 *
 * `muscles` is what each session trains, by its last workout's id
 * (weightliftingService.getWorkoutMuscleSummaries); the cards are drawn
 * without them until they come.
 */
export default function SplitCard({ split, muscles = {}, onRepeat, onEdit, isRepeating = false }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const quiet = theme.quietText;
  const primaryText = theme.primaryText ?? theme.primary;
  const sessions = split?.sessions;
  // Only a session with a workout to repeat is a card: the fan starts what
  // is in front of it.
  const cards = useMemo(
    () =>
      (sessions ?? [])
        .filter((session) => session.lastWorkoutId)
        .map((session, index) => ({
          key: `split:${session.name ?? "session"}:${index}`,
          group: session,
          muscles: muscles[session.lastWorkoutId] ?? null,
        })),
    [muscles, sessions]
  );
  const startIndex = Math.max(
    0,
    cards.findIndex((card) => card.group.isUpNext)
  );

  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <View style={styles.headerCopy}>
          <ThemedText style={styles.eyebrow} setColor={primaryText}>
            {t("train.split.eyebrow")}
          </ThemedText>
          {split?.source === "guess" && cards.length > 0 ? (
            <ThemedText style={styles.suggested} setColor={quiet} numberOfLines={1}>
              {t("train.split.suggested")}
            </ThemedText>
          ) : null}
        </View>
        <TouchableOpacity accessibilityRole="button" hitSlop={10} onPress={onEdit}>
          <ThemedText style={styles.edit} setColor={quiet}>
            {t("train.split.edit")}
          </ThemedText>
        </TouchableOpacity>
      </View>

      {cards.length === 0 ? (
        <View
          style={[
            styles.card,
            styles.empty,
            { backgroundColor: theme.cardBackground, borderColor: withAlpha(theme.primary, 0.32) },
          ]}
        >
          <ThemedText style={styles.emptyTitle} setColor={theme.title}>
            {t("train.split.emptyTitle")}
          </ThemedText>
          <ThemedText style={styles.emptyBody} setColor={quiet}>
            {t("train.split.emptyBody")}
          </ThemedText>
          <TouchableOpacity
            activeOpacity={0.85}
            accessibilityRole="button"
            onPress={onEdit}
            style={[styles.chooseButton, { borderColor: withAlpha(theme.primary, 0.45) }]}
          >
            <ThemedText style={styles.chooseText} setColor={primaryText}>
              {t("train.split.choose")}
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : (
        // Out to the screen's edges, as on Home: the cards behind fan out
        // past the page's margin.
        <View style={styles.fanBleed}>
          <SplitFan cards={cards} startIndex={startIndex} isStarting={isRepeating} onStart={onRepeat} />
        </View>
      )}
    </View>
  );
}
