import { useState } from "react";
import { Alert, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { Colors } from "../../Resources/GlobalStyling/colors";
import Plus from "../../Resources/Icons/UI-icons/Plus";
import { programService, treadmillService } from "../../Services";
import { STARTED_FROM } from "../../Utils/startedFrom";
import { TREADMILL_WORKOUT_TYPE } from "../../Utils/treadmillPlan";
import ChoiceCard from "../NewWorkoutPage/Components/ChoiceCard/ChoiceCard";
import ChoiceScreen from "../NewWorkoutPage/Components/ChoiceScreen/ChoiceScreen";

// Intervals on the treadmill: a ready-made programme, or your own. Only "Build
// your own" for now - it makes a treadmill workout with two intervals and a
// rest between them, and opens it to be changed and started.
export default function TreadmillIntervalsPage() {
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const [isCreating, setIsCreating] = useState(false);
  const color = theme.workoutTreadmill;

  const buildOwn = async () => {
    if (isCreating) {
      return;
    }

    setIsCreating(true);

    try {
      const workout = await programService.createQuickWorkout(db, {
        date: new Date(),
        workoutType: TREADMILL_WORKOUT_TYPE,
        label: null,
        startedFrom: STARTED_FROM.EMPTY,
      });

      await treadmillService.ensureDefaultPlan(db, workout.workout_id);

      navigation.navigate("WorkoutPage", {
        program_id: workout.program_id,
        day: workout.day,
        date: workout.date,
        workout_id: workout.workout_id,
        workout_label: TREADMILL_WORKOUT_TYPE,
        workout_type: TREADMILL_WORKOUT_TYPE,
      });
    } catch (error) {
      console.error("Failed to start a treadmill workout:", error);
      Alert.alert(t("newWorkout.startFailedTitle"), t("newWorkout.startFailedMessage"));
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <ChoiceScreen
      backLabel={t("treadmill.presets.back")}
      title={t("treadmill.presets.title")}
      intro={t("treadmill.presets.intro")}
    >
      <ChoiceCard
        title={t("treadmill.presets.custom")}
        detail={t("treadmill.presets.customDetail")}
        color={color}
        disabled={isCreating}
        icon={<Plus width={22} height={22} color={color} thickness={2.6} />}
        onPress={buildOwn}
      />
    </ChoiceScreen>
  );
}
