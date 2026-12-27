import { Pressable } from "react-native";

import styles from "./CalendarMonthListStyle";
import CalendarDayFace from "@resources/Components/CalendarDayFace/CalendarDayFace";

/** One day that can be opened. How it looks is CalendarDayFace's. */
export default function CalendarDayCell({
  day,
  palette,
  cellHeight,
  accessibilityLabel,
  onPress,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => onPress(day)}
      onLongPress={() => onPress(day)}
      style={styles.daySlot}
    >
      <CalendarDayFace day={day} palette={palette} cellHeight={cellHeight} />
    </Pressable>
  );
}
