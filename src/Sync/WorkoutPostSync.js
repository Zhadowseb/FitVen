import { AppState } from "react-native";
import { useEffect } from "react";
import { useSQLiteContext } from "expo-sqlite";

import { useAuth } from "@contexts/AuthContext";
import { workoutService } from "@services";

// A workout post is kept on the phone until it is out. This goes on with the
// ones that wait, on launch and on every return to the foreground: closing the
// app, or losing the network, only pauses them.
//
// Mounted per account (App.js keys the database on it), so what waits is only
// ever sent by the account that made it. Every post takes its turn in the
// shared sync queue; the service sees to that.
export default function WorkoutPostSync() {
  const db = useSQLiteContext();
  const { isAuthenticated, isAuthLoading } = useAuth();

  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) {
      return undefined;
    }

    void workoutService.resumeBackgroundWorkoutPosts(db);

    const subscription = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        void workoutService.resumeBackgroundWorkoutPosts(db);
      }
    });

    return () => {
      subscription.remove();
      workoutService.pauseBackgroundWorkoutPosts(db);
    };
  }, [db, isAuthenticated, isAuthLoading]);

  return null;
}
