import { useCallback, useMemo, useRef } from "react";
import { Gesture } from "react-native-gesture-handler";
import {
  runOnJS,
  runOnUI,
  scrollTo,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useFrameCallback,
  useSharedValue,
} from "react-native-reanimated";

import { edgePush, keepInside, settle, stepFor, whileDragging } from "@utils/homeBoard";
import {
  EDGE_SPEED,
  HEADER_HEIGHT,
  HOLD_MS,
  MOVE_HOLD_MS,
  MOVE_SLOP,
  placesOf,
} from "@utils/homeEditing";
import { tick } from "@utils/tick";

// The tick when a card comes loose.
const LOOSE_MS = 12;

const REST = 0;
const DRAGS = 1;
const RESIZES = 2;

function find(rects, id) {
  "worklet";

  for (const rect of rects) {
    if (rect.id === id) {
      return rect;
    }
  }

  return null;
}

/**
 * The finger on Home's cards. While it is down everything happens on the UI thread: the
 * held card, who makes room, and the page scrolling near its edges. React hears about it
 * when a card is held, begins to move and is let go, and never in between
 * (`handlers.current`). So the layout is written once, and a drag that is interrupted by
 * a call, another app or a second finger never gets there: everybody goes back.
 *
 * No card changes its place in the tree when it is lifted. Where each one stands is its
 * own shared values (CardHolder), which follow `places` while a finger is down.
 */
