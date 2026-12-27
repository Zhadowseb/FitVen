import { Pressable, View, useColorScheme } from "react-native";
import { Line } from "react-native-svg";
import { useTranslation } from "@localization";

import styles from "./ChosenFrameStyle";
import PassThroughSvg from "@resources/Components/PassThroughSvg";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import { frameOf, isWide, nextSize } from "@utils/homeEditing";
import { sizeOf } from "@utils/homeWidgets";

const THICK = 2.5;
const DASH = 15;

// A whole number of dashes with half a one at each end, so the corners always meet.
function Dashes({ x1, y1, x2, y2, color }) {
  const length = Math.abs(x2 - x1) + Math.abs(y2 - y1);
  const tile = length / Math.max(1, Math.round(length / DASH));

  return (
    <Line
      x1={x1}
      y1={y1}
      x2={x2}
      y2={y2}
      stroke={color}
      strokeWidth={THICK}
      strokeDasharray={[tile * 0.6, tile * 0.4]}
      strokeDashoffset={tile * 0.3}
    />
  );
}

/** What is behind the chosen card: it lies on top of the others. */
export function ChosenField({ rect, pageWidth }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const shadow = withAlpha(theme.ink, colorScheme === "dark" ? 0.6 : 0.2);

  return (
    <View
      pointerEvents="none"
      style={[
        styles.frame,
        frameOf(rect, pageWidth),
        { backgroundColor: theme.cardBackground, boxShadow: `0px 18px 44px ${shadow}` },
      ]}
    />
  );
}

/**
 * The lines around the chosen card, and the size it has with a handle to change it when
 * there is more than one: a tap gives the next size. Nothing says that a card can be
 * dragged before it can be.
 */
export default function ChosenFrame({ item, rect, pageWidth, onResize }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const frame = frameOf(rect, pageWidth);
  const { width, height } = frame;
  const isHalf = !isWide(rect.w, pageWidth);
  const edge = THICK / 2;
  const size = nextSize(item) === null ? null : t(`home.widgets.edit.sizes.${sizeOf(item).key}`);

  return (
    <>
      <View pointerEvents="none" style={[styles.frame, frame]}>
        <PassThroughSvg width={width} height={height}>
          <Dashes x1={0} y1={edge} x2={width} y2={edge} color={theme.primary} />
          <Dashes x1={0} y1={height - edge} x2={width} y2={height - edge} color={theme.primary} />
          {isHalf ? <Dashes x1={edge} y1={0} x2={edge} y2={height} color={theme.primary} /> : null}
          {isHalf ? (
            <Dashes x1={width - edge} y1={0} x2={width - edge} y2={height} color={theme.primary} />
          ) : null}
        </PassThroughSvg>
      </View>
      {size ? (
        <>
          <View pointerEvents="none" style={[styles.size, { backgroundColor: theme.cardBackground }]}>
            <ThemedText
              style={styles.sizeText}
              setColor={theme.primaryText}
              numberOfLines={1}
              maxFontSizeMultiplier={1.15}
            >
              {size}
            </ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("home.widgets.edit.size")}
            accessibilityValue={{ text: size }}
            onPress={() => onResize(item.id)}
            style={[styles.handle, isHalf ? styles.handleHalf : styles.handleWide]}
          >
            <View
              style={[
                styles.grip,
                { backgroundColor: theme.primary, boxShadow: `0px 0px 0px 3px ${theme.background}` },
              ]}
            />
          </Pressable>
        </>
      ) : null}
    </>
  );
}
