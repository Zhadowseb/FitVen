import { Pressable, Text, View, useColorScheme, useWindowDimensions } from "react-native";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "../../GlobalStyling/colors";
import ChevronRight from "../../Icons/UI-icons/ChevronRight";
import Play from "../../Icons/UI-icons/Play";
import { formatKm } from "../../../Utils/treadmillPlan";
import styles from "./WorkoutPlayerBarStyle";

// Narrower than this, in points of text at normal size, there is no room for
// "Paused", the exercise and the set beside the clock on one line.
const ONE_LINE_WIDTH = 360;
// The clock is large already; larger still, it takes the room of the words.
// They stop growing where the set's number would no longer fit beside it.
const MAX_CLOCK_SCALE = 1.3;
const MAX_LINE_SCALE = 1.5;

/**
 * Where in the workout you are, from workoutPlayerService.getWorkoutPosition,
 * without the exercise's name. `short` leaves out how many sets there are.
 */
export function positionText(position, t, language, { short = false } = {}) {
  switch (position?.kind) {
    case "set":
      return t(short ? "nav.player.setPlaceShort" : "nav.player.setPlace", {
        number: position.number,
        count: position.count,
      });
    case "allDone":
      return t("nav.player.allDone");
    case "interval":
      return t("treadmill.live.stepOf", { number: position.number, count: position.count });
    case "rest":
      return t("nav.player.rest");
    case "warmup":
    case "cooldown":
      return t(`treadmill.live.phase.${position.kind}`);
    case "distance":
      return `${formatKm(position.meters / 1000, language === "en" ? "." : ",")} ${t("treadmill.units.km")}`;
    default:
      return null;
  }
}

function PauseGlyph({ color }) {
  return (
    <View style={styles.pauseGlyph}>
      <View style={[styles.pauseBar, { backgroundColor: color }]} />
      <View style={[styles.pauseBar, { backgroundColor: color }]} />
    </View>
  );
}

/**
 * The workout in progress, above the tabs on every screen but its own - the
 * bar under a song that is playing. Its name, where in it you are, and its
 * clock; the square pauses and resumes it, the rest of the bar opens it.
 * It floats over the page, which is seen all the way round it.
 *
 *   bottom          how far up it floats: the height of the tabs under it
 *   onHeightChange  told how much of the page it covers, the air included
 *   position  where in the workout you are (workoutPlayerService); when it
 *             does not all fit, the exercise's name is shortened, never the
 *             number of the set
 *   mode      "running" | "paused" | "ready" (planned today, not started:
 *             the square starts it and there is no clock yet)
 *   timeText  the clock, or a rest's countdown while one runs
 *   isRest    the clock is a rest counting down, drawn in the rest colour
 */
export default function WorkoutPlayerBar({
  bottom = 0,
  onHeightChange,
  title,
  position = null,
  timeText = null,
  mode = "running",
  isRest = false,
  disabled = false,
  onOpen,
  onToggle,
}) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t, language } = useTranslation();
  const { width, fontScale } = useWindowDimensions();
  const isRunning = mode === "running";
  const accent = isRest ? theme.warmup : theme.primaryText;
  const timeColor = isRunning ? accent : theme.quietText;
  const toggleLabel =
    mode === "ready"
      ? t("nav.centerButton.startWorkout", { workout: title })
      : isRunning
        ? t("nav.player.pause", { workout: title })
        : t("nav.player.resume", { workout: title });
  const isNarrow = width / fontScale < ONE_LINE_WIDTH;
  const place = mode === "ready" ? t("nav.player.ready") : positionText(position, t, language);
  const exercise = mode !== "ready" && position?.kind === "set" ? position.exercise : null;
  let state = null;

  if (mode === "paused") {
    state = t("nav.player.paused");
  } else if (isRest) {
    state = t("nav.player.rest");
  }

  const spokenLine = [state, exercise, place].filter(Boolean).join(" · ");
  const shownPlace =
    exercise && (state || isNarrow) ? positionText(position, t, language, { short: true }) : place;
  // The state gets a line of its own on a narrow screen.
  const lineStyle = [styles.subtitle, { color: theme.quietText }];
  const ownLine = isNarrow && place ? state : null;
  const lead = ownLine ? null : state;

  // Two buttons side by side, not one inside the other: a screen reader
  // reads a button as one thing and would never reach a second one in it.
  // Only the bar takes a touch (box-none); beside it the page does.
  return (
    <View
      pointerEvents="box-none"
      onLayout={(event) => onHeightChange?.(Math.ceil(event.nativeEvent.layout.height))}
      style={[styles.wrap, { bottom }]}
    >
      <View
        style={[
          styles.bar,
          {
            backgroundColor: theme.cardBackground,
            borderColor: theme.cardBorder,
            shadowColor: "#000",
          },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={toggleLabel}
          disabled={disabled}
          hitSlop={6}
          onPress={onToggle}
          style={({ pressed }) => [
            styles.toggle,
            {
              backgroundColor: withAlpha(theme.primary, pressed ? 0.28 : 0.16),
              // What is in the bar dims, never the bar: the page is under it.
              opacity: disabled ? 0.72 : 1,
            },
          ]}
        >
          {isRunning ? (
            <PauseGlyph color={theme.primaryText} />
          ) : (
            <Play width={20} height={20} color={theme.primaryText} />
          )}
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={[t("nav.player.open", { workout: title }), spokenLine, timeText].filter(Boolean).join(", ")}
          disabled={disabled}
          onPress={onOpen}
          style={({ pressed }) => [styles.open, { opacity: disabled ? 0.72 : pressed ? 0.75 : 1 }]}
        >
          <View style={styles.text}>
            <Text style={[styles.title, { color: theme.title }]} numberOfLines={1}>
              {title}
            </Text>
            {ownLine ? (
              <Text style={lineStyle} numberOfLines={1} maxFontSizeMultiplier={MAX_LINE_SCALE}>
                {ownLine}
              </Text>
            ) : null}
            {exercise ? (
              <View style={styles.line}>
                <Text style={[lineStyle, styles.exercise]} numberOfLines={1} maxFontSizeMultiplier={MAX_LINE_SCALE}>
                  {[lead, exercise].filter(Boolean).join(" · ")}
                </Text>
                <Text style={[lineStyle, styles.place]} numberOfLines={1} maxFontSizeMultiplier={MAX_LINE_SCALE}>
                  {` · ${shownPlace}`}
                </Text>
              </View>
            ) : lead || shownPlace ? (
              <Text style={lineStyle} numberOfLines={2} maxFontSizeMultiplier={MAX_LINE_SCALE}>
                {[lead, shownPlace].filter(Boolean).join(" · ")}
              </Text>
            ) : null}
          </View>

          {timeText ? (
            <Text style={[styles.time, { color: timeColor }]} maxFontSizeMultiplier={MAX_CLOCK_SCALE}>
              {timeText}
            </Text>
          ) : null}

          <View style={styles.chevron}>
            <ChevronRight width={18} height={18} color={theme.quietText} />
          </View>
        </Pressable>
      </View>
    </View>
  );
}