export default function useCardDrag() {
  const scrollRef = useAnimatedRef();
  const handlers = useRef({});
  const v = {
    isOn: useSharedValue(false),
    active: useSharedValue(REST),
    id: useSharedValue(null),
    // The finger has moved, so it is a drag and not a tap.
    moved: useSharedValue(false),
    // Where everybody stands now, and where they stood when the drag began.
    rects: useSharedValue([]),
    base: useSharedValue([]),
    from: useSharedValue(null),
    // The same as `rects`, by id, for the cards to follow.
    places: useSharedValue(null),
    // The held card.
    x: useSharedValue(0),
    y: useSharedValue(0),
    finger: useSharedValue({ x: 0, y: 0, scroll: 0, inView: 0 }),
    now: useSharedValue({ x: 0, y: 0 }),
    room: useSharedValue({ width: 0, snap: true }),
    size: useSharedValue({ index: 0, count: 0, at: 0 }),
    scrollY: useSharedValue(0),
    // Of the page: what is seen of it, all of it, and where the cards begin.
    height: useSharedValue(0),
    content: useSharedValue(0),
    // What the floating bar of a workout in progress covers of the bottom.
    lift: useSharedValue(0),
    top: useSharedValue(0),
  };
  const values = useRef(v).current;

  const made = useRef(null);

  if (made.current === null) {
    const tell = (name, ...what) => handlers.current[name]?.(...what);
    const comeLoose = (id) => {
      tick(LOOSE_MS);
      tell("lift", id);
    };

    const follow = () => {
      "worklet";
      const v = values;
      const held = find(v.rects.value, v.id.value);

      if (v.active.value !== DRAGS || !held) {
        return;
      }

      const { x, y, scroll } = v.finger.value;
      const dx = v.now.value.x - x;
      const dy = v.now.value.y - y + v.scrollY.value - scroll;

      if (!v.moved.value) {
        if (Math.abs(dx) + Math.abs(dy) < MOVE_SLOP) {
          return;
        }

        // From here, so the card does not jump the first few points.
        v.finger.value = {
          ...v.finger.value,
          x: v.now.value.x,
          y: v.now.value.y,
          scroll: v.scrollY.value,
          inView: v.finger.value.inView + v.now.value.y - y,
        };
        v.moved.value = true;
        v.places.value = placesOf(v.rects.value);
        runOnJS(tell)("lift", v.id.value);
        return;
      }

      const { width } = v.room.value;
      const from = v.from.value;
      const card = keepInside(
        { id: held.id, x: from.x + dx, y: from.y + dy, w: held.w, h: held.h },
        width,
        v.base.value
      );

      v.x.value = card.x;
      v.y.value = card.y;
      v.rects.value = whileDragging(v.base.value, card, from, v.rects.value, width);
      v.places.value = placesOf(v.rects.value);
    };

    const grab = (id, event) => {
      "worklet";
      const v = values;
      const rect = find(v.rects.value, id);

      if (!rect || v.active.value !== REST) {
        return;
      }

      v.id.value = id;
      v.from.value = rect;
      v.base.value = v.rects.value;
      v.x.value = rect.x;
      v.y.value = rect.y;
      v.moved.value = false;
      v.now.value = { x: event.absoluteX, y: event.absoluteY };
      v.finger.value = {
        x: event.absoluteX,
        y: event.absoluteY,
        scroll: v.scrollY.value,
        // Not absoluteY: where that is measured from is not the same on both phones.
        inView: v.top.value + rect.y + event.y - v.scrollY.value,
      };
      v.active.value = DRAGS;
    };

    const letGo = () => {
      "worklet";
      const v = values;
      const id = v.id.value;

      if (v.active.value !== DRAGS) {
        return;
      }

      v.active.value = REST;
      v.id.value = null;

      if (!v.moved.value) {
        runOnJS(tell)("release", id);
        return;
      }

      const { width, snap } = v.room.value;
      const rects = settle(v.rects.value, find(v.rects.value, id), width, snap);

      v.moved.value = false;
      v.rects.value = rects;
      v.places.value = placesOf(rects);
      runOnJS(tell)("drop", id, rects);
    };

    const giveUp = () => {
      "worklet";
      const v = values;
      const was = v.active.value;

      v.active.value = REST;

      if (was === DRAGS) {
        v.id.value = null;
        v.rects.value = v.base.value;

        if (v.moved.value) {
          v.places.value = placesOf(v.base.value);
        }

        v.moved.value = false;
        runOnJS(tell)("giveUp");
      } else if (was === RESIZES) {
        runOnJS(tell)("resized", false);
      }
    };

    const update = (event) => {
      "worklet";
      values.now.value = { x: event.absoluteX, y: event.absoluteY };
      follow();
    };
    const finish = (_event, success) => {
      "worklet";

      if (success) {
        letGo();
      } else {
        giveUp();
      }
    };

    made.current = {
      handlers,
      scrollRef,
      v: values,
      follow,

      /**
       * A finger on a card: resting on it starts the editing and holds the card in one
       * go. While Home is edited a shorter rest makes that card come loose. A finger that
       * moves first has the page instead, for as long as it is down, and one that is let go
       * at once is a tap. The three must stay the same objects for as long as the card is
       * there, or a finger that is down is lost.
       */
      gestureOf(id) {
        const hold = Gesture.Pan()
          .maxPointers(1)
          .shouldCancelWhenOutside(false)
          .activateAfterLongPress(HOLD_MS)
          .onTouchesDown((event, state) => {
            "worklet";

            if (event.numberOfTouches > 1 && values.active.value !== REST) {
              giveUp();
            } else if (values.isOn.value && values.active.value === REST) {
              state.fail();
            }
          })
          .onStart((event) => {
            "worklet";

            if (!values.isOn.value) {
              values.isOn.value = true;
              grab(id, event);
              runOnJS(tell)("hold", id);
            } else {
              // Two fingers have rested on a card each.
              giveUp();
            }
          })
          .onUpdate(update)
          .onEnd(finish);
        const move = Gesture.Pan()
          .maxPointers(1)
          .shouldCancelWhenOutside(false)
          .activateAfterLongPress(MOVE_HOLD_MS)
          .onTouchesDown((event, state) => {
            "worklet";

            // A second finger, on this card or on another than the one that is dragged.
            if (event.numberOfTouches > 1 || !values.isOn.value || values.active.value !== REST) {
              giveUp();
              state.fail();
            }
          })
          .onStart((event) => {
            "worklet";

            if (values.active.value === REST) {
              grab(id, event);
              runOnJS(comeLoose)(id);
            } else {
              // Two fingers have rested on a card each.
              giveUp();
            }
          })
          .onUpdate(update)
          .onEnd(finish);
        const tap = Gesture.Tap()
          // Longer than the rest, so there is no moment between them that is neither.
          .maxDuration(2 * MOVE_HOLD_MS)
          .maxDistance(MOVE_SLOP + 2)
          .onTouchesDown((event, state) => {
            "worklet";

            if (event.numberOfTouches > 1 || !values.isOn.value || values.active.value !== REST) {
              state.fail();
            }
          })
          .onEnd((_event, success) => {
            "worklet";

            if (success) {
              runOnJS(tell)("release", id);
            }
          });

        return Gesture.Race(hold, move, tap);
      },

      /** The handle under the chosen card: a drag goes through its sizes, a tap to the next. */
      handleGesture() {
        return Gesture.Pan()
          .maxPointers(1)
          .shouldCancelWhenOutside(false)
          .manualActivation(true)
          .onTouchesDown((event, state) => {
            "worklet";

            if (event.numberOfTouches > 1) {
              giveUp();
              state.fail();
            } else if (values.active.value === REST) {
              state.activate();
            }
          })
          .onStart((event) => {
            "worklet";
            values.finger.value = { ...values.finger.value, y: event.absoluteY };
            values.moved.value = false;
            values.size.value = { ...values.size.value, at: values.size.value.index };
            values.active.value = RESIZES;
          })
          .onUpdate((event) => {
            "worklet";
            const { index, count, at } = values.size.value;
            const dy = event.absoluteY - values.finger.value.y;
            const next = stepFor(index, dy, count);

            if (values.active.value !== RESIZES) {
              return;
            }

            if (Math.abs(dy) > MOVE_SLOP) {
              values.moved.value = true;
            }

            if (next !== at) {
              values.size.value = { index, count, at: next };
              runOnJS(tell)("resizeTo", next);
            }
          })
          .onEnd((_event, success) => {
            "worklet";

            if (values.active.value !== RESIZES) {
              return;
            }

            if (!success) {
              giveUp();
              return;
            }

            values.active.value = REST;
            runOnJS(tell)(values.moved.value ? "resized" : "nextSize", true);
            values.moved.value = false;
          });
      },

      /** What the cards look like to React now. A finger that drags one is not disturbed. */
      sync({ rects, width, snap, isOn, size }) {
        values.isOn.value = isOn;
        values.room.value = { width, snap };

        if (values.active.value !== RESIZES) {
          values.size.value = { ...size, at: size.index };
        }

        if (values.active.value !== DRAGS) {
          values.rects.value = rects;
          // Never empty: a drag that has just been given up still has cards on their way back.
          values.places.value = placesOf(rects);
        }
      },

      /** Editing is over, or another app is in front. */
      stop: () => runOnUI(giveUp)(),
    };
  }

  const drag = made.current;
  const { follow } = drag;

  // The page scrolls by itself while a card is held near its top or bottom.
  const scrollAtEdges = useCallback(({ timeSincePreviousFrame }) => {
    "worklet";
    const { finger, now, scrollY, height, content, lift } = values;

    if (values.active.value !== DRAGS || !values.moved.value) {
      return;
    }

    const at = finger.value.inView + now.value.y - finger.value.y;
    const push = edgePush(at - HEADER_HEIGHT, height.value - HEADER_HEIGHT - lift.value);

    // A card that was picked up close to the edge waits for the finger to move.
    if (push === 0 || Math.abs(now.value.y - finger.value.y) < 6) {
      return;
    }

    const step = push * Math.abs(push) * EDGE_SPEED * Math.min(3, (timeSincePreviousFrame ?? 16.7) / 16.7);
    const next = Math.min(
      Math.max(0, content.value - height.value),
      Math.max(0, scrollY.value + step)
    );

    if (Math.abs(next - scrollY.value) >= 0.1) {
      scrollY.value = next;
      scrollTo(scrollRef, 0, next, false);
      follow();
    }
  }, [follow, scrollRef, values]);
  const frames = useFrameCallback(scrollAtEdges, false);

  const onScroll = useAnimatedScrollHandler((event) => {
    "worklet";
    values.scrollY.value = event.contentOffset.y;
    follow();
  });

  return useMemo(
    () => ({ ...drag, onScroll, setActive: (on) => frames.setActive(on) }),
    // The two hooks give the same thing back every time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drag]
  );
}
