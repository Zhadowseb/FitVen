import { View, useColorScheme } from "react-native";

import { formatDate, formatNumber, useTranslation } from "@localization";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import { describeImport, previewWorkouts, toKilograms } from "@utils/aiImport";
import styles from "../ImportPageStyle";

const MAX_WORKOUT_CARDS = 6;
const MAX_EXERCISES_PER_CARD = 8;
const MAX_SET_GROUPS = 2;
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function isoToDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);

  return new Date(year, month - 1, day);
}

// "4 × 8 · 60 kg, 1 × 5+ · 70 kg" - the working sets, the warm-ups only when
// there is nothing else.
function useSetLine(unit) {
  const { t } = useTranslation();

  return (sets) => {
    const working = sets.filter((set) => !set.warmup);
    const shown = (working.length ? working : sets).slice(0, MAX_SET_GROUPS);
    const parts = shown.map((set) => {
      const reps = set.reps === null ? t("aiImport.preview.noReps") : `${formatNumber(set.reps)}${set.amrap ? "+" : ""}`;
      const kilograms = toKilograms(set.weight, unit);
      const weight =
        kilograms !== null
          ? `${formatNumber(kilograms)} ${t("common.kg")}`
          : set.percent_1rm !== null
            ? t("aiImport.preview.percent", { value: formatNumber(set.percent_1rm) })
            : set.rpe !== null
              ? t("aiImport.preview.rpe", { value: formatNumber(set.rpe) })
              : null;

      return weight
        ? t("aiImport.preview.setLineWeight", { sets: formatNumber(set.count), reps, weight })
        : t("aiImport.preview.setLine", { sets: formatNumber(set.count), reps });
    });

    return parts.join(", ") + ((working.length ? working : sets).length > MAX_SET_GROUPS ? " …" : "");
  };
}

/**
 * What the AI found, before anything is saved: what it is, the numbers, what
 * is worth checking, where it will be saved, and the workouts themselves (a
 * program's first week). An exercise FitVen does not have is marked "New".
 * `source` is the page it was read from, when the person gave a link.
 */
