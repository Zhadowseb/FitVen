import { createContext, useContext, useMemo } from "react";
import { StyleSheet } from "react-native";

import { withRoomForBar } from "@utils/workoutPlayerBar";

// How much of the bottom of a screen the floating bar for the workout in
// progress covers (Resources/Components/WorkoutPlayerBar): its height and the
// air round it, or 0 while no bar is showing. The tabs are not in it - the
// screens stop above those.
//
// The bar lies over the screens, so a page adds this much after its last item,
// and lifts by it whatever it has pinned to the bottom. A page's scroller gets
// it by being a PageScrollView or a PageFlatList.
export const WorkoutBarInsetContext = createContext(0);

export function useWorkoutBarInset() {
  return useContext(WorkoutBarInsetContext);
}

/** `style` with the bar's room added to its bottom padding. */
export function useRoomForWorkoutBar(style) {
  const inset = useWorkoutBarInset();

  return useMemo(
    () => (inset > 0 ? withRoomForBar(StyleSheet.flatten(style), inset) : style),
    [style, inset]
  );
}
