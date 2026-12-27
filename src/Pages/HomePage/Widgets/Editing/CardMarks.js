import { useMemo } from "react";
import { View, useColorScheme } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated, { useAnimatedStyle, withTiming } from "react-native-reanimated";
import { useTranslation } from "@localization";

import styles from "./CardMarksStyle";
import MarkButton from "./MarkButton";
import { CardGear } from "../CardSettings";
import { Colors } from "@resources/GlobalStyling/colors";
import Close from "@resources/Icons/UI-icons/Close";
import { ThemedText } from "@resources/ThemedComponents";
import { cardName } from "@utils/homeCardTexts";
import { MARKS_ROOM, hasGear, isWide, nextSize } from "@utils/homeEditing";
import { sizeOf } from "@utils/homeWidgets";

const QUICKLY = { duration: 120 };

/**
 * A card's remove button, its gear when it has looks to choose from, and on the chosen one
 * its size, with a handle when there is more than one. They lie over every card, the chosen
 * one and its shadow too, in a layer that is larger than the card: on Android a button
 * outside the layer it is in cannot be tapped. What is seen rocks with the card; the fields
 * for the finger, 44 x 44, do not. No two fields meet, also on a narrow phone.
 *
 * `place` and `turn` are the card's own, so the marks stay on it.
 */
export default function CardMarks({ item, rect, pageWidth, editing, drag, place, turn }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { id, w, h } = rect;
  const isHalf = !isWide(w, pageWidth);
  const name = cardName(item.kind, t);
  const gear = hasGear(item.kind);
  const ring = { boxShadow: `0px 0px 0px 2.5px ${theme.background}` };
  const size =
    editing.chosen === id && !editing.isHeld && nextSize(item) !== null
      ? t(`home.widgets.edit.sizes.${sizeOf(item).key}`)
      : null;
  const { v } = drag;
  const handle = useMemo(() => drag.handleGesture(), [drag]);
  // While a card is dragged only its own remove button is left.
  const cross = useAnimatedStyle(
    () => ({
      opacity: withTiming(v.moved.value && v.id.value !== id ? 0 : 1, QUICKLY),
    }),
    [id, v]
  );
  const rest = useAnimatedStyle(
    () => ({ opacity: withTiming(v.moved.value && v.id.value !== null ? 0 : 1, QUICKLY) }),
    [v]
  );

  return (
    <Animated.View
      collapsable={false}
      pointerEvents="box-none"
      style={[styles.layer, { width: w + 2 * MARKS_ROOM, height: h + 2 * MARKS_ROOM }, place]}
    >
      <View collapsable={false} pointerEvents="box-none" style={styles.card}>
        <Animated.View pointerEvents="none" style={[styles.seen, turn]}>
          <Animated.View
            style={[styles.remove, ring, { backgroundColor: theme.danger }, cross]}
          >
            <Close width={14} height={14} color={Colors.dark.title} thickness={3.4} />
          </Animated.View>
          {gear ? (
            <Animated.View style={[styles.gear, ring, rest]}>
              <CardGear />
            </Animated.View>
          ) : null}
        </Animated.View>
        {size ? (
          <>
            <Animated.View
              pointerEvents="none"
              style={[styles.size, { backgroundColor: theme.cardBackground }, rest]}
            >
              <ThemedText
                style={styles.sizeText}
                setColor={theme.primaryText}
                numberOfLines={1}
                maxFontSizeMultiplier={1.15}
              >
                {size}
              </ThemedText>
            </Animated.View>
            <GestureDetector gesture={handle}>
              <View
                collapsable={false}
                accessible
                accessibilityRole="button"
                accessibilityLabel={t("home.widgets.edit.size")}
                accessibilityValue={{ text: size }}
                accessibilityActions={ACTIVATE}
                onAccessibilityAction={() => editing.resize(id)}
                onAccessibilityTap={() => editing.resize(id)}
                style={[styles.handle, isHalf ? styles.handleHalf : styles.handleWide]}
              >
                <Animated.View
                  style={[
                    styles.grip,
                    {
                      backgroundColor: theme.primary,
                      boxShadow: `0px 0px 0px 3px ${theme.background}`,
                    },
                    rest,
                  ]}
                />
              </View>
            </GestureDetector>
          </>
        ) : null}
        {gear ? (
          <MarkButton
            label={t("smallCards.settings.open", { title: name })}
            onPress={() => editing.openSettings(id)}
            style={[styles.field, styles.low]}
          />
        ) : null}
        <MarkButton
          label={t("home.widgets.edit.remove", { name })}
          onPress={() => editing.remove(id)}
          style={[styles.field, styles.high]}
        />
      </View>
    </Animated.View>
  );
}

const ACTIVATE = [{ name: "activate" }];
