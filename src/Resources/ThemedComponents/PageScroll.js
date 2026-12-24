import { FlatList, ScrollView } from "react-native";

import { useRoomForWorkoutBar } from "@contexts/WorkoutBarInsetContext";

// The scroller that is a page: a ScrollView or a FlatList whose last item can
// scroll clear of the floating bar for the workout in progress. Without a
// workout it is the plain one. Not for a scroller inside a sheet or a dialog,
// which lies over the bar, nor for a sideways one.

export function PageScrollView({ contentContainerStyle, ...props }) {
  return <ScrollView {...props} contentContainerStyle={useRoomForWorkoutBar(contentContainerStyle)} />;
}

export function PageFlatList({ contentContainerStyle, ...props }) {
  return <FlatList {...props} contentContainerStyle={useRoomForWorkoutBar(contentContainerStyle)} />;
}
