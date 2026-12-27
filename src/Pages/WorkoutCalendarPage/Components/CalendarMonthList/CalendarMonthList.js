// Every month in one list, each date once. The rows and their heights come from
// Utils/calendarScroll.js; only the ones near the screen are drawn.
import { memo, useCallback, useMemo, useRef } from "react";
import { FlatList, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import CalendarDayCell from "./CalendarDayCell";
import styles from "./CalendarMonthListStyle";
import MonthTitle from "../MonthTitle";
import { getWorkoutTypeIcon } from "../CalendarWeekRows/CalendarWeekRows";
import {
  CALENDAR_MAX_FONT_SCALE,
  getCalendarCellHeight,
  useCalendarDayPalette,
  useCalendarExtraScale,
} from "@resources/Components/CalendarDayFace/CalendarDayFace";
import { Colors } from "@resources/GlobalStyling/colors";
import { enrichCalendarDay, getWorkoutType } from "@utils/calendarDays";
import {
  getCalendarDayLabel,
  getCalendarRowDays,
  getCalendarRowLayout,
} from "@utils/calendarScroll";
import { workoutDisplayName } from "@utils/workoutTypeLabel";

const HEADING_HEIGHT = 38;
const HEADING_LINE_HEIGHT = 22;

/** The rows' heights, grown with the phone's text size so a date never clips. */
export function useCalendarRowHeights() {
  const extra = useCalendarExtraScale();

  return useMemo(() => {
    const cell = getCalendarCellHeight(extra);

    return {
      heading: HEADING_HEIGHT + Math.ceil(HEADING_LINE_HEIGHT * extra),
      gap: 8,
      cell,
      week: cell + 6,
    };
  }, [extra]);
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
  const theme = Colors[useColorScheme()] ?? Colors.light;
  const palette = useCalendarDayPalette();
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
              color={theme.title}
              yearColor={theme.quietText}
              style={styles.headingText}
              maxFontSizeMultiplier={CALENDAR_MAX_FONT_SCALE}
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
    [heights, lookups, onPressDay, palette, t, theme, todayIsoDate, todayLabel]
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
