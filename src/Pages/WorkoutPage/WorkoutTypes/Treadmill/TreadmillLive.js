import { useEffect, useRef, useState } from "react";
import { Pressable, Text, Vibration, View, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import { PageScrollView, ThemedConfirmModal, ThemedText } from "../../../../Resources/ThemedComponents";
import Checkmark from "../../../../Resources/Icons/UI-icons/Checkmark";
import Play from "../../../../Resources/Icons/UI-icons/Play";
import { treadmillService } from "../../../../Services";
import {
  formatClock,
  formatKm,
  formatSpeed,
  paceTextFromSpeed,
  stepProgress,
} from "../../../../Utils/treadmillPlan";
import { numberRowLayout } from "../../../../Utils/treadmillNumberRow";
import { describe } from "../../../../Utils/treadmillSession";
import { useScreenAwake } from "../Walk/useScreenAwake";
import styles from "./TreadmillStyle";

const TICK_MS = 250;
// The screens a treadmill workout is made from, which the cross skips.
const CHOICE_ROUTES = new Set(["NewWorkoutPage", "TreadmillPage", "TreadmillIntervalsPage"]);

// A plain x. The Cross icon has a ring of its own, which drew a second ring
// inside the round button.
function CloseGlyph({ color }) {
  return (
    <View style={styles.closeGlyph}>
      <View style={[styles.closeBar, { backgroundColor: color, transform: [{ rotate: "45deg" }] }]} />
      <View style={[styles.closeBar, { backgroundColor: color, transform: [{ rotate: "-45deg" }] }]} />
    </View>
  );
}

function PauseGlyph({ color, size = 30 }) {
  return (
    <View style={[styles.pauseGlyphLarge, { height: size }]}>
      <View style={[styles.pauseBarLarge, { backgroundColor: color }]} />
      <View style={[styles.pauseBarLarge, { backgroundColor: color }]} />
    </View>
  );
}

// The run itself. The interval counts its worked-out time down and the
// distance is an estimate from the speed, since the phone cannot see the belt;
// past the time it counts over until Done. A rest counts down - "+30 sec"
// lengthens it - then gives a few seconds to speed the belt up, and the next
// interval starts by itself (Utils/treadmillSession.js). That hand-over, and
// its buzz, run in the service: the cross leaves this screen and the run goes
// on, shown in the bar above the tabs. It is ended from here, once paused.
export default function TreadmillLive({ workoutId, timeline, session, clock }) {
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t, language } = useTranslation();
  const separator = language === "en" ? "." : ",";
  const [now, setNow] = useState(() => Date.now());
  const [endConfirmVisible, setEndConfirmVisible] = useState(false);
  const [numberRowWidth, setNumberRowWidth] = useState(0);
  const busyRef = useRef(false);
  const isRunning = session.status === "running";

  useScreenAwake(true);

  useEffect(() => {
    setNow(Date.now());

    if (!isRunning) {
      return undefined;
    }

    const interval = setInterval(() => setNow(Date.now()), TICK_MS);

    return () => clearInterval(interval);
  }, [isRunning]);

  const shown = describe(session, timeline, now);

  if (!shown) {
    return <View style={styles.flex} />;
  }

  const { phase, step, next } = shown;
  const isRestPhase = phase === "rest" || phase === "ready";
  const isOver = shown.overSeconds > 0;
  const progress = stepProgress(step, shown.elapsed);

  const workoutSeconds =
    clock.bankedSeconds +
    (clock.runningSinceSeconds != null ? Math.max(0, Math.floor(now / 1000) - clock.runningSinceSeconds) : 0);

  const phaseColor = isOver
    ? theme.planned
    : phase === "ready"
      ? theme.workoutTreadmill
      : isRestPhase
        ? theme.warmup
        : theme.primaryText;
  const cardBorder = isOver ? theme.planned : phase === "ready" ? theme.workoutTreadmill : isRestPhase ? theme.warmup : theme.primary;
  const cardFill = withAlpha(cardBorder, 0.08);
  const intervals = timeline.filter((item) => item.kind === "interval");
  const currentIntervalNumber = step.kind === "interval" ? step.number : next?.kind === "interval" ? next.number : null;

  const complete = () => {
    if (busyRef.current) {
      return;
    }

    busyRef.current = true;
    Vibration.vibrate(120);
    treadmillService
      .completeCurrentStep(db, workoutId, { timeline })
      .catch((error) => console.error("Failed to complete the treadmill step:", error))
      .finally(() => {
        busyRef.current = false;
      });
  };

  const togglePause = () => {
    const action = isRunning ? treadmillService.pauseWorkout : treadmillService.resumeWorkout;

    action(db, workoutId).catch((error) => console.error("Failed to pause or resume the treadmill run:", error));
  };

  // Back to where the workout was opened from. Opened from "New workout",
  // that is the Train page under its choices, not the choices.
  const leave = () => {
    const routes = navigation.getState?.()?.routes ?? [];
    const previous = routes[routes.length - 2]?.name;

    if (!previous || CHOICE_ROUTES.has(previous)) {
      navigation.navigate("ExerciseLibraryPage");
      return;
    }

    navigation.goBack();
  };

  const endRun = () => {
    setEndConfirmVisible(false);
    treadmillService
      .finishWorkout(db, workoutId, { timeline })
      .catch((error) => console.error("Failed to end the treadmill run:", error));
  };

  // The number row: done intervals green, the current one ringed, and during a
  // rest a little bar filling up in front of the interval that comes next.
  // One line across the whole width, however many intervals: the numbers get
  // smaller when they would not fit (Utils/treadmillNumberRow).
  const restRatio = isRestPhase && step.plannedSeconds > 0 ? progress.ratio : 0;
  const rowLayout = numberRowLayout({
    width: numberRowWidth,
    count: intervals.length,
    maxNumber: intervals.reduce((highest, interval) => Math.max(highest, Number(interval.number) || 0), 0),
    withRestTrack: step.kind === "pause" && intervals.some((interval) => next?.runId === interval.runId),
  });
  const numberRow = (
    <View
      style={styles.numberRow}
      onLayout={(event) => setNumberRowWidth(Math.floor(event.nativeEvent.layout.width))}
      accessible
      accessibilityLabel={
      step.kind === "pause" && next?.kind === "interval"
        ? t("treadmill.live.restStep", { number: next.number })
        : currentIntervalNumber
          ? t("treadmill.live.stepOf", { number: currentIntervalNumber, count: intervals.length })
          : t(`treadmill.live.phase.${phase}`)
    }>
      {intervals.map((interval) => {
        const isCurrent = step.kind === "interval" && interval.runId === step.runId;
        const restBefore = step.kind === "pause" && next?.runId === interval.runId;
        const color = interval.done
          ? theme.workoutTreadmill
          : isCurrent
            ? theme.primaryText
            : theme.quietText;

        return (
          <View key={interval.runId} style={styles.numberItem}>
            {restBefore && (
              <View
                style={[
                  styles.restTrack,
                  {
                    width: rowLayout.trackWidth,
                    marginHorizontal: rowLayout.trackMargin,
                    backgroundColor: withAlpha(theme.quietText, 0.3),
                  },
                ]}
              >
                <View
                  style={[
                    styles.restFill,
                    { backgroundColor: theme.title, width: `${Math.round(restRatio * 100)}%` },
                  ]}
                />
              </View>
            )}
            <View style={[styles.numberSlot, { width: rowLayout.slotWidth }]}>
              <View
                style={[
                  styles.numberCell,
                  {
                    minWidth: rowLayout.cellWidth,
                    height: rowLayout.cellHeight,
                    borderRadius: rowLayout.cellHeight / 2,
                  },
                  isCurrent && {
                    borderColor: theme.primary,
                    backgroundColor: withAlpha(theme.primary, 0.15),
                  },
                ]}
              >
                <Text
                  style={[styles.numberText, { color, fontSize: rowLayout.fontSize }]}
                  numberOfLines={1}
                  maxFontSizeMultiplier={1}
                >
                  {interval.number}
                </Text>
              </View>
            </View>
          </View>
        );
      })}
    </View>
  );

  const bigNumber =
    phase === "ready"
      ? String(Math.ceil(shown.countdown))
      : isOver
        ? `+${formatClock(shown.overSeconds)}`
        : formatClock(Math.ceil(shown.countdown));

  let footer = null;

  if (phase === "ready") {
    footer = (
      <ThemedText style={styles.footerLine} setColor={theme.title}>
        {t("treadmill.live.speedUp")}
        {next?.number ? ` · ${t("treadmill.live.startsItself", { number: next.number })}` : ""}
      </ThemedText>
    );
  } else if (phase === "rest") {
    const previous = timeline
      .slice(0, session.stepIndex)
      .reverse()
      .find((item) => item.kind === "interval" && item.done);

    footer = previous?.actualSeconds ? (
      <ThemedText style={styles.footerLine} setColor={theme.title}>
        {t("treadmill.live.restLine", { number: previous.number, time: formatClock(previous.actualSeconds) })}
      </ThemedText>
    ) : null;
  } else {
    footer = (
      <View>
        {isOver && (
          <ThemedText style={[styles.footerLine, styles.overLine]} setColor={theme.title}>
            {t("treadmill.live.over")}
          </ThemedText>
        )}
        <View style={styles.progressRow}>
          <Text style={[styles.progressLabel, { color: theme.quietText }]}>
            {t("treadmill.live.approx", {
              distance: `${Math.round(progress.estimatedKm * 1000)} ${t("treadmill.units.m")}`,
            })}
          </Text>
          <View style={[styles.progressTrack, { backgroundColor: withAlpha(theme.quietText, 0.25) }]}>
            <View
              style={[
                styles.progressFill,
                { backgroundColor: cardBorder, width: `${Math.round(progress.ratio * 100)}%` },
              ]}
            />
          </View>
          <Text style={[styles.progressLabel, { color: theme.quietText }]}>
            {`${Math.round(step.distanceKm * 1000)} ${t("treadmill.units.m")}`}
          </Text>
        </View>
      </View>
    );
  }

  // What comes after the step being run: a rest, an interval, the cool-down,
  // or the end.
  const upcoming = timeline[session.stepIndex + 1] ?? null;
  const upcomingLabel = !upcoming
    ? t("treadmill.live.nextEnd")
    : upcoming.kind === "pause"
      ? t("treadmill.live.nextRest")
      : upcoming.kind === "interval"
        ? t("treadmill.live.nextInterval", { number: upcoming.number })
        : t("treadmill.live.nextCooldown");

  return (
    <View style={styles.flex}>
      <PageScrollView contentContainerStyle={styles.liveContent}>
        <View style={styles.liveTopBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("treadmill.live.close")}
            hitSlop={8}
            onPress={leave}
            style={[styles.roundButton, { borderColor: theme.border }]}
          >
            <CloseGlyph color={theme.quietText} />
          </Pressable>
          <View style={[styles.pill, { backgroundColor: theme.planned }]}>
            <Text style={[styles.pillText, { color: theme.textInverted }]}>{t("treadmill.live.pill")}</Text>
          </View>
          <View style={styles.liveTopSpacer} />
        </View>

        {numberRow}

        <View style={[styles.mainCard, { borderColor: cardBorder, backgroundColor: cardFill }]}>
          <View style={styles.mainCardTop}>
            <Text style={[styles.phaseLabel, { color: phaseColor }]}>
              {t(`treadmill.live.phase.${phase}`)}
              {!isRunning ? ` · ${t("treadmill.live.paused")}` : ""}
            </Text>
            <Text style={[styles.workoutClock, { color: theme.title }]}>{formatClock(workoutSeconds)}</Text>
          </View>

          <Text
            style={[styles.bigNumber, { color: phaseColor, opacity: isRunning ? 1 : 0.5 }]}
            adjustsFontSizeToFit
            numberOfLines={1}
            accessibilityLiveRegion="polite"
          >
            {bigNumber}
          </Text>

          <View style={[styles.mainCardDivider, { backgroundColor: withAlpha(cardBorder, 0.35) }]} />
          {footer}
        </View>

        <View style={styles.tileRow}>
          <View style={[styles.tile, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
            <Text style={[styles.tileValue, { color: theme.title }]}>
              {formatSpeed(step.speedKmh, separator)}
              <Text style={[styles.tileUnit, { color: theme.quietText }]}>{` ${t("treadmill.units.kmh")}`}</Text>
            </Text>
            <View style={[styles.tileDivider, { backgroundColor: theme.border }]} />
            <Text style={[styles.tileValueSmall, { color: theme.title }]}>
              {paceTextFromSpeed(step.speedKmh) ?? "–"}
              <Text style={[styles.tileUnit, { color: theme.quietText }]}>{` ${t("treadmill.units.perKm")}`}</Text>
            </Text>
          </View>

          <View style={[styles.tile, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}>
            <ThemedText style={styles.eyebrow} setColor={theme.quietText} numberOfLines={1}>
              {t("treadmill.live.next", { what: upcomingLabel })}
            </ThemedText>
            {upcoming ? (
              <>
                <Text style={[styles.tileValue, { color: theme.title }]} numberOfLines={1} adjustsFontSizeToFit>
                  {upcoming.kind === "pause"
                    ? formatClock(upcoming.plannedSeconds)
                    : `${formatKm(upcoming.distanceKm, separator)} ${t("treadmill.units.km")}`}
                </Text>
                <Text
                  style={[
                    styles.tileSub,
                    { color: upcoming.kind === "interval" ? theme.primaryText : theme.quietText },
                  ]}
                >
                  {`${formatSpeed(upcoming.speedKmh, separator)} ${t("treadmill.units.kmh")}`}
                </Text>
              </>
            ) : (
              <Checkmark width={34} height={34} color={theme.workoutTreadmill} thickness={2.4} />
            )}
          </View>
        </View>

        <View style={styles.buttonRow}>
          {!isRunning ? (
            // Paused: carry on, or end the run here. Ending is not offered
            // while it runs, so it cannot be pressed in passing on the belt.
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("treadmill.live.resume")}
                onPress={togglePause}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.pauseButton,
                  styles.outlineButton,
                  { borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Play width={34} height={34} color={theme.title} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("treadmill.live.end")}
                onPress={() => setEndConfirmVisible(true)}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.doneButton,
                  styles.outlineButton,
                  { borderColor: theme.primary, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.doneLabel, { color: theme.primaryText }]}>{t("treadmill.live.end")}</Text>
              </Pressable>
            </>
          ) : isRestPhase ? (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("treadmill.live.addRestLabel")}
                disabled={phase !== "rest"}
                onPress={() => treadmillService.addExtraRest(workoutId)}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.outlineButton,
                  { borderColor: theme.border, opacity: phase !== "rest" ? 0.4 : pressed ? 0.7 : 1 },
                ]}
              >
                <Text style={[styles.addRestValue, { color: theme.title }]}>{t("treadmill.live.addRest")}</Text>
                <Text style={[styles.addRestUnit, { color: theme.title }]}>{t("treadmill.live.addRestUnit")}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRunning ? t("treadmill.live.pause") : t("treadmill.live.resume")}
                onPress={togglePause}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.outlineButton,
                  { borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                {isRunning ? <PauseGlyph color={theme.title} /> : <Play width={34} height={34} color={theme.title} />}
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={isRunning ? t("treadmill.live.pause") : t("treadmill.live.resume")}
                onPress={togglePause}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.pauseButton,
                  styles.outlineButton,
                  { borderColor: theme.border, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                {isRunning ? <PauseGlyph color={theme.title} /> : <Play width={34} height={34} color={theme.title} />}
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("treadmill.live.done")}
                onPress={complete}
                style={({ pressed }) => [
                  styles.actionButton,
                  styles.doneButton,
                  { backgroundColor: theme.primary, opacity: pressed ? 0.85 : 1 },
                ]}
              >
                <Checkmark width={36} height={36} color={theme.textInverted} thickness={2.6} />
                <Text style={[styles.doneLabel, { color: theme.textInverted }]}>{t("treadmill.live.done")}</Text>
              </Pressable>
            </>
          )}
        </View>
      </PageScrollView>

      <ThemedConfirmModal
        visible={endConfirmVisible}
        title={t("treadmill.live.endTitle")}
        message={t("treadmill.live.endMessage")}
        confirmLabel={t("treadmill.live.endConfirm")}
        tone="danger"
        onConfirm={endRun}
        onClose={() => setEndConfirmVisible(false)}
      />
    </View>
  );
}
