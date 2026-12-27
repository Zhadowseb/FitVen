import { useMemo, useRef } from "react";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { View } from "react-native";
import { runOnJS } from "react-native-reanimated";

/**
 * A button that lies over a card that can be dragged. On Android a Pressable without a
 * colour lets the card under it have the touch, so this is a gesture like the card's own,
 * and all of its field is the button.
 */
export default function MarkButton({ label, onPress, style }) {
  const latest = useRef(onPress);

  latest.current = onPress;

  const press = useRef(() => latest.current()).current;
  const tap = useMemo(
    () =>
      Gesture.Tap()
        .maxDuration(4000)
        // A finger never lies quite still.
        .maxDistance(24)
        .shouldCancelWhenOutside(false)
        .onEnd((_event, success) => {
          "worklet";

          if (success) {
            runOnJS(press)();
          }
        }),
    [press]
  );

  return (
    <GestureDetector gesture={tap}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityActions={ACTIVATE}
        onAccessibilityAction={press}
        onAccessibilityTap={press}
        style={style}
      />
    </GestureDetector>
  );
}

const ACTIVATE = [{ name: "activate" }];
