import { createContext, useContext } from "react";

/**
 * The workout in progress, for Home's start card: null without one, else
 * { isPaused, params }, where `params` is what opens it on WorkoutPage. The bar over
 * the menu (ThemedBottomNavigation) reads that workout and App.js keeps it here; nothing
 * else may, or the two could disagree.
 */
export const RunningWorkoutContext = createContext(null);

export function useRunningWorkout() {
  return useContext(RunningWorkoutContext);
}
