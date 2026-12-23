import { StatusBar } from "expo-status-bar";
import { goHome } from "@utils/goHome";
import {
  AppState,
  TouchableOpacity,
  View,
  Vibration,
} from "react-native";
import { useState, useCallback, useEffect, useRef } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import PassThroughSvg from "@resources/Components/PassThroughSvg";

import ExerciseList from "./Components/ExerciseList/ExerciseList";
import { Alert, useColorScheme } from "react-native";
import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";

import styles from "./ResistanceStyle.js";
import useSetEditorDragging from "@resources/Components/SetEditorBar/useSetEditorDragging";
import {
  ThemedConfirmModal,
  ThemedKeyboardProtection,
  ThemedTextInput,
  ThemedView,
  ThemedText,
} from "@resources/ThemedComponents";
import {
  formatElapsedTime,
  getCurrentStoredTimestampSeconds,
  normalizeElapsedDurationSeconds,
  normalizeStoredTimestampSeconds,
} from "../../../../Utils/timeUtils";
import {
  clearActiveRestTimer,
  startActiveRestTimer,
  subscribeRestTimer,
} from "../../../../Utils/restTimerEvents";
import {
  subscribeLockScreenEdits,
  subscribeWorkoutDataChanges,
} from "@utils/workoutDataEvents";
import {
  restCountUpService,
  socialPostService,
  weightliftingService,
  workoutService,
} from "@services";
import { useAuth } from "../../../../Contexts/AuthContext";
import { useExerciseViewSettings } from "../../../../Contexts/ExerciseViewSettingsContext";
import { useTranslation } from "@localization";

//Icons:
import Checkmark from "../../../../Resources/Icons/UI-icons/Checkmark";
import ArrowDoubleDown from "../../../../Resources/Icons/UI-icons/ArrowDoubleDown";
import ArrowDoubleUp from "../../../../Resources/Icons/UI-icons/ArrowDoubleUp";
import Eye from "../../../../Resources/Icons/UI-icons/Eye";
import ChevronLeft from "../../../../Resources/Icons/UI-icons/ChevronLeft";
import ThreeDots from "../../../../Resources/Icons/UI-icons/ThreeDots";
import ScreenOn from "@resources/Icons/UI-icons/ScreenOn";
import { useWorkoutKeepAwake } from "./useWorkoutKeepAwake";

