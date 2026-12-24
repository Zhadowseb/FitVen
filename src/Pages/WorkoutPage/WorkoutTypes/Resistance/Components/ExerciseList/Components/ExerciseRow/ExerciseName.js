import { useEffect, useState } from "react";
import { TouchableOpacity, View, useWindowDimensions } from "react-native";

import { ThemedText, ThemedTitle } from "@resources/ThemedComponents";
import { useTranslation } from "@localization";

import { cutName, cutTouchArea, nameLetters, nameRow } from "./exerciseNameRule";
import styles from "./ExerciseNameStyle";

/**
 * The exercise's name on its card. One line, "…" when it is longer, and a tap
 * on it folds the card out and in.
 *
 * In the open card the "…" is a button of its own, in the accent colour, that
 * writes the name out on the lines it takes; a tap on the name then puts it
 * back on one. Folding the card does too.
 *
 * A Text that cuts itself off neither says where nor lets its "…" have a
 * colour, the same way on both platforms, so the name is measured out of sight:
 * once in the width it has, and, when that takes a second line, letter by
 * letter. Until that is known, and if it never is, Text cuts the line itself
 * and the "…" is at its end.
 */
export default function ExerciseName({
  name,
  color,
  cutColor,
  isStruck = false,
  isOpen,
  disabled = false,
  onFold,
  // Every press goes through the card, which drops the one that ends a drag.
  onPress,
}) {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const [isCut, setIsCut] = useState(false);
  const [isFull, setIsFull] = useState(false);
  const [letters, setLetters] = useState(null);
  const row = nameRow(fontScale);
  const showsFull = isOpen && isCut && isFull;
  const showsCut = isOpen && isCut && !isFull;
  const cut =
    showsCut && letters?.name === name && letters.fontScale === fontScale
      ? cutName(name, letters.widths, width, fontScale)
      : null;

  useEffect(() => {
    setIsFull(false);
  }, [isOpen, name]);

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.88}
        accessibilityRole="button"
        // All of it, also when the line is cut.
        accessibilityLabel={name}
        accessibilityState={{ expanded: isOpen, disabled }}
        accessibilityHint={showsFull ? t("workout.exercise.shortenName") : undefined}
        disabled={disabled}
        onPress={showsFull ? () => onPress(() => setIsFull(false)) : onFold}
        // Up to the card's edge.
        hitSlop={{ top: 12 }}
        style={[styles.touch, { minHeight: row.height, paddingTop: row.paddingTop }]}
      >
        <View>
          <ThemedTitle
            type="h3"
            style={[
              styles.name,
              { color, textDecorationLine: isStruck ? "line-through" : "none" },
            ]}
            numberOfLines={showsFull ? undefined : 1}
            ellipsizeMode="tail"
          >
            {cut ? cut.start : name}
            {cut ? (
              <ThemedText style={styles.name} setColor={cutColor}>
                …
              </ThemedText>
            ) : null}
          </ThemedTitle>

          {isOpen && (
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
              onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
              style={styles.measure}
            >
              <ThemedTitle
                type="h3"
                style={styles.name}
                // Counted, not worked out from its height: large text does not
                // grow by the same factor on every phone.
                onTextLayout={(event) => setIsCut(event.nativeEvent.lines.length > 1)}
              >
                {name}
              </ThemedTitle>
              {isCut && (
                <ThemedTitle
                  type="h3"
                  style={[styles.name, styles.letters]}
                  onTextLayout={(event) =>
                    setLetters({
                      name,
                      fontScale,
                      widths: event.nativeEvent.lines.map((line) => line.width),
                    })
                  }
                >
                  {/* A line each, the "…" last; a space alone on a line is
                      nothing wide, so it is one that does not break. */}
                  {[...nameLetters(name), "…"].join("\n").replace(/ /g, "\u00a0")}
                </ThemedTitle>
              )}
            </View>
          )}
        </View>
      </TouchableOpacity>

      {showsCut && width > 0 && (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("workout.exercise.showFullName")}
          onPress={() => onPress(() => setIsFull(true))}
          style={[styles.cutTouch, cutTouchArea(cut, width), { height: row.height + 12 }]}
        />
      )}
    </>
  );
}
