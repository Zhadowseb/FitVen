import { View } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import { withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import {
  formatIntervalCount,
  treadmillPostStats,
  treadmillSpeedProfile,
} from "@utils/treadmillPost";
import { formatWalkTime } from "@utils/walkPost";
import { formatPaceClock } from "@utils/walkTracking";
import styles from "./TreadmillSummaryBodyStyle";

// What a treadmill run's post says where a strength post has its sets, laid
// out as a walk's post is (WalkSummaryBody): distance and time as the big
// numbers, the run step by step where a walk has its route, and a small row
// of the intervals, the average speed and pace, and the top speed.
//
// The distance is about: it is the steps' planned distance, since the phone
// cannot see the belt (Utils/treadmillPost.js). The averages are worked out
// here from the payload, and a number that cannot be is left out rather than
// shown as a zero. A "summary only" post has no steps, so no profile and no
// top speed.

const ONE_DECIMAL = { minimumFractionDigits: 1, maximumFractionDigits: 1 };
const TWO_DECIMALS = { minimumFractionDigits: 2, maximumFractionDigits: 2 };

export default function TreadmillSummaryBody({ payload, authorName, theme, tone, divider }) {
  const { t } = useTranslation();
  const titleColor = theme.title;
  const unitColor = theme.text ?? titleColor;
  const quietText = theme.quietText ?? theme.iconColor;
  const stats = treadmillPostStats(payload);
  const profile = treadmillSpeedProfile(payload);
  const km = stats.distanceMeters ? formatNumber(stats.distanceMeters / 1000, TWO_DECIMALS) : null;
  // The same minutes, and hours from one hour up, as a walk's post.
  const time = stats.seconds ? formatWalkTime(stats.seconds) : null;
  const timeText = time
    ? `${time.value} ${t(time.unit === "h" ? "treadmillPost.hoursUnit" : "treadmillPost.minutesUnit")}`
    : null;

  const small = [
    stats.plannedIntervals > 0
      ? {
          key: "intervals",
          value: formatIntervalCount(stats),
          label: t("treadmillPost.intervals"),
          a11y:
            stats.plannedIntervals > stats.intervals
              ? t("treadmillPost.a11yIntervalsOf", {
                  count: stats.intervals,
                  planned: stats.plannedIntervals,
                })
              : t("treadmillPost.a11yIntervals", { count: stats.intervals }),
        }
      : null,
    stats.avgSpeedKmh
      ? { key: "avgSpeed", value: formatNumber(stats.avgSpeedKmh, ONE_DECIMAL), label: t("treadmillPost.avgSpeed") }
      : null,
    stats.paceSecondsPerKm
      ? { key: "pace", value: formatPaceClock(stats.paceSecondsPerKm), label: t("treadmillPost.pace") }
      : null,
    stats.topSpeedKmh
      ? { key: "topSpeed", value: formatNumber(stats.topSpeedKmh, ONE_DECIMAL), label: t("treadmillPost.topSpeed") }
      : null,
  ].filter(Boolean);

  // A payload with nothing in it (never written by this app, but a post is
  // data from elsewhere) draws nothing rather than an empty frame.
  if (!km && !time && small.length === 0) {
    return null;
  }

  const summary =
    km && timeText
      ? t("treadmillPost.a11yDistance", { name: authorName, km, time: timeText })
      : timeText
        ? t("treadmillPost.a11yTime", { name: authorName, time: timeText })
        : `${t("treadmillPost.distance")} ${km} ${t("treadmillPost.kmUnit")}`;

  return (
    <View accessible={false}>
      {/* the two big numbers */}
      {km || time ? (
        <View accessible accessibilityLabel={summary} style={styles.hero}>
          {km ? (
            <View style={styles.heroColumn}>
              <ThemedText style={styles.heroLabel} setColor={quietText} numberOfLines={1}>
                {t("treadmillPost.distance")}
              </ThemedText>
              <View style={styles.heroValueRow}>
                <ThemedText style={styles.heroValue} setColor={titleColor}>
                  {km}
                </ThemedText>
                <ThemedText style={styles.heroUnit} setColor={unitColor}>
                  {t("treadmillPost.kmUnit")}
                </ThemedText>
              </View>
            </View>
          ) : null}

          {km && time ? <View style={[styles.heroDivider, { backgroundColor: divider }]} /> : null}

          {time ? (
            <View style={styles.heroColumn}>
              <ThemedText style={styles.heroLabel} setColor={quietText} numberOfLines={1}>
                {t("treadmillPost.time")}
              </ThemedText>
              <View style={styles.heroValueRow}>
                <ThemedText style={styles.heroValue} setColor={titleColor}>
                  {time.value}
                </ThemedText>
                <ThemedText style={styles.heroUnit} setColor={unitColor}>
                  {t(time.unit === "h" ? "treadmillPost.hoursUnit" : "treadmillPost.minutesUnit")}
                </ThemedText>
              </View>
            </View>
          ) : null}
        </View>
      ) : null}

      {/* the run step by step: the intervals in the run's colour, the rests,
          warm-up and cool-down fainter. A picture of the numbers below, so a
          screen reader skips it. */}
      {profile.length > 0 ? (
        <View
          style={styles.profile}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {profile.map((bar, index) => (
            <View key={`${bar.kind}-${index}`} style={[styles.profileSlot, { flex: bar.weight }]}>
              <View
                style={[
                  styles.profileBar,
                  {
                    height: `${Math.max(8, Math.round(bar.ratio * 100))}%`,
                    backgroundColor: bar.kind === "interval" ? tone : withAlpha(tone, 0.35),
                  },
                ]}
              />
            </View>
          ))}
        </View>
      ) : null}

      {/* the small row */}
      {small.length > 0 ? (
        <View style={[styles.smallRow, { borderColor: divider }]}>
          {small.map((stat, index) => (
            <View
              key={stat.key}
              accessible
              accessibilityLabel={stat.a11y ?? `${stat.value} ${stat.label}`}
              style={[
                styles.smallColumn,
                index > 0 ? [styles.smallColumnDivider, { borderLeftColor: divider }] : null,
              ]}
            >
              <ThemedText style={styles.smallValue} setColor={titleColor}>
                {stat.value}
              </ThemedText>
              <ThemedText style={styles.smallLabel} setColor={quietText} numberOfLines={1}>
                {stat.label}
              </ThemedText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
