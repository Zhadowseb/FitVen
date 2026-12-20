import { useCallback, useEffect, useRef, useState } from "react";

import { treadmillService, walkTrackerService, workoutPlayerService } from "../../../Services";
import { subscribeLockScreenEdits, subscribeWorkoutDataChanges } from "../../../Utils/workoutDataEvents";

/**
 * Where in `workout` you are (workoutPlayerService.getWorkoutPosition), read
 * when the workout changes and again when something in it moves: a set ticked
 * off here or on the lock screen, a treadmill step, a walk's distance. Not on
 * the bar's 1 s clock tick, which would read the sets every second.
 */
export default function useWorkoutPosition(db, workout) {
  const workoutId = workout?.workout_id ?? null;
  const workoutType = workout?.workout_type ?? null;
  const [position, setPosition] = useState(null);
  const readRef = useRef(0);

  const read = useCallback(async () => {
    const id = ++readRef.current;

    if (!workoutId) {
      setPosition(null);
      return;
    }

    try {
      const next = await workoutPlayerService.getWorkoutPosition(db, {
        workout_id: workoutId,
        workout_type: workoutType,
      });

      // A slower read for an older moment does not overwrite a newer one.
      if (id === readRef.current) {
        setPosition(next);
      }
    } catch (error) {
      console.error("Failed to read where the workout is:", error);
    }
  }, [db, workoutId, workoutType]);

  useEffect(() => {
    void read();
  }, [read]);

  useEffect(() => {
    if (!workoutId) {
      return undefined;
    }

    const unsubscribers = [
      subscribeWorkoutDataChanges(() => void read()),
      subscribeLockScreenEdits(() => void read()),
      treadmillService.subscribeSessions(() => void read()),
      walkTrackerService.subscribeWalkTracker(() => void read()),
    ];

    return () => unsubscribers.forEach((unsubscribe) => unsubscribe?.());
  }, [read, workoutId]);

  return position;
}
