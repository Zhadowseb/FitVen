import { useEffect } from "react";
import {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { turnAt } from "@utils/homeEditing";

const LAP_MS = 60 * 60 * 1000;

/** Milliseconds, for as long as it is on: one clock on the UI thread for all the cards. */
export default function useWobbleClock(on) {
  const clock = useSharedValue(0);

  useEffect(() => {
    if (!on) {
      return undefined;
    }

    clock.value = 0;
    clock.value = withRepeat(withTiming(LAP_MS, { duration: LAP_MS, easing: Easing.linear }), -1);

    return () => cancelAnimation(clock);
  }, [clock, on]);

  return clock;
}

/** How a card is turned right now. Only the turning changes, never where it stands. */
export function useTurn(clock, { swing, period, phase }, on) {
  return useAnimatedStyle(
    () => ({
      transform: [{ rotate: `${on ? turnAt(clock.value, { swing, period, phase }) : 0}deg` }],
    }),
    [on, period, phase, swing]
  );
}
