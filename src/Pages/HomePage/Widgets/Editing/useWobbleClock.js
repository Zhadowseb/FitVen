import { useEffect } from "react";
import {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";

import { WOBBLE, turnAt } from "@utils/homeEditing";

const LAP_MS = 60 * 60 * 1000;
// Points outside the screen where a card has stopped.
const OUTSIDE = 60;
const STILL = { transform: [{ rotate: "0deg" }] };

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

/**
 * How a card is turned right now. Only the turning changes, never where it stands. A card
 * well outside the screen stands still. `y` is where it stands, `h` how high it is.
 */
export function useTurn(clock, { swing, period, phase }, { on, drag, y, h }) {
  const v = drag?.v;

  return useAnimatedStyle(() => {
    if (!on || !v || (WOBBLE.restWhileDragging && v.moved.value)) {
      return STILL;
    }

    const top = y.value + v.top.value - v.scrollY.value;

    if (top > v.height.value + OUTSIDE || top + h < -OUTSIDE) {
      return STILL;
    }

    return { transform: [{ rotate: `${turnAt(clock.value, { swing, period, phase })}deg` }] };
  }, [h, on, period, phase, swing, v]);
}
