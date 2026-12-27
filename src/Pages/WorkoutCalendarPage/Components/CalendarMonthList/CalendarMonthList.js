// Every month in one list, each date once. The rows and their heights come from
// Utils/calendarScroll.js; only the ones near the screen are drawn.
import { memo, useCallback, useMemo, useRef } from "react";
import {
  FlatList,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { useTranslation } from "@localization";

import CalendarDayCell from "./CalendarDayCell";
import styles from "./CalendarMonthListStyle";
import MonthTitle from "../MonthTitle";
import { getWorkoutTypeIcon } from "../CalendarWeekRows/CalendarWeekRows";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { enrichCalendarDay, getWorkoutType } from "@utils/calendarDays";
import {
  getCalendarDayLabel,
  getCalendarRowDays,
  getCalendarRowLayout,
} from "@utils/calendarScroll";
import { workoutDisplayName } from "@utils/workoutTypeLabel";

const CELL_HEIGHT = 58;
const DATE_LINE_HEIGHT = 15;
const HEADING_HEIGHT = 38;
const HEADING_LINE_HEIGHT = 22;
const MAX_FONT_SCALE = 1.6;

/** The rows' heights, grown with the phone's text size so a date never clips. */
export function useCalendarRowHeights() {
  const { fontScale } = useWindowDimensions();

  return useMemo(() => {
    const extra = Math.min(Math.max(fontScale || 1, 1), MAX_FONT_SCALE) - 1;
    const cell = CELL_HEIGHT + Math.ceil(DATE_LINE_HEIGHT * extra);

    return {
      heading: HEADING_HEIGHT + Math.ceil(HEADING_LINE_HEIGHT * extra),
      gap: 8,
      cell,
      week: cell + 6,
    };
  }, [fontScale]);
}

function useCalendarPalette() {
  const colorScheme = useColorScheme();

  return useMemo(() => {
    const theme = Colors[colorScheme] ?? Colors.light;

    return {
      title: theme.title,
      year: theme.quietText,
      date: theme.title,
      restDate: theme.text,
      accent: theme.primaryText,
      done: theme.secondary,
      doneSurface: withAlpha(theme.secondary, 0.15),
      open: theme.mutedStrong,
      openSurface: theme.raisedSurface,
      restSurface: withAlpha(theme.title, 0.03),
      today: theme.primary,
      todaySurface: withAlpha(theme.primary, 0.15),
      sick: theme.planned,
    };
  }, [colorScheme]);
}

const WeekRow = memo(function WeekRow({
  row,
  lookups,
  todayLabel,
  todayIsoDate,
  palette,
  cellHeight,
  t,
  onPressDay,
}) {
  return (
    <View style={styles.week}>
      {getCalendarRowDays(row).map((date, index) => {
        if (!date) {
          return <View key={index} style={styles.daySlot} />;
        }

        const day = enrichCalendarDay(date, lookups, {
          pageKey: row.month.key,
          todayLabel,
          iconFor: getWorkoutTypeIcon,
          t,
        });

        return (
          <CalendarDayCell
            key={index}
            day={day}
            palette={palette}
            cellHeight={cellHeight}
            maxFontScale={MAX_FONT_SCALE}
            accessibilityLabel={getCalendarDayLabel(day, {
              t,
              todayIsoDate,
              nameFor: (workout) =>
                workoutDisplayName(workout.label, t, getWorkoutType(workout)),
            })}
            onPress={onPressDay}
          />
        );
      })}
    </View>
  );
});

/**
 * `scroll` from buildCalendarScroll. `onScrollTo(offset, viewportHeight)` runs
 * while scrolling and when the list gets its size.
 */
function CalendarMonthList({
  listRef,
  scroll,
  lookups,
  todayLabel,
  todayIsoDate,
  onPressDay,
  onScrollTo,
}) {
  const { t } = useTranslation();
  const palette = useCalendarPalette();
  const { heights } = scroll;
  const openingOffset = getCalendarRowLayout(scroll, scroll.openingRow).offset;
  const offsetRef = useRef(openingOffset);
  const viewportHeightRef = useRef(0);

  const getItemLayout = useCallback(
    (_, index) => getCalendarRowLayout(scroll, index),
    [scroll]
  );

  const renderItem = useCallback(
    ({ item }) => {
      if (item.type === "gap") {
        return <View style={{ height: heights.gap }} />;
      }

      if (item.type === "heading") {
        return (
          <View style={[styles.heading, { height: heights.heading }]}>
            <MonthTitle
              monthDate={item.month.monthDate}
              color={palette.title}
              yearColor={palette.year}
              style={styles.headingText}
              maxFontSizeMultiplier={MAX_FONT_SCALE}
            />
          </View>
        );
      }

      return (
        <WeekRow
          row={item}
          lookups={lookups}
          todayLabel={todayLabel}
          todayIsoDate={todayIsoDate}
          palette={palette}
          cellHeight={heights.cell}
          t={t}
          onPressDay={onPressDay}
        />
      );
    },
    [heights, lookups, onPressDay, palette, t, todayIsoDate, todayLabel]
  );

  return (
    <FlatList
      ref={listRef}
      data={scroll.rows}
      keyExtractor={(row) => row.key}
      renderItem={renderItem}
      getItemLayout={getItemLayout}
      initialScrollIndex={scroll.openingRow}
      initialNumToRender={16}
      maxToRenderPerBatch={8}
      updateCellsBatchingPeriod={16}
      windowSize={7}
      style={styles.list}
      contentContainerStyle={styles.listContent}
      showsVerticalScrollIndicator={false}
      // iOS: a tap on the status bar would land on the oldest month, decades back.
      scrollsToTop={false}
      scrollEventThrottle={32}
      onLayout={(event) => {
        viewportHeightRef.current = event.nativeEvent.layout.height;
        onScrollTo(offsetRef.current, viewportHeightRef.current);
      }}
      onScroll={(event) => {
        offsetRef.current = event.nativeEvent.contentOffset.y;
        onScrollTo(offsetRef.current, viewportHeightRef.current);
      }}
    />
  );
}

export default memo(CalendarMonthList);
