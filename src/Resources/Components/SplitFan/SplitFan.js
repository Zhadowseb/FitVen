import { useEffect, useMemo, useRef, useState } from "react";
import { PanResponder, View } from "react-native";
import {
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedReaction,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { fanFrontIndex } from "@utils/homeSections";
import SplitFanCard from "./SplitFanCard";
import styles, { CARD_STEP } from "./SplitFanStyle";

// A drag has to go this far sideways, and further sideways than down, before
// the fan takes it from the page's own scrolling.
const DRAG_SLOP = 8;
const SETTLE = { duration: 380, easing: Easing.bezier(0.2, 0.8, 0.2, 1) };
// With the phone set to less motion a timing lands at once. Two cards let go
// of halfway would then change places in one frame, so they finish the
// finger's movement instead, only quickly.
const SETTLE_TWO_REDUCED = { ...SETTLE, duration: 160, reduceMotion: ReduceMotion.Never };

/**
 * The split as a fan of cards - at the bottom of Home, and at the top of
 * Train without a program: the session that is due in front, in the accent colour, the others fanned out behind it on both
 * sides. Drag sideways to turn the fan - it goes round, so the last card
 * waits to the left of the first - or tap a card behind to bring it forward.
 * The card in front starts its session. Only the split's sessions: an empty
 * workout is the New workout button's, not a card on the fan.
 *
 * `cards` is [{ key, group, muscles }]: `group` is a split session with a
 * workout to repeat (splitService.getHomeSplitGroups, or a session of
 * splitService.getSplitCard).
 */
export default function SplitFan({ cards, startIndex = 0, isStarting = false, onStart }) {
  const count = cards.length;
  const position = useSharedValue(startIndex);
  const [frontIndex, setFrontIndex] = useState(startIndex);
  const dragStart = useRef(startIndex);
  const countRef = useRef(count);

  const isMotionReduced = useReducedMotion();
  const settleRef = useRef(SETTLE);

  countRef.current = count;
  // What a drag ends with. A tapped card has no finger to carry on from.
  settleRef.current = isMotionReduced && count === 2 ? SETTLE_TWO_REDUCED : SETTLE;

  // A new split, or a different session due: the fan turns to it.
  useEffect(() => {
    position.value = startIndex;
    setFrontIndex(fanFrontIndex(startIndex, count));
  }, [count, position, startIndex]);

  useAnimatedReaction(
    () => fanFrontIndex(position.value, count),
    (current, previous) => {
      if (current !== previous) {
        runOnJS(setFrontIndex)(current);
      }
    },
    [count]
  );

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          countRef.current > 1 &&
          Math.abs(gesture.dx) > DRAG_SLOP &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy),
        // Once the fan has a drag, the page does not get it back halfway.
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: () => {
          dragStart.current = position.value;
        },
        onPanResponderMove: (_event, gesture) => {
          position.value = dragStart.current - gesture.dx / CARD_STEP;
        },
        onPanResponderRelease: (_event, gesture) => {
          // A flick carries a card further than the finger moved.
          const target = Math.round(dragStart.current - gesture.dx / CARD_STEP - gesture.vx * 0.35);

          position.value = withTiming(target, settleRef.current);
        },
        onPanResponderTerminate: () => {
          position.value = withTiming(Math.round(position.value), settleRef.current);
        },
      }),
    [position]
  );

  const turnTo = (index) => {
    // The shortest way round to the card that was tapped.
    const current = position.value;
    let step = index - fanFrontIndex(current, count);

    if (step > count / 2) {
      step -= count;
    } else if (step < -count / 2) {
      step += count;
    }

    // Of two, the one behind waits on the right and comes straight from there.
    if (count === 2) {
      step = Math.abs(step);
    }

    position.value = withTiming(Math.round(current) + step, SETTLE);
  };

  // Drawn back to front, so the card in front is on top on every platform
  // while the fan rests; while it turns, the cards' own zIndex takes over.
  const drawOrder = cards
    .map((card, index) => ({ card, index }))
    .sort((left, right) => ringDistance(right.index, frontIndex, count) - ringDistance(left.index, frontIndex, count));

  return (
    <View style={styles.fan} {...panResponder.panHandlers}>
      {drawOrder.map(({ card, index }) => (
        <SplitFanCard
          key={card.key}
          card={card}
          index={index}
          count={count}
          position={position}
          isFront={index === frontIndex}
          isStarting={isStarting}
          onPress={() => (index === frontIndex ? onStart?.(card.group) : turnTo(index))}
        />
      ))}
    </View>
  );
}

function ringDistance(index, front, count) {
  const distance = Math.abs(index - front) % count;

  return Math.min(distance, count - distance);
}
