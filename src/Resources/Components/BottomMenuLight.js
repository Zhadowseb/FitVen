import { memo, useId } from "react";
import { StyleSheet, View, useColorScheme } from "react-native";
import { Defs, LinearGradient, RadialGradient, Rect, Stop } from "react-native-svg";

import PassThroughSvg from "./PassThroughSvg";

const GLOW_WIDTH = 120;
const GLOW_HEIGHT = 42;
const LINE_WIDTH = 100;
const LINE_HEIGHT = 1.5;

// How strong the light is, from the line and outwards: [offset, opacity]. A
// little weaker on the light bar, where the same light reads as a stain.
const GLOW_STOPS = {
  dark: [[0, 0.42], [0.43, 0.18], [0.72, 0.05], [1, 0]],
  light: [[0, 0.34], [0.43, 0.15], [0.72, 0.045], [1, 0]],
};
const LINE_STOPS = [[0, 0], [0.35, 1], [0.65, 1], [1, 0]];

function stops(color, list) {
  return list.map(([offset, opacity]) => (
    <Stop key={offset} offset={offset} stopColor={color} stopOpacity={opacity} />
  ));
}

/**
 * The light over the selected tab in the bottom menu: a thin line along the
 * menu's top edge, fading out at both ends, and a soft glow falling from it.
 *
 * Drawn once for the whole menu and placed before the tabs, so the glow lies
 * behind the icons next to it and behind the plus. `slot` is the selected
 * tab's place in a row of `slotCount` equally wide ones, padded by `inset` at
 * each side; with no slot (Profile) there is no light.
 *
 * A still drawing, with no blur, no shadow and nothing that moves: memoised,
 * because the menu renders every second while a workout runs. That is also why
 * the colours are props: `Colors` is changed in place when the accent changes,
 * and a memoised component that read it itself would keep the old one.
 */
function BottomMenuLight({ slot, slotCount, inset, color, lineColor }) {
  const colorScheme = useColorScheme();
  const id = useId().replace(/:/g, "");

  if (slot < 0) {
    return null;
  }

  return (
    <View pointerEvents="none" style={[styles.row, { paddingHorizontal: inset }]}>
      <View style={{ flex: slot }} />
      <View style={styles.slot}>
        <PassThroughSvg
          width={GLOW_WIDTH}
          height={GLOW_HEIGHT}
          viewBox={`0 0 ${GLOW_WIDTH} ${GLOW_HEIGHT}`}
        >
          <Defs>
            <RadialGradient
              id={`${id}glow`}
              cx={GLOW_WIDTH / 2}
              cy={0}
              rx={GLOW_WIDTH / 2}
              ry={GLOW_HEIGHT}
              gradientUnits="userSpaceOnUse"
            >
              {stops(color, colorScheme === "dark" ? GLOW_STOPS.dark : GLOW_STOPS.light)}
            </RadialGradient>
            <LinearGradient id={`${id}line`} x1="0" y1="0" x2="1" y2="0">
              {stops(lineColor, LINE_STOPS)}
            </LinearGradient>
          </Defs>
          <Rect width={GLOW_WIDTH} height={GLOW_HEIGHT} fill={`url(#${id}glow)`} />
          <Rect
            x={(GLOW_WIDTH - LINE_WIDTH) / 2}
            width={LINE_WIDTH}
            height={LINE_HEIGHT}
            fill={`url(#${id}line)`}
          />
        </PassThroughSvg>
      </View>
      <View style={{ flex: slotCount - 1 - slot }} />
    </View>
  );
}

export default memo(BottomMenuLight);

const styles = StyleSheet.create({
  // One up, onto the menu's own top border.
  row: {
    position: "absolute",
    top: -1,
    left: 0,
    right: 0,
    height: GLOW_HEIGHT,
    flexDirection: "row",
  },
  // The light is wider than a tab and hangs out evenly on both sides.
  slot: {
    flex: 1,
    alignItems: "center",
  },
});
