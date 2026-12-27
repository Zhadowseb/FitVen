import { useMemo } from "react";
import { View, useColorScheme, useWindowDimensions } from "react-native";

import styles from "./CalendarDayFaceStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import Dumbbell from "@resources/Icons/WorkoutLabels/Dumbbell";
import { ThemedText } from "@resources/ThemedComponents";
import { describeCalendarDay } from "@utils/calendarScroll";

const ICON_SIZE = 21;
const PAIR_ICON_SIZE = 17;
const COUNT_ICON_SIZE = 15;
// Off a pair's and a count's icons on a narrow day.
const COMPACT_STEP = 3;
const CELL_HEIGHT = 58;
const DATE_LINE_HEIGHT = 15;

export const CALENDAR_MAX_FONT_SCALE = 1.6;

/** How much larger than normal the phone's text is, up to the cap: 0 to 0.6. */
export function useCalendarExtraScale() {
  const { fontScale } = useWindowDimensions();

  return Math.min(Math.max(fontScale || 1, 1), CALENDAR_MAX_FONT_SCALE) - 1;
}

/** A day's height, grown with the phone's text size so a date never clips. */
export function getCalendarCellHeight(extraScale) {
  return CELL_HEIGHT + Math.ceil(DATE_LINE_HEIGHT * extraScale);
}

export function useCalendarDayPalette() {
  const colorScheme = useColorScheme();

  return useMemo(() => {
    const theme = Colors[colorScheme] ?? Colors.light;

    return {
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

/**
 * How a day looks: its date, and the icon of what was trained or is planned.
 * It takes no touch - the calendar's CalendarDayCell puts one around it, and
 * on Train the whole block is the button.
 *
 * Green is a day with everything done, grey one with something left. The frame
 * is the accent for today and dashed yellow for a sick day; today while sick
 * keeps the accent behind and on the date. A program's days have their date in
 * the accent. `isCompact` is for a day under 36 px wide, where two icons at full
 * size would touch the frame.
 */
export default function CalendarDayFace({
  day,
  palette,
  cellHeight,
  isCompact = false,
}) {
  const { state, cards, count } = describeCalendarDay(day);
  const isDone = state === "done";
  const isRest = state === "rest";
  const contentColor = isDone ? palette.done : palette.open;

  const background = isDone
    ? palette.doneSurface
    : day.active
      ? palette.todaySurface
      : isRest
        ? palette.restSurface
        : palette.openSurface;
  const dateColor =
    day.active || day.hasProgram
      ? palette.accent
      : isRest
        ? palette.restDate
        : palette.date;
  const step = isCompact ? COMPACT_STEP : 0;
  const iconSize = count
    ? COUNT_ICON_SIZE - step
    : cards.length > 1
      ? PAIR_ICON_SIZE - step
      : ICON_SIZE;

  return (
    <View
      style={[
        styles.day,
        {
          height: cellHeight,
          backgroundColor: background,
          borderColor: day.isSick
            ? palette.sick
            : day.active
              ? palette.today
              : "transparent",
          borderStyle: day.isSick ? "dashed" : "solid",
        },
      ]}
    >
      <ThemedText
        style={styles.date}
        setColor={dateColor}
        maxFontSizeMultiplier={CALENDAR_MAX_FONT_SCALE}
      >
        {day.date.getDate()}
      </ThemedText>

      {isRest ? null : (
        <View style={styles.marks}>
          {cards.map((card, index) => {
            const color =
              count || !card
                ? contentColor
                : card.completed
                  ? palette.done
                  : palette.open;
            const Icon = card ? card.icon : Dumbbell;

            return Icon ? (
              <Icon
                key={card?.key ?? index}
                width={iconSize}
                height={iconSize}
                color={color}
                primaryColor={color}
                backgroundColor="transparent"
              />
            ) : (
              <ThemedText
                key={card.key ?? index}
                style={styles.initials}
                setColor={color}
                maxFontSizeMultiplier={1}
              >
                {card.iconLabel}
              </ThemedText>
            );
          })}

          {count ? (
            <ThemedText
              style={styles.count}
              setColor={contentColor}
              maxFontSizeMultiplier={1}
            >
              {count}
            </ThemedText>
          ) : null}
        </View>
      )}
    </View>
  );
}