const Resistance = ({
  workout_id,
  date,
  workoutLabel,
  workoutTypeTag = null,
  workoutInstanceLabel,
  restartRequestKey,
  finishRequestKey = 0,
  onWorkoutMetadataChange,
  onOpenOptions,
}) =>  {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  const db = useSQLiteContext();
  const { user } = useAuth();
  const { collapsedExerciseView, collapsedExerciseCardLayout } =
    useExerciseViewSettings();
  const [showCollapsedSets, setShowCollapsedSets] = useState(false);
  const [finishConfirmVisible, setFinishConfirmVisible] = useState(false);
  const [startTimerConfirmVisible, setStartTimerConfirmVisible] =
    useState(false);
  const [allSetsDoneConfirmVisible, setAllSetsDoneConfirmVisible] =
    useState(false);
  const [postConfirmVisible, setPostConfirmVisible] = useState(false);
  const [postNote, setPostNote] = useState("");
  useEffect(() => {
    if (collapsedExerciseCardLayout === "classic") {
      setShowCollapsedSets(true);
      return;
    }

    if (collapsedExerciseView === "progressOnly") {
      setShowCollapsedSets(false);
    }
  }, [collapsedExerciseCardLayout, collapsedExerciseView]);

  const [refreshing, set_refreshing] = useState(0);
  const [showCompletedExercises, setShowCompletedExercises] = useState(true);
  const [expansionAction, setExpansionAction] = useState(null);
  const [isReorderingExercises, setIsReorderingExercises] = useState(false);
  // A finger is dragging the reps carousel over the keyboard: this page does
  // not scroll with it, however far up or down it wanders.
  const setEditorDragging = useSetEditorDragging();
  const [exerciseCount, setExerciseCount] = useState(0);
  // BUG-13: finishing a workout changed nothing on screen except the
  // play/pause button disappearing. The most important action in the app
  // ended with no acknowledgement at all, so it now hands back what was
  // recorded - either on its own, or above the share prompt when that is on.
  const [finishedSummary, setFinishedSummary] = useState(null);
  const [finishedSummaryVisible, setFinishedSummaryVisible] = useState(false);

  const [totalSets, set_totalSets] = useState(0);
  const [doneSets, set_doneSets] = useState(0);

  //Workout timer state:
  const [original_start_time, set_original_start_time] = useState(null);
  const [timer_start, set_timer_start] = useState(null);
  const [elapsed_time, set_elapsed_time] = useState(0);
  const [isDone, set_isDone] = useState(false);
  const [isRunning, set_isRunning] = useState(false);
  const [activeRestTimer, setActiveRestTimer] = useState(null);
  const [workoutTick, setWorkoutTick] = useState(() =>
    getCurrentStoredTimestampSeconds()
  );
  const timerStartRef = useRef(null);
  const elapsedTimeRef = useRef(0);
  const { keepAwakeEnabled, toggleKeepAwake } = useWorkoutKeepAwake({
    isRunning,
    isDone,
  });
  // Whether the timer and the set counts have been read since the screen
  // opened - a finish asked for from the lock screen waits for both, or it
  // would finish with no time and never ask about the post.
  const [timerLoaded, setTimerLoaded] = useState(false);
  const [setSummaryLoaded, setSetSummaryLoaded] = useState(false);
  const handledFinishRequestRef = useRef(0);
  const wasAllSetsDoneRef = useRef(false);

  const normalizeTimerStartValue = (value) =>
    normalizeStoredTimestampSeconds(value);

  const refresh = () => {
    set_refreshing(prev => prev + 1);
  }

  useEffect(() => {
    timerStartRef.current = timer_start;
  }, [timer_start]);

  useEffect(() => {
    elapsedTimeRef.current = elapsed_time;
  }, [elapsed_time]);

  useEffect(() => {
    return subscribeRestTimer((timer) => {
      setActiveRestTimer(
        Number(timer?.workoutId) === Number(workout_id) ? timer : null
      );
    });
  }, [workout_id]);

  // A set ticked off, or its weight moved, on the lock screen was written
  // without this screen: it reads its sets and counts again, so the change
  // is there when you look.
  useEffect(() => {
    return subscribeLockScreenEdits((edit) => {
      if (Number(edit?.workoutId) === Number(workout_id)) {
        set_refreshing((prev) => prev + 1);
      }
    });
  }, [workout_id]);

  const persistCurrentTimerState = useCallback(async () => {
    await workoutService.persistWorkoutTimerState(db, {
      workoutId: workout_id,
      timerStart: timerStartRef.current,
      elapsedTime: elapsedTimeRef.current,
    });
  }, [db, workout_id]);


  // Both counters from one query. There used to be one loader per counter,
  // each asking getStrengthWorkoutSummary the same question and keeping one
  // field of the answer, so every place that wanted both ran it twice.
  const loadSetSummary = useCallback(async () => {
    try {
      const result = await weightliftingService.getStrengthWorkoutSummary(
        db,
        workout_id
      );

      set_totalSets(result.totalSets);
      set_doneSets(result.doneSets);
      setSetSummaryLoaded(true);
    } catch (err) {
      console.error("Failed to load the set counts for this workout:", err);
    }
  }, [db, workout_id]);

  // The header used to hold whatever the counts were when the screen was last
  // focused, so adding a set left it saying 0 / 1 with two sets on screen.
  const handleWorkoutMetadataChange = useCallback(() => {
    loadSetSummary();
    onWorkoutMetadataChange?.();
  }, [loadSetSummary, onWorkoutMetadataChange]);


  // The clock as it is stored. Read when the page gets focus, and when a
  // workout row is written elsewhere: the pause button in the bar above the
  // tabs pauses this workout without this screen (workoutPlayerService), and
  // a screen still holding the running clock would write it back when the app
  // goes to the background.
  const timerReadRef = useRef(0);
  const readStoredTimer = useCallback(
    async (isActive = () => true) => {
      const read = ++timerReadRef.current;
      const row = await workoutService.getWorkoutTimerState(db, workout_id);

      // An older read that lands after a newer one is not shown.
      if (!isActive() || read !== timerReadRef.current || !row) {
        return;
      }

      const nextIsDone = Number(row.done) === 1;
      const resolvedTimerStart = normalizeTimerStartValue(row.timer_start);
      const resolvedElapsedTime = normalizeElapsedDurationSeconds(row.elapsed_time, 0);

      timerStartRef.current = resolvedTimerStart;
      elapsedTimeRef.current = resolvedElapsedTime;
      set_isRunning(resolvedTimerStart !== null && !nextIsDone);
      set_isDone(nextIsDone);
      set_original_start_time(normalizeStoredTimestampSeconds(row.original_start_time));
      set_timer_start(resolvedTimerStart);
      set_elapsed_time(resolvedElapsedTime);
      setTimerLoaded(true);
    },
    [db, workout_id]
  );

  useEffect(
    () =>
      subscribeWorkoutDataChanges((scope) => {
        if (scope === "workouts") {
          readStoredTimer().catch((error) =>
            console.error("Failed to read the workout clock again:", error)
          );
        }
      }),
    [readStoredTimer]
  );

  //Focus coming back to the page
  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      
      loadSetSummary();

      const reload = async () => {
          const row = await workoutService.getWorkoutTimerState(db, workout_id);
          const nextIsDone = Number(row.done) === 1;
          const resolvedOriginalStartTime = normalizeStoredTimestampSeconds(
            row.original_start_time
          );
          const resolvedTimerStart = normalizeTimerStartValue(row.timer_start);
          const resolvedElapsedTime = normalizeElapsedDurationSeconds(
            row.elapsed_time,
            0
          );

          if (!isActive) {
            return;
          }

          set_isRunning(resolvedTimerStart !== null && !nextIsDone);
          set_isDone(nextIsDone);
          set_original_start_time(resolvedOriginalStartTime);
          set_timer_start(resolvedTimerStart);
          set_elapsed_time(resolvedElapsedTime);
          setTimerLoaded(true);
      }
      void reload();

      return () => {
        isActive = false;
      };
    }, [db, workout_id])
  );  

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "inactive" || nextAppState === "background") {
        persistCurrentTimerState();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [persistCurrentTimerState]);

  useEffect(() => {
    return () => {
      persistCurrentTimerState();
    };
  }, [persistCurrentTimerState]);

  useEffect(() => {
    loadSetSummary();
  }, [refreshing, loadSetSummary]);

  // The clock's own second hand. It used to advance by bumping
  // `refreshing`, which is the same signal that tells the exercise list to
  // re-read itself from SQLite - so a running workout re-loaded every
  // exercise and every set once a second, and handed every row a new object
  // identity, to move one digit. `refreshing` is now bumped only by actual
  // changes: a set ticked off, added, deleted or edited, all of which
  // already call updateUI.
  useEffect(() => {
    if (!isRunning) {
      return undefined;
    }

    setWorkoutTick(getCurrentStoredTimestampSeconds());

    const interval = setInterval(() => {
      setWorkoutTick(getCurrentStoredTimestampSeconds());
    }, 1000);

    return () => clearInterval(interval);
  }, [isRunning, timer_start]);

  // The workout tick only runs while the workout is running, so the rest
  // countdown gets its own second hand.
  const [restTick, setRestTick] = useState(() =>
    getCurrentStoredTimestampSeconds()
  );

  useEffect(() => {
    if (!activeRestTimer) {
      return;
    }

    setRestTick(getCurrentStoredTimestampSeconds());

    const interval = setInterval(() => {
      setRestTick(getCurrentStoredTimestampSeconds());
    }, 1000);

    return () => clearInterval(interval);
  }, [activeRestTimer]);

  const computeCurrentElapsed = (
    nowSeconds = getCurrentStoredTimestampSeconds()
  ) => {
      const resolvedTimerStart = normalizeTimerStartValue(timer_start);

      if (resolvedTimerStart === null) return 0;

      return Math.max(0, nowSeconds - resolvedTimerStart);
  };

  const updateElapsed = async () => {
      const newElapsed = normalizeElapsedDurationSeconds(
          elapsed_time + computeCurrentElapsed(),
          0
      );

      elapsedTimeRef.current = newElapsed;
      timerStartRef.current = null;
      set_timer_start(null);
      set_elapsed_time(newElapsed);

      await workoutService.persistWorkoutTimerState(db, {
          workoutId: workout_id,
          timerStart: null,
          elapsedTime: newElapsed,
      });

      return newElapsed;
  };

  const startWorkout = async () => {
    const row = await workoutService.getWorkoutOriginalStartTime(db, workout_id);

    //Miliseconds since 1. januar 1970 at 00:00:00 UTC
    const start_time = getCurrentStoredTimestampSeconds();
    const isFreshStart = row.original_start_time === null;

    if(isFreshStart){
        set_original_start_time(start_time);
        await workoutService.setWorkoutOriginalStartTime(db, {
            workoutId: workout_id,
            startTime: start_time,
        });
    } 

    await workoutService.persistWorkoutTimerState(db, {
      workoutId: workout_id,
      timerStart: start_time,
      elapsedTime: elapsed_time,
    });

    if (isFreshStart) {
      workoutService.notifyWorkoutStartedInBackground(db, {
        workoutId: workout_id,
        startedAt: start_time,
      });
    }

    timerStartRef.current = start_time;
    set_isRunning(true);
    set_timer_start(start_time);
    Vibration.vibrate(500);
  };

  const handleRestTimerStart = useCallback((timer) => {
    if (!isRunning || isDone) {
      return;
    }

    const startedAt = getCurrentStoredTimestampSeconds();

    startActiveRestTimer({
      ...timer,
      workoutId: workout_id,
      startedAt,
      navigationTarget: {
        workout_id,
        workout_label: workoutInstanceLabel ?? "Resistance",
        workout_type: "Resistance",
        date,
      },
    });
  }, [date, isDone, isRunning, workoutInstanceLabel, workout_id]);

  const handleRestTimerCancel = useCallback((setId) => {
    if (Number(activeRestTimer?.setId) === Number(setId)) {
      clearActiveRestTimer(activeRestTimer.id);
    }
  }, [activeRestTimer]);

  const pauseWorkout = async () => {
      if (activeRestTimer) {
        clearActiveRestTimer(activeRestTimer.id);
      }
      // A rest being counted up stops with the clock, and is written: the
      // pause is not rest between sets (Utils/restCountUp.js).
      void restCountUpService.finishRestCountUp(db, { workoutId: workout_id });
      set_isRunning(false);
      const newElapsed = await updateElapsed();
      set_timer_start(null);
      set_elapsed_time(newElapsed);
      Vibration.vibrate([0, 100, 100, 100]);
  };

  const endWorkout = async () => {
    const finalElapsed = normalizeElapsedDurationSeconds(
      elapsed_time + (timer_start ? computeCurrentElapsed() : 0),
      0
    );

    elapsedTimeRef.current = finalElapsed;
    timerStartRef.current = null;
    if (activeRestTimer) {
      clearActiveRestTimer(activeRestTimer.id);
    }
    set_isRunning(false);
    set_isDone(true);
    set_timer_start(null);
    set_elapsed_time(finalElapsed);

    try {
      await workoutService.finishWorkout(db, {
        workoutId: workout_id,
        elapsedTime: finalElapsed,
        createPost: false,
      });

      refresh();

      const summary = {
        duration: formatElapsedTime(finalElapsed),
        sets: resolvedDoneSets,
        exercises: exerciseCount,
      };

      setFinishedSummary(summary);

      const offeredPost = await offerToPostSummary();

      if (!offeredPost) {
        setFinishedSummaryVisible(true);
      }
    } catch (error) {
      console.error("Failed to finish workout:", error);
    }
  };

  const summaryLine = (summary) =>
    summary
      ? t("workout.session.summary", {
          duration: summary.duration,
          sets: t("common.sets", { count: summary.sets }),
          exercises: t("common.exercises", { count: summary.exercises }),
        })
      : "";

  // Posting used to happen silently on finish. Now the user is asked, unless
  // they have turned workout posts off in settings.
  // Returns whether the share prompt was put on screen, so the caller knows
  // whether the finish still needs an acknowledgement of its own.
  const offerToPostSummary = async () => {
    if (!user?.id) {
      return false;
    }

    // Nothing was recorded, so there is nothing to share. The service refuses
    // it too; this is so the question is never asked in the first place.
    if (resolvedDoneSets <= 0) {
      return false;
    }

    try {
      const postMode = await socialPostService.getWorkoutSummaryPostMode({
        user,
      });

      if (postMode === socialPostService.WORKOUT_SUMMARY_POST_MODES.OFF) {
        return false;
      }

      setPostNote("");
      setPostConfirmVisible(true);
      return true;
    } catch (error) {
      console.error("Could not read the workout post setting:", error);
      return false;
    }
  };

  // The post waits in the sync queue behind the upload that finishing the
  // workout has just started, so waiting for it here kept the sheet on
  // "Posting..." for as long as all of that took. It goes on in the
  // background instead, and Home - where this takes you - shows how it is
  // getting on, with a way to try again if it fails.
  const postWorkoutSummary = () => {
    workoutService.postWorkoutSummaryInBackground(db, {
      workoutId: workout_id,
      note: postNote,
    });
    setPostConfirmVisible(false);
    goHome(navigation);
  };

  // Restart puts the workout back to before it was started: every set not
  // done, and the timer at nothing. Only the timer used to go - the sets stayed
  // ticked, so a second start was a started workout with its sets already
  // done, and one whose sets were all ticked asked "stop the timer and finish?"
  // the moment it was started again.
  const restartWorkout = async () => {
    // The rest stops at once, not after the writes.
    if (activeRestTimer) {
      clearActiveRestTimer(activeRestTimer.id);
    }

    // Sets and timer in one transaction: it restarts all of it or none.
    try {
      await weightliftingService.restartStrengthWorkout(db, workout_id);
    } catch (error) {
      console.error("Failed to restart the workout:", error);
      // Nothing was written, so the screen stays as it is - the person
      // confirmed a restart, and has to hear that it did not happen.
      Alert.alert(
        t("workout.page.restartFailedTitle"),
        t("workout.page.restartFailedMessage")
      );
      refresh();
      return;
    }

    // Before the render: a trip to the background in between persists the
    // clock from these, and must not write the old start back over the reset.
    timerStartRef.current = null;
    elapsedTimeRef.current = 0;
    wasAllSetsDoneRef.current = false;
    setAllSetsDoneConfirmVisible(false);
    setStartTimerConfirmVisible(false);
    setFinishConfirmVisible(false);
    set_original_start_time(null);
    set_timer_start(null);
    set_elapsed_time(0);
    set_isRunning(false);
    set_isDone(false);
    refresh();
  };

  useEffect(() => {
    if (!restartRequestKey) {
      return;
    }

    restartWorkout();
  }, [restartRequestKey]);

  // "Afslut" on the lock-screen card: tapping it there was the question, so
  // the workout finishes without asking again - and then asks about the post,
  // as finishing here does.
  useEffect(() => {
    if (
      !finishRequestKey ||
      !timerLoaded ||
      !setSummaryLoaded ||
      handledFinishRequestRef.current === finishRequestKey
    ) {
      return;
    }

    handledFinishRequestRef.current = finishRequestKey;

    if (isDone || original_start_time === null) {
      return;
    }

    // And "all sets done - finish?" is not asked on top of it.
    wasAllSetsDoneRef.current = true;
    setAllSetsDoneConfirmVisible(false);
    void endWorkout();
  }, [finishRequestKey, timerLoaded, setSummaryLoaded]);

  const primaryColor = theme.primary ?? theme.iconColor ?? theme.text;

  const primaryTextColor = theme.primaryText ?? theme.primary;
  const secondaryColor = theme.secondary ?? primaryColor;
  const cardSurface = theme.cardBackground ?? theme.background;
  const cardBorder = theme.cardBorder ?? theme.iconColor ?? theme.text;
  const titleColor = theme.title ?? theme.text;
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;
  const invertedText = theme.textInverted ?? theme.background;

  const currentElapsed = normalizeElapsedDurationSeconds(
    elapsed_time + computeCurrentElapsed(workoutTick),
    0
  );
  const resolvedTotalSets = Math.max(Number(totalSets) || 0, 0);
  const resolvedDoneSets = Math.max(Number(doneSets) || 0, 0);

  const primaryActionTitle = isRunning
    ? t("workout.session.pause")
    : original_start_time !== null
      ? t("workout.session.continue")
      : t("workout.session.start");
  const primaryActionHandler = isRunning ? pauseWorkout : startWorkout;
  const showFinishButton = !isDone && original_start_time !== null;

  const confirmEndWorkout = () => {
    setFinishConfirmVisible(true);
  };

  // Completing a set on a workout that was never started is almost always a
  // forgotten start, so offer the timer instead of silently logging without it.
  const handleSetCompleted = useCallback(() => {
    if (isRunning || isDone || original_start_time !== null) {
      return;
    }

    if (resolvedDoneSets > 0) {
      return;
    }

    setAllSetsDoneConfirmVisible(false);
    setStartTimerConfirmVisible(true);
  }, [isDone, isRunning, original_start_time, resolvedDoneSets]);

  // Completing the only set of a workout used to raise both prompts in a row,
  // and they contradicted each other: "Stop the timer and finish the workout?"
  // followed, after Keep going, by "the workout timer has not been started".
  // The start-timer question comes first, so the finish question waits until
  // there is a timer to stop.
  const hasWorkoutStarted = isRunning || original_start_time !== null;

  useEffect(() => {
    const allSetsDone =
      resolvedTotalSets > 0 && resolvedDoneSets >= resolvedTotalSets;

    if (!allSetsDone) {
      wasAllSetsDoneRef.current = false;
      return;
    }

    if (!hasWorkoutStarted || wasAllSetsDoneRef.current) {
      return;
    }

    wasAllSetsDoneRef.current = true;

    if (!isDone) {
      setAllSetsDoneConfirmVisible(true);
    }
  }, [
    hasWorkoutStarted,
    isDone,
    resolvedDoneSets,
    resolvedTotalSets,
  ]);

  const restRemaining = activeRestTimer
    ? Math.max(0, activeRestTimer.endsAt - restTick)
    : 0;
  const isResting = restRemaining > 0;
  const elapsedDisplay = formatElapsedTime(currentElapsed);
  const restDisplay = formatElapsedTime(restRemaining);

  const primaryTimerDisplay = isResting ? restDisplay : elapsedDisplay;
  // "00:00" fits at 52. "1:00:00" does not, and "10:00:00" is wider
  // still. Stepping by length keeps the digits from resizing as they roll
  // over, which continuous auto-fitting would do once a second.
  const timerFontSize =
    primaryTimerDisplay.length >= 8
      ? 36
      : primaryTimerDisplay.length >= 7
        ? 42
        : 52;
  const secondaryTimerLabel = isResting
    ? t("workout.session.timerTotal")
    : t("workout.session.timerRest");
  const secondaryTimerDisplay = isResting ? elapsedDisplay : restDisplay;

  const setsProgress =
    resolvedTotalSets > 0
      ? Math.min(1, Math.max(0, resolvedDoneSets / resolvedTotalSets))
      : 0;
  const navButtonBackground =
    colorScheme === "dark" ? "rgba(255,255,255,0.06)" : "rgba(15,17,22,0.05)";
  const progressTrackColor =
    colorScheme === "dark" ? "rgba(255,255,255,0.08)" : "rgba(15,17,22,0.08)";
  const glowOpacity = colorScheme === "dark" ? 0.22 : 0.12;

  return (
    <ThemedView safe={false} style={{ flex: 1 }}>
      <View
        style={[
          styles.statusBarStrip,
          { height: insets.top, backgroundColor: theme.background },
        ]}
      />

      <View style={[styles.topArea, { backgroundColor: cardSurface }]}>
        <PassThroughSvg
          style={styles.topGlow}
          width={280}
          height={230}
        >
          <Defs>
            <RadialGradient id="workoutGlow" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={primaryColor} stopOpacity={glowOpacity} />
              <Stop offset="72%" stopColor={primaryColor} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width={280} height={230} fill="url(#workoutGlow)" />
        </PassThroughSvg>

        <View style={styles.navRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("common.goBack")}
            hitSlop={10}
            onPress={() => navigation.goBack()}
            style={[styles.navButton, { backgroundColor: navButtonBackground }]}
          >
            <ChevronLeft width={18} height={18} color={titleColor} thickness={2} />
          </TouchableOpacity>

          {/* The workout's type, when the title is something else - a name the
              app gave it after its exercises ("Push"), or one somebody typed.
              This slot used to sit beside the title and read "Named Push after
              your exercises"; since #294 that sentence stood there on every
              strength workout and, too wide to shrink, pushed the options
              button off the screen. The type is a line above the title now,
              in the title's own column, and the buttons never shrink. */}
          <View style={styles.navTitleGroup}>
            {workoutTypeTag ? (
              <ThemedText
                style={styles.navTypeTag}
                setColor={primaryTextColor}
                numberOfLines={1}
              >
                {workoutTypeTag}
              </ThemedText>
            ) : null}

            <ThemedText
              style={styles.navTitle}
              setColor={titleColor}
              numberOfLines={1}
            >
              {workoutLabel ?? t("workout.page.fallbackTitle")}
            </ThemedText>
          </View>

          {!isDone && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("workout.session.keepAwake")}
              accessibilityState={{ selected: keepAwakeEnabled }}
              hitSlop={{ top: 10, bottom: 10, left: 5, right: 5 }}
              onPress={toggleKeepAwake}
              style={[
                styles.navButton,
                {
                  backgroundColor: keepAwakeEnabled
                    ? withAlpha(primaryColor, 0.16)
                    : navButtonBackground,
                },
              ]}
            >
              <ScreenOn
                width={18}
                height={18}
                on={keepAwakeEnabled}
                color={keepAwakeEnabled ? primaryTextColor : quietText}
              />
            </TouchableOpacity>
          )}

          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("workout.session.options")}
            hitSlop={10}
            onPress={onOpenOptions}
            style={[styles.navButton, { backgroundColor: navButtonBackground }]}
          >
            <ThreeDots width={18} height={18} color={quietText} />
          </TouchableOpacity>
        </View>

        <View style={styles.timerRow}>
          {/* The clock gains two characters the moment a workout passes an
              hour - "59:59" becomes "1:00:00" - and at 52 px that was wide
              enough to push the pause and finish buttons off the right edge.
              Somebody who left a workout running could no longer end it.
              The size steps down with the length instead. */}
          <ThemedText
            style={[styles.timerValue, { fontSize: timerFontSize }]}
            setColor={isResting ? primaryColor : titleColor}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {primaryTimerDisplay}
          </ThemedText>

          <View style={styles.timerMeta}>
            <View style={styles.timerMetaRow}>
              <ThemedText style={styles.timerMetaLabel} setColor={quietText}>
                {secondaryTimerLabel}
              </ThemedText>
              <ThemedText
                style={styles.timerMetaValue}
                setColor={isResting ? titleColor : quietText}
              >
                {secondaryTimerDisplay}
              </ThemedText>
            </View>

            <View style={styles.timerMetaRow}>
              <ThemedText style={styles.timerMetaLabel} setColor={quietText}>
                {t("workout.session.sets")}
              </ThemedText>
              <ThemedText style={styles.timerMetaValue} setColor={primaryTextColor}>
                {resolvedDoneSets}
                <ThemedText style={styles.timerMetaTotal} setColor={quietText}>
                  {` / ${resolvedTotalSets}`}
                </ThemedText>
              </ThemedText>
            </View>
          </View>

          <View style={styles.timerSpacer} />

          {!isDone && (
            <View style={styles.timerActions}>
              <TouchableOpacity
                activeOpacity={0.86}
                accessibilityRole="button"
                accessibilityLabel={primaryActionTitle}
                onPress={primaryActionHandler}
                style={[
                  styles.timerActionButton,
                  isRunning
                    ? { backgroundColor: primaryColor }
                    : { backgroundColor: withAlpha(primaryColor, 0.18) },
                ]}
              >
                {isRunning ? (
                  <View style={styles.timerPauseIcon}>
                    <View
                      style={[styles.timerPauseBar, { backgroundColor: invertedText }]}
                    />
                    <View
                      style={[styles.timerPauseBar, { backgroundColor: invertedText }]}
                    />
                  </View>
                ) : (
                  <View
                    style={[styles.timerPlayIcon, { borderLeftColor: primaryColor }]}
                  />
                )}
              </TouchableOpacity>

              {showFinishButton && (
                <TouchableOpacity
                  activeOpacity={0.86}
                  accessibilityRole="button"
                  accessibilityLabel={t("workout.session.finish")}
                  onPress={confirmEndWorkout}
                  style={[
                    styles.timerActionButton,
                    { backgroundColor: secondaryColor },
                  ]}
                >
                  <Checkmark
                    width={19}
                    height={19}
                    color={invertedText}
                    thickness={2.8}
                  />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>

        <View style={styles.topAreaSpacer} />

        <View style={[styles.progressTrack, { backgroundColor: progressTrackColor }]}>
          <View
            style={[
              styles.progressFill,
              {
                width: `${setsProgress * 100}%`,
                backgroundColor: primaryColor,
              },
            ]}
          />
        </View>
      </View>

      <ThemedKeyboardProtection
        scroll
        bottomOffset={96}
        scrollViewProps={{ scrollEnabled: !isReorderingExercises && !setEditorDragging }}
      >
        <View style={styles.toolbar}>
          <View style={styles.toolbarLabel}>
            <ThemedText style={styles.toolbarLabelText} setColor={quietText}>
              {t("workout.session.exercisesLabel")}{" "}
              <ThemedText style={styles.toolbarLabelNumber} setColor={primaryTextColor}>
                {exerciseCount}
              </ThemedText>
            </ThemedText>
          </View>

          <View style={styles.toolbarActions}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: showCollapsedSets }}
              accessibilityLabel={
                showCollapsedSets
                  ? t("workout.session.hideSetDetails")
                  : t("workout.session.showSetDetails")
              }
              onPress={() => setShowCollapsedSets((current) => !current)}
              style={[
                styles.toolbarButton,
                showCollapsedSets
                  ? {
                      backgroundColor: withAlpha(primaryColor, 0.14),
                      borderColor: withAlpha(primaryColor, 0.45),
                    }
                  : {
                      backgroundColor: cardSurface,
                      borderColor: cardBorder,
                    },
              ]}
            >
              <Eye width={24} height={24} color={primaryTextColor} />
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.toolbarButton,
                {
                  backgroundColor: cardSurface,
                  borderColor: cardBorder,
                },
              ]}
              onPress={() => {
                setExpansionAction({
                  type: "expand",
                  key: Date.now(),
                });
              }}
            >
              <ArrowDoubleDown width={24} height={24} color={primaryTextColor} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.toolbarButton,
                {
                  backgroundColor: cardSurface,
                  borderColor: cardBorder,
                },
              ]}
              onPress={() => {
                setExpansionAction({
                  type: "collapse",
                  key: Date.now(),
                });
              }}
            >
              <ArrowDoubleUp width={24} height={24} color={primaryTextColor} />
            </TouchableOpacity>

            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: showCompletedExercises }}
              accessibilityLabel={
                showCompletedExercises
                  ? t("workout.session.hideFinishedExercises")
                  : t("workout.session.showFinishedExercises")
              }
              onPress={() => setShowCompletedExercises((current) => !current)}
              style={[
                styles.toolbarButton,
                showCompletedExercises
                  ? {
                      backgroundColor: withAlpha(primaryColor, 0.14),
                      borderColor: withAlpha(primaryColor, 0.45),
                    }
                  : {
                      backgroundColor: cardSurface,
                      borderColor: cardBorder,
                    },
              ]}
            >
              <Checkmark
                width={22}
                height={22}
                color={primaryTextColor}
                thickness={2.6}
              />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.workingSets}>
          <ExerciseList
            workout_id={workout_id}
            refreshing={refreshing}
            updateUI={refresh}
            showCompletedExercises={showCompletedExercises}
            expansionAction={expansionAction}
            onReorderDragChange={setIsReorderingExercises}
            onRestTimerStart={handleRestTimerStart}
            onRestTimerCancel={handleRestTimerCancel}
            onWorkoutMetadataChange={handleWorkoutMetadataChange}
            onExerciseCountChange={setExerciseCount}
            onSetCompleted={handleSetCompleted}
            collapsedSetsVisible={showCollapsedSets}
            collapsedCardLayout={collapsedExerciseCardLayout}
            isWorkoutDone={isDone}
          />
        </View>

      </ThemedKeyboardProtection>

      <ThemedConfirmModal
        visible={finishConfirmVisible}
        title={t("workout.session.finishTitle")}
        message={t("workout.session.finishMessage")}
        confirmLabel={t("workout.session.finishConfirm")}
        tone="positive"
        onConfirm={() => {
          setFinishConfirmVisible(false);
          void endWorkout();
        }}
        onClose={() => setFinishConfirmVisible(false)}
      />

      <ThemedConfirmModal
        visible={allSetsDoneConfirmVisible}
        title={t("workout.session.allDoneTitle")}
        message={
          isRunning
            ? t("workout.session.allDoneStopTimer")
            : t("workout.session.allDoneFinish")
        }
        confirmLabel={t("workout.session.finish")}
        cancelLabel={t("workout.session.keepGoing")}
        tone="positive"
        onConfirm={() => {
          setAllSetsDoneConfirmVisible(false);
          void endWorkout();
        }}
        onClose={() => setAllSetsDoneConfirmVisible(false)}
      />

      <ThemedConfirmModal
        visible={postConfirmVisible}
        title={t("workout.session.finishedTitle")}
        message={t("workout.session.postMessage", {
          summary: summaryLine(finishedSummary),
        })}
        confirmLabel={t("workout.session.postConfirm")}
        cancelLabel={t("workout.session.keepPrivate")}
        tone="positive"
        onConfirm={postWorkoutSummary}
        onClose={() => setPostConfirmVisible(false)}
      >
        <ThemedTextInput
          value={postNote}
          onChangeText={setPostNote}
          placeholder={t("workout.session.postNotePlaceholder")}
          multiline
          inputStyle={styles.postNoteInput}
        />
      </ThemedConfirmModal>

      <ThemedConfirmModal
        visible={finishedSummaryVisible}
        title={t("workout.session.finishedTitle")}
        message={summaryLine(finishedSummary)}
        confirmLabel={t("common.done")}
        cancelLabel=""
        tone="positive"
        onConfirm={() => setFinishedSummaryVisible(false)}
        onClose={() => setFinishedSummaryVisible(false)}
      />

      <ThemedConfirmModal
        visible={startTimerConfirmVisible}
        title={t("workout.session.startTimerTitle")}
        message={t("workout.session.startTimerMessage")}
        confirmLabel={t("workout.session.startTimerConfirm")}
        cancelLabel={t("workout.session.notNow")}
        tone="positive"
        onConfirm={() => {
          setStartTimerConfirmVisible(false);
          void startWorkout();
        }}
        onClose={() => setStartTimerConfirmVisible(false)}
      />

      <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
    </ThemedView>
  );
}

export default Resistance;
