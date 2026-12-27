import { useCallback, useRef, useState } from "react";
import { Alert } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { programService, splitService } from "@services";
import { STARTED_FROM } from "@utils/startedFrom";
import { useAuth } from "@contexts/AuthContext";

/**
 * One tap from a split session to its workout: a copy of the last one, today, and
 * straight into it. The copy brings the exercises, the sets and the numbers as they
 * were left, with nothing ticked off.
 *
 * -> { isStarting, start(group) }
 */
export default function useStartSplitWorkout() {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [isStarting, setIsStarting] = useState(false);
  // The ref, not the state: a second tap can land before the state has been drawn,
  // and would make a second copy.
  const isStartingRef = useRef(false);

  const start = useCallback(
    async (group) => {
      if (!group?.lastWorkoutId || isStartingRef.current) {
        return;
      }

      isStartingRef.current = true;
      setIsStarting(true);

      try {
        const workout = await programService.copyWorkoutToStandaloneDate(db, {
          workoutId: group.lastWorkoutId,
          date: new Date(),
          startedFrom: STARTED_FROM.RECENT,
        });

        // The card points to the copy from now on. Awaited - it only writes on the
        // phone - so the app closing right after does not lose it.
        await splitService.noteSplitSessionStarted(db, {
          userId,
          entry: group.entry ?? null,
          workoutId: workout?.workout_id ?? null,
          sourceWorkoutId: group.lastWorkoutId,
        });

        if (!workout?.workout_id) {
          throw new Error(t("home.quickStart.startFailedBody"));
        }

        navigation.navigate("WorkoutPage", {
          workout_id: workout.workout_id,
          workout_label: workout.workout_label ?? workout.label ?? null,
          workout_type: workout.workout_type ?? null,
          day: workout.day,
          date: workout.date,
          program_id: workout.program_id,
        });
      } catch (error) {
        console.error("Failed to start the workout:", error);
        Alert.alert(
          t("home.quickStart.startFailedTitle"),
          error instanceof Error ? error.message : t("home.quickStart.startFailedBody")
        );
      } finally {
        isStartingRef.current = false;
        setIsStarting(false);
      }
    },
    [db, navigation, t, userId]
  );

  return { isStarting, start };
}
