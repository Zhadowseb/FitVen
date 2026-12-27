import { TouchableOpacity, View, useColorScheme } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import styles from "./HomeGymCardStyle";
import { cardHeightFor } from "../ExploreCarousel/ExploreCarouselCardStyle";
import { useCardTextScale } from "@contexts/CardTextContext";

/**
 * Your centre, first on the Explore rail: its name, how many of the people
 * you follow are training there now and how many use FitVen there. The first
 * number is friends only - the app cannot see anybody else's workouts - and
 * says so; with none of them there, the card shows the second number alone.
 *
 * `gym` is gymService.mapGym (memberCount: people who finished a workout
 * there in the last 90 days).
 */
export default function HomeGymCard({ gym, friendsTrainingNow = 0, onPress }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const height = cardHeightFor(useCardTextScale());
  const name = gym.shortName || gym.name || "";
  const members = Number(gym.memberCount);
  const stats = [
    friendsTrainingNow > 0
      ? {
          key: "now",
          value: formatNumber(friendsTrainingNow),
          label: t("home.sections.friendsTrainingNow", { count: friendsTrainingNow }),
          accent: true,
        }
      : null,
    Number.isFinite(members) && members > 0
      ? {
          key: "members",
          value: formatNumber(members),
          label: t("home.sections.fitvenUsers", { count: members }),
        }
      : null,
  ].filter(Boolean);

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={t("home.sections.centreA11y", {
        name,
        stats: stats.map((stat) => `${stat.value} ${stat.label}`).join(", "),
      })}
      activeOpacity={0.88}
      onPress={onPress}
      style={[styles.card, { height, backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
    >
      <ThemedText style={styles.kicker} setColor={theme.quietText} numberOfLines={1}>
        {t("homeExplore.kickers.gymRecords")}
      </ThemedText>
      <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
        {name}
      </ThemedText>

      <View style={styles.stats}>
        {stats.map((stat) => (
          <View key={stat.key} style={styles.stat}>
            <ThemedText
              style={styles.value}
              setColor={stat.accent ? theme.primaryText : theme.title}
              numberOfLines={1}
            >
              {stat.value}
            </ThemedText>
            <ThemedText style={styles.label} setColor={theme.quietText} numberOfLines={1}>
              {stat.label}
            </ThemedText>
          </View>
        ))}
      </View>
    </TouchableOpacity>
  );
}
