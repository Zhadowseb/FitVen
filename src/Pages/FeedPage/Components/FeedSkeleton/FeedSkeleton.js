import { View, useColorScheme } from "react-native";

import styles from "./FeedSkeletonStyle";
import { Colors } from "../../../../Resources/GlobalStyling/colors";

const CARD_COUNT = 3;

// Placeholder posts while the feed's first page is on its way, shaped like a
// post card (WorkoutSummaryCard): the author's avatar and name, a title, a few
// lines of sets. Without them the tab was a title over an empty screen until
// the cloud answered, which read as a feed with nothing in it.
export default function FeedSkeleton() {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const blockColor =
    colorScheme === "light" ? "rgba(15,17,22,0.06)" : "rgba(255,255,255,0.06)";
  const block = (style) => [style, { backgroundColor: blockColor }];

  return (
    <View importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {Array.from({ length: CARD_COUNT }, (_, index) => (
        <View key={index} style={styles.cardWrapper}>
          <View
            style={[
              styles.card,
              {
                backgroundColor: theme.cardBackground,
                borderColor: theme.cardBorder,
              },
            ]}
          >
            <View style={styles.headerRow}>
              <View style={block(styles.avatar)} />
              <View style={styles.headerCopy}>
                <View style={block(styles.name)} />
                <View style={block(styles.meta)} />
              </View>
            </View>

            <View style={block(styles.title)} />

            <View style={styles.lines}>
              <View style={block(styles.line)} />
              <View style={block([styles.line, styles.lineShort])} />
              <View style={block([styles.line, styles.lineShorter])} />
            </View>

            <View style={styles.statsRow}>
              <View style={block(styles.stat)} />
              <View style={block(styles.stat)} />
              <View style={block(styles.stat)} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}
