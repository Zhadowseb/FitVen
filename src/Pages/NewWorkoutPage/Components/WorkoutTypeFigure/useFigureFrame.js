import { useCallback, useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { useFocusEffect } from "@react-navigation/native";

import { FRAME_COUNT, LOOP_MS } from "../../../../Utils/workoutTypeFigures";

// The frame every figure on the page is on. One timer for all of them, running
// only while the page is in front and the system does not ask for less motion;
// otherwise the figures stand still on their first frame.
export default function useFigureFrame() {
  const [frame, setFrame] = useState(0);
  const [focused, setFocused] = useState(false);
  // Until the system has said what it prefers, nothing moves.
  const [reduceMotion, setReduceMotion] = useState(true);

  useEffect(() => {
    let isActive = true;

    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => isActive && setReduceMotion(Boolean(enabled)))
      .catch(() => isActive && setReduceMotion(false));

    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", (enabled) =>
      setReduceMotion(Boolean(enabled))
    );

    return () => {
      isActive = false;
      subscription?.remove?.();
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);

      return () => setFocused(false);
    }, [])
  );

  useEffect(() => {
    if (!focused || reduceMotion) {
      setFrame(0);
      return undefined;
    }

    const interval = setInterval(
      () => setFrame((current) => (current + 1) % FRAME_COUNT),
      LOOP_MS / FRAME_COUNT
    );

    return () => clearInterval(interval);
  }, [focused, reduceMotion]);

  return frame;
}
