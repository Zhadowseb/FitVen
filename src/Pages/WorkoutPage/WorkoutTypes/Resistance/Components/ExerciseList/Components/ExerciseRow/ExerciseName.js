import { Platform, StyleSheet, TouchableOpacity, useWindowDimensions } from "react-native";

import { ThemedTitle } from "@resources/ThemedComponents";
import { limitedText } from "@utils/limitedText";

import { NAME_MAX_SCALE, nameRow, openNameRow } from "./exerciseNameRule";
import styles from "./ExerciseNameStyle";

/**
 * The exercise's name on its card, and a tap on it folds the card out and in.
 *
 * Folded it is one line, "…" when it is longer. Open it is never cut: it takes
 * the lines it needs, and the header grows when they are more than it has room
 * for. The left edge and the text size are the same in both.
 */
export default function ExerciseName({
  name,
  // How far the sets are, for a screen reader: the open card shows no dots.
  status = "",
  color,
  isStruck = false,
  isOpen,
  disabled = false,
  onFold,
}) {
  const { fontScale } = useWindowDimensions();
  const textStyle = StyleSheet.flatten([
    styles.name,
    isOpen ? styles.nameOpen : null,
    { color, textDecorationLine: isStruck ? "line-through" : "none" },
  ]);
  // Its lines stop growing with its letters, as nameRow and openNameRow count on.
  const limited = limitedText({ style: textStyle, limit: NAME_MAX_SCALE, fontScale, os: Platform.OS });

  return (
    <TouchableOpacity
      activeOpacity={0.88}
      accessibilityRole="button"
      // All of the name, also when the line is cut.
      accessibilityLabel={status ? `${name}, ${status}` : name}
      accessibilityState={{ expanded: isOpen, disabled }}
      disabled={disabled}
      onPress={onFold}
      // Up to the card's edge. The open one reaches it by itself.
      hitSlop={isOpen ? undefined : { top: 12 }}
      style={[
        styles.touch,
        isOpen ? styles.touchOpen : null,
        isOpen ? openNameRow(fontScale) : nameRow(fontScale),
      ]}
    >
      <ThemedTitle
        type="h3"
        style={textStyle}
        maxFontSizeMultiplier={NAME_MAX_SCALE}
        {...limited}
        numberOfLines={isOpen ? undefined : 1}
        ellipsizeMode="tail"
      >
        {name}
      </ThemedTitle>
    </TouchableOpacity>
  );
}
