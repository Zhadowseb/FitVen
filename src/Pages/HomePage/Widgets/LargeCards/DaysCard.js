import { View, useColorScheme } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import styles from "./DaysCardStyle";
import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import { daysTexts } from "@utils/homeCardTexts";

/**
 * How many days since the last workout, and which it was. `data` is
 * { days, name, workoutType }; `state` "empty" is nobody who has trained yet.
 */
export default function DaysCard({ width, height, state, data }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { title, sub } = daysTexts({ state, data }, t);

  return (
    <View
      style={[
        styles.box,
        { width, height, backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
      ]}
    >
      {data ? (
        <ThemedText style={styles.number} setColor={theme.title} numberOfLines={1}>
          {formatNumber(data.days)}
        </ThemedText>
      ) : null}
      <View style={styles.copy}>
        <ThemedText
          style={styles.title}
          setColor={theme.title}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.8}
        >
          {title}
        </ThemedText>
        {sub ? (
          <ThemedText style={styles.sub} setColor={theme.quietText} numberOfLines={1}>
            {sub}
          </ThemedText>
        ) : null}
      </View>
    </View>
  );
}
