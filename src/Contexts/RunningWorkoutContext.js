import { createContext, useContext } from "react";

/**
 * The workout in progress, for Home's start card: null without one, else
 * { isPaused, params }, where `params` is what opens it on WorkoutPage. The bar over
 * the menu asks for that workout and is to fill this in; nothing else may, or the
 * two could disagree. Until it does, the card is the one that starts a workout.
 */
export const RunningWorkoutContext = createContext(null);

export function useRunningWorkout() {
  return useContext(RunningWorkoutContext);
}
