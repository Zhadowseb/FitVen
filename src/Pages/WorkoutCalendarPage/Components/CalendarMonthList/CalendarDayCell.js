import { Pressable, View } from "react-native";

import styles from "./CalendarMonthListStyle";
import Dumbbell from "@resources/Icons/WorkoutLabels/Dumbbell";
import { ThemedText } from "@resources/ThemedComponents";
import { describeCalendarDay } from "@utils/calendarScroll";

const ICON_SIZE = 21;
const PAIR_ICON_SIZE = 17;
const COUNT_ICON_SIZE = 15;

/**
 * One day: its date, and the icon of what was trained or is planned.
 *
 * Green is a day with everything done, grey one with something left. The frame
 * is the accent for today and dashed yellow for a sick day; today while sick
 * keeps the accent behind and on the date. A program's days have their date in
 * the accent.
 */
export default function CalendarDayCell({
  day,
  palette,
  cellHeight,
  maxFontScale,
  accessibilityLabel,
  onPress,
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
  const iconSize = count
    ? COUNT_ICON_SIZE
    : cards.length > 1
      ? PAIR_ICON_SIZE
      : ICON_SIZE;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={() => onPress(day)}
      onLongPress={() => onPress(day)}
      style={styles.daySlot}
    >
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
          maxFontSizeMultiplier={maxFontScale}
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
    </Pressable>
  );
}
