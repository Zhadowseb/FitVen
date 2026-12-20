import { useState } from "react";
import { Alert, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { Colors } from "../../Resources/GlobalStyling/colors";
import { programService } from "../../Services";
import { STARTED_FROM } from "../../Utils/startedFrom";
import { TREADMILL_WORKOUT_TYPE } from "../../Utils/treadmillPlan";
import { filterReleasedWorkoutTypes } from "../../Utils/workoutTypeAvailability";
import ChoiceCard from "./Components/ChoiceCard/ChoiceCard";
import ChoiceScreen from "./Components/ChoiceScreen/ChoiceScreen";
import WorkoutTypeFigure from "./Components/WorkoutTypeFigure/WorkoutTypeFigure";
import useFigureFrame from "./Components/WorkoutTypeFigure/useFigureFrame";

// "New workout" on the Train page: the workout types, each with a little
// figure doing it. Strength and a walk start a workout of that type straight
// away; the treadmill asks what kind of run first.
//
// The types come from the same rule the start sheet uses
// (Utils/workoutTypeAvailability): Run stays out until it ships, and the
// treadmill is only in a development build for now.
const TYPES = [
  { id: "Resistance", eyebrowKey: "newWorkout.eyebrow.strength", figure: "press", colorKey: null },
  { id: "Walk", eyebrowKey: "newWorkout.eyebrow.cardio", figure: "walk", colorKey: "workoutWalk" },
  {
    id: TREADMILL_WORKOUT_TYPE,
    eyebrowKey: "newWorkout.eyebrow.cardio",
    figure: "run",
    colorKey: "workoutTreadmill",
  },
];

const TYPE_NAME_KEYS = {
  Resistance: "workoutTypes.resistance",
  Walk: "workoutTypes.walk",
  [TREADMILL_WORKOUT_TYPE]: "workoutTypes.treadmill",
};

export default function NewWorkoutPage() {
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const frame = useFigureFrame();
  const [creatingType, setCreatingType] = useState(null);

  const types = filterReleasedWorkoutTypes(TYPES, (type) => type.id);

  const start = async (type) => {
    if (type.id === TREADMILL_WORKOUT_TYPE) {
      navigation.navigate("TreadmillPage");
      return;
    }

    if (creatingType) {
      return;
    }

    setCreatingType(type.id);

    try {
      const workout = await programService.createQuickWorkout(db, {
        date: new Date(),
        workoutType: type.id,
        label: null,
        startedFrom: STARTED_FROM.EMPTY,
      });

      navigation.navigate("WorkoutPage", {
        program_id: workout.program_id,
        day: workout.day,
        date: workout.date,
        workout_id: workout.workout_id,
        workout_label: type.id,
        workout_type: type.id,
      });
    } catch (error) {
      console.error("Failed to start a workout from Workout types:", error);
      Alert.alert(t("newWorkout.startFailedTitle"), t("newWorkout.startFailedMessage"));
    } finally {
      setCreatingType(null);
    }
  };

  return (
    <ChoiceScreen backLabel={t("newWorkout.back")} title={t("newWorkout.title")} intro={t("newWorkout.intro")}>
      {types.map((type) => {
        const color = type.colorKey ? theme[type.colorKey] : theme.primaryText;
        const name = t(TYPE_NAME_KEYS[type.id]);

        return (
          <ChoiceCard
            key={type.id}
            title={name}
            eyebrow={t(type.eyebrowKey)}
            color={color}
            accessibilityLabel={t("newWorkout.open", { type: name })}
            disabled={creatingType !== null && creatingType !== type.id}
            icon={<WorkoutTypeFigure kind={type.figure} frame={frame} color={color} size={32} />}
            onPress={() => start(type)}
          />
        );
      })}
    </ChoiceScreen>
  );
}
