import { AppState } from "react-native";
import { useEffect, useRef } from "react";
import { useSQLiteContext } from "expo-sqlite";

import { useAuth } from "../Contexts/AuthContext";
import { programService } from "../Services";
import { enqueueSync } from "./syncQueue";

export default function WorkoutTypeInstanceSync() {
  const db = useSQLiteContext();
  const { isAuthenticated, isAuthLoading } = useAuth();
  const isSyncingRef = useRef(false);

  const runSync = async () => {
    if (isAuthLoading || !isAuthenticated || isSyncingRef.current) {
      return;
    }

    isSyncingRef.current = true;

    try {
      try {
        await enqueueSync(() =>
          programService.syncWorkoutTypeInstancesWithCloud(db)
        );
      } catch (error) {
        console.error("Workout type instance cloud sync failed:", error);
      }

      // The pull above brings the workout rows only. A strength workout that
      // came down without its exercises and sets gets them here, or a phone
      // that only looks never has them. Run even when the pull failed: the
      // workouts an earlier pull brought may still be empty.
      try {
        await enqueueSync(() =>
          programService.pullMissingStrengthDataFromCloud(db)
        );
      } catch (error) {
        console.warn(
          "Pulling the exercises of downloaded strength workouts failed:",
          error
        );
      }
    } finally {
      isSyncingRef.current = false;
    }
  };

  useEffect(() => {
    runSync();
  }, [db, isAuthenticated, isAuthLoading]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "active") {
        runSync();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [db, isAuthenticated, isAuthLoading]);

  return null;
}
