import { StyleSheet, View, useColorScheme } from "react-native";

import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import { CARD_HEIGHT, CARD_STEP, CARD_WIDTH } from "@resources/Components/SplitFan/SplitFanStyle";

// Where the split fan will be, while the first load runs: the card in front
// and one behind on each side, still - a shimmer would be one more thing
// moving on Home.
export default function HomeSkeleton() {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const card = {
    backgroundColor: theme.cardBackground,
    borderColor: withAlpha(theme.title, 0.08),
  };

  return (
    <View style={styles.fan} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {[-1, 1, 0].map((offset) => (
        <View
          key={offset}
          style={[
            styles.card,
            card,
            {
              transform: [
                { translateX: offset * CARD_STEP },
                { translateY: Math.abs(offset) * 20 },
                { rotate: `${offset * 8}deg` },
                { scale: 1 - Math.abs(offset) * 0.06 },
              ],
            },
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  fan: {
    height: CARD_HEIGHT + 52,
    marginTop: 6,
    overflow: "hidden",
  },
  card: {
    position: "absolute",
    top: 8,
    left: "50%",
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    marginLeft: -CARD_WIDTH / 2,
    borderRadius: 22,
    borderWidth: 1.5,
  },
});
