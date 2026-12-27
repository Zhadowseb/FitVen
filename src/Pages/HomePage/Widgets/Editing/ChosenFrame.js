import { View, useColorScheme } from "react-native";
import { Line } from "react-native-svg";

import styles from "./ChosenFrameStyle";
import PassThroughSvg from "@resources/Components/PassThroughSvg";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { frameOf, isWide } from "@utils/homeEditing";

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

/** The lines around the chosen card. */
export default function ChosenFrame({ rect, pageWidth }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const frame = frameOf(rect, pageWidth);
  const { width, height } = frame;
  const edge = THICK / 2;

  return (
    <View pointerEvents="none" style={[styles.frame, frame]}>
      <PassThroughSvg width={width} height={height}>
        <Dashes x1={0} y1={edge} x2={width} y2={edge} color={theme.primary} />
        <Dashes x1={0} y1={height - edge} x2={width} y2={height - edge} color={theme.primary} />
        {isWide(rect.w, pageWidth) ? null : (
          <>
            <Dashes x1={edge} y1={0} x2={edge} y2={height} color={theme.primary} />
            <Dashes x1={width - edge} y1={0} x2={width - edge} y2={height} color={theme.primary} />
          </>
        )}
      </PassThroughSvg>
    </View>
  );
}
