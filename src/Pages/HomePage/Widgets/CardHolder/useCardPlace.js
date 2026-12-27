import { useLayoutEffect } from "react";
import {
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

import { SLIDE, SPRING } from "../Editing/moves";

/**
 * Where a card stands. React says it (`rect`), and while a finger drags a card the UI
 * thread does (`drag`, useCardDrag): the held one is under the finger, the others spring
 * out of its way. After the drop React says the same place, so nothing jumps.
 * `slides` is while Home is edited: then a new place is a movement.
 * -> { place, layer }: styles, and `y` as it is right now.
 */
export default function useCardPlace({ rect, drag, slides, front }) {
  const { id } = rect;
  // Only the shared values go to the UI thread, never the whole of `drag`.
  const v = drag?.v;
  const x = useSharedValue(rect.x);
  const y = useSharedValue(rect.y);
  // Where it is on its way to.
  const goal = useSharedValue({ x: rect.x, y: rect.y });

  useLayoutEffect(() => {
    if (goal.value.x === rect.x && goal.value.y === rect.y) {
      return;
    }

    goal.value = { x: rect.x, y: rect.y };
    x.value = slides ? withTiming(rect.x, SLIDE) : rect.x;
    y.value = slides ? withTiming(rect.y, SLIDE) : rect.y;
    // Only a new place is a reason to move.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rect.x, rect.y]);

  useAnimatedReaction(
    () => {
      if (!v) {
        return null;
      }

      if (v.moved.value && v.id.value === id) {
        return { x: v.x.value, y: v.y.value, isHeld: true };
      }

      const place = v.places.value?.[id];

      return place ? { x: place.x, y: place.y, isHeld: false } : null;
    },
    (now, was) => {
      if (!now) {
        return;
      }

      if (now.isHeld) {
        goal.value = { x: now.x, y: now.y };
        x.value = now.x;
        y.value = now.y;
      } else if (was?.isHeld || goal.value.x !== now.x || goal.value.y !== now.y) {
        goal.value = { x: now.x, y: now.y };
        x.value = withSpring(now.x, SPRING);
        y.value = withSpring(now.y, SPRING);
      }
    },
    [id, v]
  );

  const place = useAnimatedStyle(() => ({
    transform: [{ translateX: x.value }, { translateY: y.value }],
  }));
  const layer = useAnimatedStyle(
    () => ({ zIndex: v && v.moved.value && v.id.value === id ? 5 : front }),
    [front, id, v]
  );

  return { place, layer, y };
}
