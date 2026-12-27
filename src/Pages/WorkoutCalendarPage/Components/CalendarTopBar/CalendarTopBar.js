// The calendar's top: back, the month the list is on, the way back to today,
// and the weekday names, which stay put while the months scroll under them.
import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTranslation } from "@localization";

import styles from "./CalendarTopBarStyle";
import MonthTitle from "../MonthTitle";
import { Colors } from "@resources/GlobalStyling/colors";
import PassThroughSvg from "@resources/Components/PassThroughSvg";
import ArrowUp from "@resources/Icons/UI-icons/ArrowUp";
import ChevronLeft from "@resources/Icons/UI-icons/ChevronLeft";
import { ThemedText } from "@resources/ThemedComponents";
import { WEEKDAY_LABELS } from "@utils/calendarDays";

// A soft light from the top right corner; the gradient fills the box, which
// CalendarTopBarStyle centres on the corner.
const GLOW_WIDTH = 520;
const GLOW_HEIGHT = 420;

/** `todayDirection` is "up" or "down" when today is off screen, else null. */
export default function CalendarTopBar({
  monthDate,
  todayDirection,
  onBack,
  onPressToday,
}) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View
      style={[
        styles.topBar,
        { backgroundColor: theme.cardBackground, paddingTop: insets.top },
      ]}
    >
      <PassThroughSvg style={styles.glow} width={GLOW_WIDTH} height={GLOW_HEIGHT}>
        <Defs>
          <RadialGradient id="calendarGlow" cx="50%" cy="50%" r="50%">
            <Stop
              offset="0%"
              stopColor={theme.primary}
              stopOpacity={colorScheme === "dark" ? 0.24 : 0.13}
            />
            <Stop offset="80%" stopColor={theme.primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={GLOW_WIDTH} height={GLOW_HEIGHT} fill="url(#calendarGlow)" />
      </PassThroughSvg>

      <View style={styles.titleRow}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={t("common.goBack")}
          activeOpacity={0.78}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          onPress={onBack}
          style={[styles.backButton, { backgroundColor: theme.overlaySoft }]}
        >
          <ChevronLeft width={20} height={20} color={theme.title} thickness={2.2} />
        </TouchableOpacity>

        <MonthTitle
          monthDate={monthDate}
          color={theme.title}
          yearColor={theme.text}
          style={styles.title}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        />

        {todayDirection ? (
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.85}
            hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            onPress={onPressToday}
            style={[styles.todayButton, { backgroundColor: theme.primary }]}
          >
            <View style={todayDirection === "down" ? styles.arrowDown : null}>
              <ArrowUp width={15} height={15} color={theme.ink} thickness={2.4} />
            </View>
            <ThemedText style={styles.todayText} setColor={theme.ink}>
              {t("calendar.day.today")}
            </ThemedText>
          </TouchableOpacity>
        ) : null}
      </View>

      <View
        style={styles.weekdayRow}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        {WEEKDAY_LABELS.map((label) => (
          <ThemedText
            key={label}
            style={styles.weekday}
            setColor={theme.quietText}
            numberOfLines={1}
            maxFontSizeMultiplier={1.3}
          >
            {t(`home.weekdays.${label.toLowerCase()}`)}
          </ThemedText>
        ))}
      </View>
    </View>
  );
}
