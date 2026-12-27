import { useEffect, useRef } from "react";

import { TAP } from "@utils/calmTap";
import { HOLD_MS } from "@utils/homeEditing";

/**
 * A finger resting on a card. Listens to the touch itself: a card has buttons of its own,
 * and the one under the finger would otherwise keep the hold to itself. A finger that
 * moves, or a page that scrolls, is not a hold.
 */
export default function useHold({ onHold, onRelease }) {
  const touch = useRef({ timer: null, at: null, isHeld: false }).current;
  const latest = useRef(null);

  latest.current = { onHold, onRelease };

  useEffect(() => () => clearTimeout(touch.timer), [touch]);

  const stop = () => {
    clearTimeout(touch.timer);
    touch.timer = null;

    if (touch.isHeld) {
      touch.isHeld = false;
      latest.current.onRelease?.();
    }
  };

  return {
    onTouchStart: ({ nativeEvent }) => {
      stop();

      if (!latest.current.onHold || nativeEvent.touches?.length > 1) {
        return;
      }

      touch.at = { x: nativeEvent.pageX, y: nativeEvent.pageY };
      touch.timer = setTimeout(() => {
        touch.isHeld = true;
        latest.current.onHold?.();
      }, HOLD_MS);
    },
    onTouchMove: ({ nativeEvent }) => {
      if (
        !touch.isHeld &&
        touch.timer !== null &&
        Math.hypot(nativeEvent.pageX - touch.at.x, nativeEvent.pageY - touch.at.y) > TAP.slop
      ) {
        stop();
      }
    },
    onTouchEnd: stop,
    onTouchCancel: stop,
  };
}
