import { useEffect, useState } from "react";
import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "../../GlobalStyling/colors";
import ThemedModal from "../../ThemedComponents/ThemedModal";
import ThemedText from "../../ThemedComponents/ThemedText";
import { workoutCheckInService } from "../../../Services";
import { checkInLength, checkInWords } from "../../../Utils/workoutCheckIn";
import { showToast } from "../Toast/Toast";
import styles from "./WorkoutCheckInStyle";

const ENDED_TOAST_MS = 9000;
const noop = () => {};

// The time as a length, "1 h 12 min": "1:12:00" could be read as a time of day.
// Its spaces do not break, so a length is never split over two lines.
function lengthText(seconds, t) {
  const { hours, minutes } = checkInLength(seconds);
  let key = "statistics.units.duration";

  if (hours === 0) {
    key = "statistics.units.minutes";
  } else if (minutes === 0) {
    key = "statistics.units.hours";
  }

  return t(key, { hours, minutes }).replace(/ /g, "\u00a0");
}

// "Are you still training?" over every screen, six hours into a workout
// (workoutCheckInService). It has to be answered: a tap beside it or the back
// button is no answer, and "No" would end the workout. Left unanswered for
// half an hour, the workout is ended anyway, and a line says so.
export default function WorkoutCheckIn() {
  const db = useSQLiteContext();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const [shown, setShown] = useState({ status: "none" });
  const [isWorking, setIsWorking] = useState(false);

  useEffect(() => workoutCheckInService.startWorkoutCheckIn(db, setShown), [db]);

  useEffect(() => {
    if (shown.status !== "ended") {
      return;
    }

    const words = checkInWords(shown.record, shown.elapsedTime);

    showToast(t(`workout.checkIn.${words.endedKey}`, { time: lengthText(shown.elapsedTime, t), limit: words.limit }), {
      tone: "info",
      durationMs: ENDED_TOAST_MS,
      maxLines: 0,
    });
    workoutCheckInService.acknowledgeWorkoutCheckIn();
  }, [shown, t]);

  const answer = (stillTraining) => {
    setIsWorking(true);
    workoutCheckInService.answerWorkoutCheckIn(stillTraining).finally(() => setIsWorking(false));
  };

  const words = checkInWords(shown.record, shown.record?.askAtClock);

  return (
    <ThemedModal
      visible={shown.status === "ask"}
      onClose={noop}
      title={t("workout.checkIn.title")}
      dismissOnBackdropPress={false}
      scroll={false}
      style={styles.modal}
    >
      <ThemedText style={styles.message} setColor={theme.quietText}>
        {t(`workout.checkIn.${words.messageKey}`, {
          hours: shown.hours,
          time: lengthText(words.endClock, t),
          limit: words.limit,
        })}
      </ThemedText>

      <View style={styles.actions}>
        <TouchableOpacity
          activeOpacity={0.84}
          accessibilityRole="button"
          disabled={isWorking}
          onPress={() => answer(false)}
          style={[
            styles.button,
            { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder, opacity: isWorking ? 0.6 : 1 },
          ]}
        >
          <ThemedText style={styles.buttonText} setColor={theme.title}>
            {t("workout.checkIn.end")}
          </ThemedText>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.84}
          accessibilityRole="button"
          disabled={isWorking}
          onPress={() => answer(true)}
          style={[
            styles.button,
            {
              backgroundColor: withAlpha(theme.primary, 0.16),
              borderColor: withAlpha(theme.primary, 0.5),
              opacity: isWorking ? 0.6 : 1,
            },
          ]}
        >
          <ThemedText style={styles.buttonText} setColor={theme.primaryText}>
            {t("workout.checkIn.stillTraining")}
          </ThemedText>
        </TouchableOpacity>
      </View>
    </ThemedModal>
  );
}