export default function ImportPreview({ result, source = null, matchName, startDate }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const setLine = useSetLine(result.unit);
  const totals = describeImport(result);
  const workouts = previewWorkouts(result);
  const shownWorkouts = workouts.slice(0, MAX_WORKOUT_CARDS);

  const stats = [];

  if (result.kind === "program") {
    stats.push(t("aiImport.stats.weeks", { count: totals.weeks }));
  }

  stats.push(t("aiImport.stats.workouts", { count: totals.workouts }));
  stats.push(t("aiImport.stats.exercises", { count: totals.exercises }));
  stats.push(t("aiImport.stats.sets", { count: totals.sets }));

  if (result.kind === "history" && totals.firstDate && totals.lastDate) {
    const options = { day: "numeric", month: "short", year: "numeric" };

    stats.push(
      t("aiImport.stats.range", {
        first: formatDate(isoToDate(totals.firstDate), options),
        last: formatDate(isoToDate(totals.lastDate), options),
      })
    );
  }

  const where =
    result.kind === "program"
      ? t("aiImport.preview.whereProgram", { date: formatDate(startDate, { day: "numeric", month: "long" }) })
      : result.kind === "workouts"
        ? t("aiImport.preview.whereWorkouts")
        : t("aiImport.preview.whereHistory");

  const whenOf = (entry) => {
    if (entry.date) {
      return formatDate(isoToDate(entry.date), { day: "numeric", month: "short", year: "numeric" });
    }

    if (entry.weekday) {
      const date = new Date(startDate);

      date.setDate(date.getDate() + WEEKDAYS.indexOf(entry.weekday));

      return formatDate(date, { weekday: "long" });
    }

    return null;
  };

  return (
    <View style={styles.previewStack}>
      <View style={styles.kindRow}>
        <View style={[styles.kindPill, { backgroundColor: theme.aiBox.surface }]}>
          <ThemedText style={styles.kindText} setColor={theme.aiBox.text}>
            {t(`aiImport.kind.${result.kind}`)}
          </ThemedText>
        </View>
      </View>

      <View style={styles.titleBlock}>
        <ThemedText accessibilityRole="header" style={styles.previewTitle} setColor={theme.title}>
          {result.title || t(`aiImport.kind.${result.kind}`)}
        </ThemedText>
        {result.summary ? (
          <ThemedText style={styles.summary} setColor={theme.text}>
            {result.summary}
          </ThemedText>
        ) : null}
        {source ? (
          <ThemedText style={styles.quiet} setColor={theme.quietText} numberOfLines={2}>
            {t("aiImport.preview.source", { page: source })}
          </ThemedText>
        ) : null}
      </View>

      <View style={styles.stats}>
        {stats.map((stat) => (
          <View key={stat} style={[styles.stat, { backgroundColor: theme.chipBackground }]}>
            <ThemedText style={styles.statText} setColor={theme.title}>
              {stat}
            </ThemedText>
          </View>
        ))}
      </View>

      {result.warnings.length > 0 || result.unit === "lb" ? (
        <View
          style={[
            styles.warnings,
            { backgroundColor: withAlpha(theme.record, 0.08), borderColor: withAlpha(theme.record, 0.3) },
          ]}
        >
          <ThemedText style={styles.warningsTitle} setColor={theme.record}>
            {t("aiImport.preview.warnings")}
          </ThemedText>
          {result.unit === "lb" ? (
            <ThemedText style={styles.warningLine} setColor={theme.text}>
              {`• ${t("aiImport.preview.lb")}`}
            </ThemedText>
          ) : null}
          {result.warnings.map((warning, index) => (
            <ThemedText key={`${index}-${warning}`} style={styles.warningLine} setColor={theme.text}>
              {`• ${warning}`}
            </ThemedText>
          ))}
        </View>
      ) : null}

      <ThemedText style={styles.where} setColor={theme.quietText}>
        {where}
      </ThemedText>

      {result.kind === "program" ? (
        <ThemedText style={styles.sectionLabel} setColor={theme.quietText}>
          {t("aiImport.preview.firstWeek")}
        </ThemedText>
      ) : null}

      {shownWorkouts.map((entry, index) => {
        const when = whenOf(entry);
        const exercises = entry.workout.exercises.slice(0, MAX_EXERCISES_PER_CARD);
        const hidden = entry.workout.exercises.length - exercises.length;

        return (
          <View
            key={`${index}-${entry.workout.label}`}
            style={[styles.workoutCard, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
          >
            <View style={styles.workoutHead}>
              <ThemedText style={styles.workoutLabel} setColor={theme.title} numberOfLines={2}>
                {entry.workout.label}
              </ThemedText>
              {when ? (
                <ThemedText style={styles.workoutWhen} setColor={theme.quietText}>
                  {when}
                </ThemedText>
              ) : null}
            </View>

            {exercises.map((exercise, exerciseIndex) => {
              const match = matchName(exercise.name);

              return (
                <View
                  key={`${exerciseIndex}-${exercise.name}`}
                  style={styles.exerciseRow}
                  accessible
                  accessibilityLabel={`${match.name}. ${setLine(exercise.sets)}${
                    match.known ? "" : `. ${t("aiImport.preview.newExerciseHint")}`
                  }`}
                >
                  <ThemedText style={styles.exerciseName} setColor={theme.text} numberOfLines={2}>
                    {match.name}
                  </ThemedText>
                  {match.known ? null : (
                    <View style={[styles.newBadge, { backgroundColor: theme.aiBox.surface }]}>
                      <ThemedText style={styles.newBadgeText} setColor={theme.aiBox.text}>
                        {t("aiImport.preview.newExercise")}
                      </ThemedText>
                    </View>
                  )}
                  <ThemedText style={styles.exerciseSets} setColor={theme.quietText} numberOfLines={2}>
                    {setLine(exercise.sets)}
                  </ThemedText>
                </View>
              );
            })}

            {hidden > 0 ? (
              <ThemedText style={styles.more} setColor={theme.quietText}>
                {t("aiImport.preview.more", { count: hidden })}
              </ThemedText>
            ) : null}
          </View>
        );
      })}

      {workouts.length > shownWorkouts.length ? (
        <ThemedText style={styles.more} setColor={theme.quietText}>
          {t("aiImport.preview.more", { count: workouts.length - shownWorkouts.length })}
        </ThemedText>
      ) : null}
    </View>
  );
}
