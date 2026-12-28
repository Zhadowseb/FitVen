import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  PanResponder,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { useColorScheme } from "react-native";
import { useSQLiteContext } from "expo-sqlite";

import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import styles from "./ExerciseRowStyle.js";
import SetList from "./SetList/SetList";

import Note from "@resources/Icons/UI-icons/Note";
import Expand from "@resources/Icons/UI-icons/Expand";
import Plus from "@resources/Icons/UI-icons/Plus";

import {
  ThemedConfirmModal,
  ThemedText,
} from "@resources/ThemedComponents";
import { useTranslation } from "@localization";
import PanelSettingsModal from "./PanelSettingsModal";
import ExerciseCardActions from "./ExerciseCardActions";
import ExerciseHistorySheet from "./ExerciseHistorySheet";
import ExerciseName from "./ExerciseName";
import ExerciseNotePanel from "./ExerciseNotePanel";
import WeightModeTabs from "./WeightModeTabs";
import UndoToast from "./SetList/UndoToast";
import { nameRow } from "./exerciseNameRule";
import { hasNoteText } from "./exerciseNoteRule";
import { setStatusLabel } from "./exerciseSetStatus";
import { shouldStoreExpandedHeight } from "./expandedHeightRule";
import useExerciseHistorySheet from "./useExerciseHistorySheet";
import { weightliftingService } from "@services";
import { lastHistoryWeight } from "@utils/exerciseHistoryTable";
import { orderSetsForDisplay } from "@utils/setTypes";
import {
  PER_SIDE,
  formatWeightNumber,
  pickTabWeight,
  weightModeOf,
} from "@utils/weightMode";
import { getWeightStep } from "@utils/weightStep";
import { cardPressAction } from "@utils/cardPress";
import { mixHexColors } from "@utils/colorMix";
import { useExerciseViewSettings } from "@contexts/ExerciseViewSettingsContext";
import ReanimatedAnimated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";

import { EXERCISE_COLLAPSE_DURATION_MS } from "../../exerciseCollapseAnimation";
import CollapsedSetSummary, {
  ClassicSetSummary,
  SetProgressDots,
} from "./CollapsedSetSummary";

const REORDER_LONG_PRESS_DELAY_MS = 320;
const REORDER_MOVE_CANCEL_DISTANCE = 10;
const PRESS_SUPPRESSION_MS = 250;
// How long a switch between per side and both sides can be taken back (4d).
const WEIGHT_MODE_UNDO_MS = 5000;

const ExerciseRow = ({
  exercise,
  // The workout this card is shown in, so "last time" means the session
  // before this one - not the most recent one overall.
  workoutId = null,
  isExpanded,
  onToggleExpanded,
  onAddSet,
  updateUI,
  onToggleSet,
  updateWeight,
  onDragStart,
  onDragMove,
  onDragEnd,
  onWorkoutMetadataChange,
  collapsedSetsVisible = true,
  collapsedCardLayout = "compact",
  // A finished workout shows how its weights were written, but is not
  // converted from here.
  isWorkoutDone = false,
  // Where the workout's clock and set count end, from the top of the screen.
  topAreaBottom = null,
}) => {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();

  const [visibleColumns, setVisibleColumns] = useState(exercise.visibleColumns);
  const [exerciseNote, setExerciseNote] = useState(exercise.note ?? "");
  const [panelModalVisible, setPanelModalVisible] = useState(false);
  // The note's area under the header. The history opens as a sheet over the
  // workout instead.
  const [notePanelOpen, setNotePanelOpen] = useState(false);
  // What is being written, for the note's badge: it follows the words and does
  // not wait for them to be saved. Null when nothing is.
  const [noteDraft, setNoteDraft] = useState(null);
  const [previousNote, setPreviousNote] = useState(null);
  const { fontScale } = useWindowDimensions();
  const [addingSet, setAddingSet] = useState(false);
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [restUnitRequestKey, setRestUnitRequestKey] = useState(0);
  // The switch just made, while it can still be taken back (4d).
  const [weightModeUndo, setWeightModeUndo] = useState(null);
  const [switchingWeightMode, setSwitchingWeightMode] = useState(false);
  const weightModeUndoTimerRef = useRef(null);
  // The expanded section stays mounted until the collapse has played out, and
  // its height is animated directly instead of relying on layout animations.
  const [isSectionMounted, setIsSectionMounted] = useState(isExpanded);
  const [expandedHeight, setExpandedHeight] = useState(0);
  const expandProgress = useSharedValue(isExpanded ? 1 : 0);
  const addingSetRef = useRef(false);
  const dragActiveRef = useRef(false);
  const dragStartPageYRef = useRef(null);
  const latestTouchPageYRef = useRef(null);
  const longPressTimeoutRef = useRef(null);
  const pressSuppressionTimeoutRef = useRef(null);
  const suppressNextPressRef = useRef(false);
  const onDragStartRef = useRef(onDragStart);
  const onDragMoveRef = useRef(onDragMove);
  const onDragEndRef = useRef(onDragEnd);

  const db = useSQLiteContext();
  const historySheet = useExerciseHistorySheet(db, {
    exerciseId: exercise.exercise_id,
    exerciseName: exercise.exercise_name,
    isCardOpen: isExpanded,
  });
  const { collapsedExerciseView } = useExerciseViewSettings();
  const usesClassicCollapsedCard = collapsedCardLayout === "classic";

  useEffect(() => {
    onDragStartRef.current = onDragStart;
    onDragMoveRef.current = onDragMove;
    onDragEndRef.current = onDragEnd;
  }, [onDragEnd, onDragMove, onDragStart]);

  const getTouchPageY = (event) => {
    const nativeEvent = event?.nativeEvent;
    const touch = nativeEvent?.touches?.[0] ?? nativeEvent?.changedTouches?.[0];
    const pageY = nativeEvent?.pageY ?? touch?.pageY;

    return typeof pageY === "number" ? pageY : null;
  };

  const clearLongPressTimeout = () => {
    if (!longPressTimeoutRef.current) {
      return;
    }

    clearTimeout(longPressTimeoutRef.current);
    longPressTimeoutRef.current = null;
  };

  const clearPressSuppressionTimeout = () => {
    if (!pressSuppressionTimeoutRef.current) {
      return;
    }

    clearTimeout(pressSuppressionTimeoutRef.current);
    pressSuppressionTimeoutRef.current = null;
  };

  const markNextPressSuppressed = () => {
    suppressNextPressRef.current = true;
    clearPressSuppressionTimeout();
    pressSuppressionTimeoutRef.current = setTimeout(() => {
      suppressNextPressRef.current = false;
      pressSuppressionTimeoutRef.current = null;
    }, PRESS_SUPPRESSION_MS);
  };

  const shouldIgnorePressAfterDrag = () => {
    if (!suppressNextPressRef.current) {
      return false;
    }

    suppressNextPressRef.current = false;
    clearPressSuppressionTimeout();
    return true;
  };

  // `folds`: the press folds or unfolds the card. With a keyboard up, such a
  // tap only puts the keyboard away, and the field saves what was typed as it
  // closes (ThemedEditableCell); folding used to take the field away before
  // it could save, so the number typed was lost. Every other button works on
  // the first tap (Utils/cardPress.js).
  const handleCardPress = (handler, { folds = false } = {}) => {
    if (shouldIgnorePressAfterDrag()) {
      return;
    }

    if (cardPressAction({ keyboardVisible: Keyboard.isVisible(), folds }) === "dismiss") {
      Keyboard.dismiss();
      return;
    }

    handler?.();
  };

  const updateCardDragPosition = (pageY) => {
    const startPageY = dragStartPageYRef.current;

    if (
      !dragActiveRef.current ||
      typeof pageY !== "number" ||
      typeof startPageY !== "number"
    ) {
      return;
    }

    onDragMoveRef.current?.(pageY - startPageY);
  };

  const startCardDrag = () => {
    longPressTimeoutRef.current = null;

    if (!onDragStartRef.current || dragActiveRef.current) {
      return;
    }

    const didStart = onDragStartRef.current() !== false;

    if (!didStart) {
      dragStartPageYRef.current = null;
      latestTouchPageYRef.current = null;
      return;
    }

    dragActiveRef.current = true;
    updateCardDragPosition(latestTouchPageYRef.current);
  };

  const finishCardDrag = () => {
    clearLongPressTimeout();

    if (dragActiveRef.current) {
      onDragEndRef.current?.();
      markNextPressSuppressed();
    }

    dragActiveRef.current = false;
    dragStartPageYRef.current = null;
    latestTouchPageYRef.current = null;
  };

  const handleCardTouchStart = (event) => {
    if (!onDragStartRef.current) {
      return;
    }

    const pageY = getTouchPageY(event);
    dragStartPageYRef.current = pageY;
    latestTouchPageYRef.current = pageY;
    clearLongPressTimeout();
    longPressTimeoutRef.current = setTimeout(
      startCardDrag,
      REORDER_LONG_PRESS_DELAY_MS
    );
  };

  const handleCardTouchMove = (event) => {
    const pageY = getTouchPageY(event);

    if (typeof pageY !== "number") {
      return;
    }

    latestTouchPageYRef.current = pageY;

    if (!dragActiveRef.current) {
      const startPageY = dragStartPageYRef.current;

      if (
        typeof startPageY === "number" &&
        Math.abs(pageY - startPageY) > REORDER_MOVE_CANCEL_DISTANCE
      ) {
        clearLongPressTimeout();
      }

      return;
    }

    updateCardDragPosition(pageY);
  };

  const stopCardDragPropagation = (event) => {
    event?.stopPropagation?.();
  };

  const dragPanResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: () => false,
        onMoveShouldSetPanResponder: () => dragActiveRef.current,
        onMoveShouldSetPanResponderCapture: () => dragActiveRef.current,
        onPanResponderMove: (event) => {
          updateCardDragPosition(getTouchPageY(event));
        },
        onPanResponderRelease: finishCardDrag,
        onPanResponderTerminationRequest: () => false,
        onPanResponderTerminate: finishCardDrag,
      }),
    []
  );

  useEffect(
    () => () => {
      clearLongPressTimeout();
      clearPressSuppressionTimeout();
      // The switch is saved already; only the chance to take it back ends.
      clearTimeout(weightModeUndoTimerRef.current);
    },
    []
  );

  useEffect(() => {
    setVisibleColumns(exercise.visibleColumns);
  }, [exercise.visibleColumns]);

  useEffect(() => {
    setExerciseNote(exercise.note ?? "");
  }, [exercise.note]);

  // Shut without a change to save, the panel leaves no draft behind.
  useEffect(() => {
    if (!notePanelOpen) {
      setNoteDraft(null);
    }
  }, [notePanelOpen]);

  useEffect(() => {
    setNotePanelOpen(false);
    setPreviousNote(null);
  }, [exercise.exercise_id, exercise.exercise_name]);

  // The note panel belongs to the open card. Folding it shuts the panel, which
  // saves on the way out.
  useEffect(() => {
    if (!isExpanded) {
      setNotePanelOpen(false);
    }
  }, [isExpanded]);

  const deleteExercise = async (exerciseId) => {
    try {
      await weightliftingService.deleteExercise(db, exerciseId);
      await updateUI?.();
      await onWorkoutMetadataChange?.();
    } catch (error) {
      console.error(error);
    }
  };

  // Both of these open something from inside the settings panel, and on iOS a
  // modal presented while another is still up is dropped by UIKit without an
  // error: the button looks dead, and React Native leaves a full-screen view
  // behind that swallows every touch afterwards. So the panel is closed first
  // and the intent is held until it has actually gone.
  const [pendingPanelAction, setPendingPanelAction] = useState(null);

  const closePanelThen = (action) => {
    setPendingPanelAction(action);
    setPanelModalVisible(false);
  };

  const runPendingPanelAction = () => {
    if (pendingPanelAction === "delete") {
      setDeleteConfirmVisible(true);
    } else if (pendingPanelAction === "restUnit") {
      setRestUnitRequestKey((key) => key + 1);
    }

    setPendingPanelAction(null);
  };

  const confirmDeleteExercise = () => {
    closePanelThen("delete");
  };

  const addSet = async () => {
    if (addingSetRef.current) {
      return;
    }

    try {
      addingSetRef.current = true;
      setAddingSet(true);
      // The list owns the exercise state, so it inserts the row optimistically
      // and reconciles afterwards; nothing here waits for the database.
      await onAddSet?.(exercise.exercise_id);
    } catch (error) {
      console.error(error);
    } finally {
      addingSetRef.current = false;
      setAddingSet(false);
    }
  };

  useEffect(() => {
    if (isExpanded) {
      setIsSectionMounted(true);
      expandProgress.value = withTiming(1, {
        duration: EXERCISE_COLLAPSE_DURATION_MS,
      });
      return;
    }

    expandProgress.value = withTiming(
      0,
      { duration: EXERCISE_COLLAPSE_DURATION_MS },
      (finished) => {
        if (finished) {
          runOnJS(setIsSectionMounted)(false);
        }
      }
    );
  }, [expandProgress, isExpanded]);

  const expandedSectionStyle = useAnimatedStyle(() => ({
    height: expandedHeight > 0 ? expandProgress.value * expandedHeight : undefined,
    opacity: expandProgress.value,
  }));
  const arrowStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${expandProgress.value * 180}deg` }],
  }));

  // Removing the last set leaves nothing to show, so the card folds itself
  // back up. Only the >0 -> 0 transition counts: adding the first set expands
  // the card while the count is still 0, and that must not collapse it again.
  const previousSetCountRef = useRef(exercise.sets.length);

  useEffect(() => {
    const setCount = exercise.sets.length;
    const previousSetCount = previousSetCountRef.current;
    previousSetCountRef.current = setCount;

    if (setCount === 0 && previousSetCount > 0 && isExpanded) {
      onToggleExpanded?.();
    }
  }, [exercise.sets.length, isExpanded, onToggleExpanded]);

  // Adding the first set from the collapsed header should also open the
  // exercise, so the user lands straight in the new set.
  const addFirstSetAndExpand = async () => {
    if (addingSetRef.current) {
      return;
    }

    if (!isExpanded) {
      onToggleExpanded?.();
    }

    await addSet();
  };

  const saveExerciseSettings = async ({ columns }) => {
    await weightliftingService.updateExerciseVisibleColumns(db, {
      exerciseId: exercise.exercise_id,
      columns,
    });

    setVisibleColumns(columns);
  };

  // The note is written from the note panel only now. It used to have a field
  // in the settings sheet as well, which made two places to edit one thing.
  const saveExerciseNote = async (note) => {
    setExerciseNote(note);
    setNoteDraft(null);

    try {
      await weightliftingService.updateExerciseNote(db, {
        exerciseId: exercise.exercise_id,
        note,
      });
    } catch (error) {
      console.error("Error saving exercise note", error);
    }
  };

  const weightMode = weightModeOf(exercise.weightMode);
  const tabWeight = pickTabWeight(orderSetsForDisplay(exercise.sets ?? []));
  // The step + and - in the weight bar move by (1e), the lock screen's rule:
  // the one the person chose for this exercise, else the automatic one. A
  // step just typed is shown at once; the next load carries what was saved.
  const automaticWeightStep = getWeightStep({
    name: exercise.exercise_name,
    equipment: exercise.exercise_equipment,
  });
  const [typedWeightStep, setTypedWeightStep] = useState(undefined);

  useEffect(() => {
    setTypedWeightStep(undefined);
  }, [exercise.weightStep]);

  const weightStep = getWeightStep({
    name: exercise.exercise_name,
    equipment: exercise.exercise_equipment,
    weightStep: typedWeightStep !== undefined ? typedWeightStep : exercise.weightStep,
  });

  // A step suggested from the history, read the first time the weight bar is
  // opened and kept for the card: null until then, and when there is no habit.
  const [recommendedWeightStep, setRecommendedWeightStep] = useState(null);
  const recommendedReadRef = useRef(false);

  const readRecommendedWeightStep = async () => {
    if (recommendedReadRef.current) {
      return;
    }

    recommendedReadRef.current = true;

    setRecommendedWeightStep(
      await weightliftingService.getRecommendedWeightStep(db, {
        exerciseId: exercise.exercise_id,
        exerciseName: exercise.exercise_name,
      })
    );
  };

  // The step typed in the bar: 0 for automatic again.
  const changeWeightStep = async (stored) => {
    setTypedWeightStep(stored > 0 ? stored : null);

    try {
      await weightliftingService.setExerciseWeightStep(db, {
        exerciseId: exercise.exercise_id,
        step: stored,
      });
    } catch (error) {
      console.error("Error saving the weight step", error);
      setTypedWeightStep(undefined);
    }
  };
  // Last time's last weight, when the history has been opened - converted into
  // this workout's mode - for + on an empty set with nothing above it. Only
  // what is already loaded: a press never waits for a query.
  const historyWeight = lastHistoryWeight(historySheet.sessions, weightMode);

  const dismissWeightModeUndo = () => {
    clearTimeout(weightModeUndoTimerRef.current);
    weightModeUndoTimerRef.current = null;
    setWeightModeUndo(null);
  };

  // Every set in this workout converted, both modes set, and a line with
  // Undo for five seconds.
  const switchWeightMode = async (nextMode) => {
    if (switchingWeightMode) {
      return;
    }

    setSwitchingWeightMode(true);

    try {
      const undo = await weightliftingService.switchExerciseWeightMode(db, {
        exerciseId: exercise.exercise_id,
        weightMode: nextMode,
      });

      if (undo) {
        clearTimeout(weightModeUndoTimerRef.current);
        weightModeUndoTimerRef.current = setTimeout(() => {
          weightModeUndoTimerRef.current = null;
          setWeightModeUndo(null);
        }, WEIGHT_MODE_UNDO_MS);
        setWeightModeUndo(undo);
      }

      await updateUI?.();

      if (undo) {
        historySheet.forgetBest();
      }
    } catch (error) {
      // One transaction: nothing changed, and the tabs still say so.
      console.error("Error switching the weight mode", error);
      Alert.alert(t("workout.weightMode.switchFailed"), t("workout.page.tryAgain"));
    } finally {
      setSwitchingWeightMode(false);
    }
  };

  const undoWeightModeSwitch = async () => {
    const undo = weightModeUndo;

    if (!undo) {
      return;
    }

    dismissWeightModeUndo();

    try {
      await weightliftingService.undoExerciseWeightModeSwitch(db, undo);
      await updateUI?.();
      historySheet.forgetBest();
    } catch (error) {
      console.error("Error undoing the weight mode switch", error);
      Alert.alert(t("workout.weightMode.undoFailed"), t("workout.page.tryAgain"));
    }
  };

  const weightModeUndoMessage = (() => {
    if (!weightModeUndo) {
      return "";
    }

    const toPerSide = weightModeUndo.to === PER_SIDE;
    const from = formatWeightNumber(weightModeUndo.shown?.from);
    const to = formatWeightNumber(weightModeUndo.shown?.to);

    if (!from || !to) {
      return toPerSide
        ? t("workout.weightMode.switchedPerSide")
        : t("workout.weightMode.switchedBothSides");
    }

    return t(toPerSide ? "workout.weightMode.halved" : "workout.weightMode.doubled", {
      from,
      to,
      unit: t("common.kg"),
    });
  })();

  const loadPreviousNote = async () => {
    try {
      setPreviousNote(
        await weightliftingService.getPreviousExerciseNote(db, {
          exerciseName: exercise.exercise_name,
          beforeWorkoutId: workoutId,
        })
      );
    } catch (error) {
      // No "last time" box is the honest version of not knowing.
      console.error("Error loading the previous note", error);
      setPreviousNote(null);
    }
  };

  const toggleNotePanel = () => {
    if (!notePanelOpen) {
      loadPreviousNote();
    }

    setNotePanelOpen(!notePanelOpen);
  };

  // On a folded card the note icon opens the card on its note, since the
  // panel only lives inside the open card.
  const openNoteFromCollapsed = () => {
    onToggleExpanded?.();
    loadPreviousNote();
    setNotePanelOpen(true);
  };

  const isDone = Number(exercise.done) === 1;
  const hasNote = hasNoteText(noteDraft ?? exerciseNote);
  const trackerSetCount = exercise.sets.length;
  const primaryColor = theme.primary ?? theme.iconColor ?? theme.text;
  const primaryTextColor = theme.primaryText ?? theme.primary;
  const secondaryColor = theme.secondary ?? primaryColor;
  const dangerColor = theme.danger;
  const cardBorder = theme.cardBorder ?? theme.iconColor ?? theme.text;
  const cardSurface = theme.cardBackground ?? theme.background;
  const innerSurface = theme.uiBackground ?? cardSurface;
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;
  const addSetColor = theme.iconColor ?? quietText;
  const titleColor = theme.title ?? theme.text;
  const recordColor = theme.record ?? primaryColor;
  const recordLightColor =
    theme.recordLight ??
    (colorScheme === "dark" ? "rgba(55, 63, 174, 0.38)" : "rgba(55, 63, 174, 0.16)");
  const recordDarkColor = theme.recordDark ?? recordColor;
  const hasPersonalRecord =
    Boolean(exercise.hasPersonalRecord) ||
    exercise.sets.some(
      (set) =>
        Number(set?.personal_record) === 1 &&
        Number(set?.done) === 1 &&
        Number(set?.failed) !== 1
    );
  const isRecordExercise = hasPersonalRecord;
  const recordExerciseTextColor =
    isRecordExercise && colorScheme === "light" ? recordLightColor : titleColor;
  const summaryBubbleBorderColor =
    colorScheme === "dark" ? "rgba(255, 255, 255, 0.24)" : "rgba(32, 30, 43, 0.2)";
  const exerciseIsDone = exercise.sets.length > 0 && exercise.sets.every((set) => Number(set?.done) === 1);
  const exerciseIsFailed = exercise.sets.length > 0 && exercise.sets.every((set) => Number(set?.failed) === 1);
  const exerciseCardBackground = isRecordExercise
    ? (colorScheme === "dark" ? "rgba(242,193,78,0.05)" : "rgba(192,138,18,0.05)")
    : exerciseIsDone ? withAlpha(secondaryColor, 0.07) : cardSurface;
  // The same as it looks on the page, with nothing to see through.
  const exerciseCardColor = isRecordExercise
    ? mixHexColors(theme.background, colorScheme === "dark" ? "#F2C14E" : "#C08A12", 0.05)
    : exerciseIsDone ? mixHexColors(theme.background, secondaryColor, 0.07) : cardSurface;
  const exerciseCardBorderColor = isRecordExercise
    ? "rgba(242,193,78,0.45)"
    : exerciseIsDone ? withAlpha(secondaryColor, 0.35) : cardBorder;
  const exerciseTitleColor = exerciseIsFailed
    ? quietText
    : isRecordExercise ? (theme.planned)
      : exerciseIsDone ? secondaryColor : titleColor;
  const exerciseCheckboxFillColor = secondaryColor;
  const exerciseCheckboxCheckmarkColor = cardSurface;
  const setProgressTrackColor =
    colorScheme === "dark" ? "rgba(255, 255, 255, 0.08)" : "rgba(32, 30, 43, 0.1)";
  const setProgressSegments =
    trackerSetCount > 0
      ? Array.from({ length: trackerSetCount }, (_, index) => {
          const set = exercise.sets[index];
          const isSetDone = Number(set?.done) === 1;
          const isSetFailed = Number(set?.failed) === 1;
          const isPersonalRecord =
            Number(set?.personal_record) === 1 &&
            isSetDone &&
            !isSetFailed;

          return {
            index,
            isFilled: isSetDone || isSetFailed,
            isFailed: isSetFailed,
            isPersonalRecord,
            left: (index / trackerSetCount) * 100,
            width: 100 / trackerSetCount,
          };
        })
      : [];
  const setProgressDividers =
    trackerSetCount > 1
      ? Array.from(
          { length: trackerSetCount - 1 },
          (_, index) => ((index + 1) / trackerSetCount) * 100
        )
      : [];

  const formatSummaryValue = (value) => {
    if (value === null || value === undefined || value === "") {
      return "-";
    }

    const numericValue = Number(value);

    return Number.isFinite(numericValue) ? numericValue.toString() : "-";
  };

  const collapsedSetSummaryItems = exercise.sets.map((set, index) => {
    const repsValue = Number(set.reps);
    const weightValue = Number(set.weight);
    const normalizedReps = Number.isFinite(repsValue) ? repsValue : null;
    const normalizedWeight = Number.isFinite(weightValue) ? weightValue : null;

    return {
      key: `${set.sets_id ?? "set"}-${index}`,
      reps: normalizedReps,
      weight: normalizedWeight,
    };
  });

  return (
    <>
      <View style={styles.exerciseCardFrame}>
        <View
          {...dragPanResponder.panHandlers}
          onTouchStart={handleCardTouchStart}
          onTouchMove={handleCardTouchMove}
          onTouchEnd={finishCardDrag}
          onTouchCancel={finishCardDrag}
          style={[
            styles.exerciseCard,
            isExpanded && styles.exerciseCardExpanded,
            {
              backgroundColor: exerciseCardBackground,
              borderColor: exerciseCardBorderColor,
            },
          ]}
        >
        {/* One row, folded and open. Open, the note and the history take the
            place of the set dots, and the name is written out in full. */}
        <View
          collapsable={false}
          style={[
            styles.headerRow,
            isExpanded && styles.headerRowExpanded,
            isExpanded && !isSectionMounted && styles.headerRowBeforeSets,
          ]}
        >
          <ExerciseName
            name={exercise.exercise_name}
            color={exerciseTitleColor}
            status={setStatusLabel(exercise.sets, t)}
            isStruck={exerciseIsFailed}
            isOpen={isExpanded}
            // With no sets there is nothing to expand into: the plus is the
            // only way in, and it adds the first set as it opens the card.
            disabled={!isExpanded && exercise.sets.length === 0}
            onFold={() => handleCardPress(onToggleExpanded, { folds: true })}
          />

          <View
            onTouchStart={stopCardDragPropagation}
            style={[
              styles.actionsRow,
              !isExpanded && { height: nameRow(fontScale).minHeight },
            ]}
          >
            {/* Folded, the note's icon shows only when there is one to read.
                Open, it is one of the two buttons. */}
            {!isExpanded && hasNote && (
              <TouchableOpacity
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel={t("workout.note.title")}
                hitSlop={6}
                style={styles.actionButton}
                onPress={() => handleCardPress(openNoteFromCollapsed)}
              >
                <Note width={18} height={18} color={primaryTextColor} />
              </TouchableOpacity>
            )}

            {isExpanded ? (
              <ExerciseCardActions
                hasNote={hasNote}
                isNoteOpen={notePanelOpen}
                isHistoryOpen={historySheet.visible}
                onNotePress={() => handleCardPress(toggleNotePanel)}
                onHistoryPress={() => handleCardPress(historySheet.open)}
                cardColor={exerciseCardColor}
                theme={theme}
              />
            ) : (
              <SetProgressDots sets={exercise.sets} theme={theme} />
            )}
            {!isExpanded && exercise.sets.length === 0 ? (
              <TouchableOpacity
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel={t("workout.exercise.addFirstSet")}
                disabled={addingSet}
                onPress={() => handleCardPress(addFirstSetAndExpand)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                style={styles.collapsedExpandButton}
              >
                {addingSet ? (
                  <ActivityIndicator size="small" color={primaryTextColor} />
                ) : (
                  <Plus
                    width={18}
                    height={18}
                    color={primaryTextColor}
                    thickness={2.4}
                  />
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                activeOpacity={0.88}
                accessibilityRole="button"
                accessibilityLabel={
                  isExpanded ? t("workout.exercise.collapse") : t("workout.exercise.expand")
                }
                onPress={() => handleCardPress(onToggleExpanded, { folds: true })}
                // Open, the history button is right beside it: it reaches out
                // to the other side, so neither takes the other's taps.
                hitSlop={
                  isExpanded
                    ? { top: 10, bottom: 10, left: 0, right: 20 }
                    : { top: 10, bottom: 10, left: 10, right: 10 }
                }
                style={[styles.collapsedExpandButton, isExpanded && styles.openExpandButton]}
              >
                <ReanimatedAnimated.View style={arrowStyle}>
                  <Expand width={18} height={18} color={primaryTextColor} />
                </ReanimatedAnimated.View>
              </TouchableOpacity>
            )}
          </View>
        </View>

        {!isExpanded && collapsedSetsVisible && exercise.sets.length > 0 && (
          <View style={styles.summaryCollapsedRow}>
            <TouchableOpacity activeOpacity={0.88} onPress={() => handleCardPress(onToggleExpanded, { folds: true })} style={styles.summaryRow}>
              <View style={styles.summaryTextBlock}>
                {usesClassicCollapsedCard ? (
                  <ClassicSetSummary
                    sets={exercise.sets}
                    theme={theme}
                    weightMode={weightMode}
                  />
                ) : (
                  <CollapsedSetSummary
                    sets={exercise.sets}
                    view={collapsedExerciseView}
                    theme={theme}
                    weightMode={weightMode}
                  />
                )}
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* legacy collapsed markup removed */}
        {false && (
          <View style={styles.summaryCollapsedRow}>
            {collapsedSetSummaryItems.length === 0 ? (
              <View
                onTouchStart={stopCardDragPropagation}
                style={styles.firstSetActionSlot}
              >
                <TouchableOpacity
                  activeOpacity={0.72}
                  accessibilityRole="button"
                  accessibilityLabel={t("workout.exercise.addFirstSet")}
                  disabled={addingSet}
                  onPress={addSet}
                  style={[
                    styles.firstSetButton,
                    addingSet && styles.firstSetButtonDisabled,
                  ]}
                >
                  {addingSet ? (
                    <ActivityIndicator size="small" color={addSetColor} />
                  ) : (
                    <>
                      <Plus width={17} height={17} color={addSetColor} />
                      <ThemedText
                        size={11}
                        style={styles.firstSetButtonText}
                        setColor={addSetColor}
                      >
                        {t("workout.exercise.addFirstSet")}
                      </ThemedText>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                activeOpacity={0.88}
                onPress={() => handleCardPress(onToggleExpanded, { folds: true })}
                style={styles.summaryRow}
              >
                <View style={styles.summaryTextBlock}>
                  <View style={styles.summaryChipRow}>
                    {collapsedSetSummaryItems.map((item, index) => {
                      return (
                        <View
                          key={item.key}
                          style={styles.summarySetItem}
                        >
                          <View
                            style={[
                              styles.summaryChip,
                              { borderColor: summaryBubbleBorderColor },
                            ]}
                          >
                            <ThemedText
                              size={10}
                              style={styles.summaryChipText}
                              setColor={titleColor}
                            >
                              {`${formatSummaryValue(item.reps)} · `}
                            </ThemedText>
                            <ThemedText
                              size={12}
                              style={styles.summaryWeightText}
                              setColor={secondaryColor}
                            >
                              {formatSummaryValue(item.weight)}
                            </ThemedText>
                            {item.weight !== null && (
                              <ThemedText
                                size={10}
                                style={styles.summaryUnitText}
                                setColor={quietText}
                              >
                                {t("common.kg")}
                              </ThemedText>
                            )}
                          </View>

                          {index < collapsedSetSummaryItems.length - 1 && (
                            <View
                              style={[
                                styles.summarySetConnector,
                                { backgroundColor: summaryBubbleBorderColor },
                              ]}
                            />
                          )}
                        </View>
                      );
                    })}
                  </View>
                </View>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              activeOpacity={0.88}
              onPress={() => handleCardPress(onToggleExpanded, { folds: true })}
              style={[
                styles.summaryExpandButton,
                {
                  backgroundColor: "transparent",
                },
              ]}
            >
              <Expand width={18} height={18} color={primaryTextColor} />
            </TouchableOpacity>
          </View>
        )}

        {isSectionMounted && (
          <ReanimatedAnimated.View
            collapsable={false}
            onTouchStart={stopCardDragPropagation}
            style={[
              styles.expandedAnimator,
              !isExpanded && styles.expandedAnimatorFolding,
              expandedSectionStyle,
            ]}
          >
            <View
              style={styles.expandedSection}
              onLayout={(event) => {
                const { height } = event.nativeEvent.layout;

                if (
                  shouldStoreExpandedHeight({
                    measuredHeight: height,
                    storedHeight: expandedHeight,
                    isExpanded,
                  })
                ) {
                  setExpandedHeight(height);
                }
              }}
            >
            {isExpanded && notePanelOpen && (
              <View style={styles.notePanel}>
                <ExerciseNotePanel
                  note={exerciseNote}
                  previousNote={previousNote}
                  onSave={saveExerciseNote}
                  onDraftChange={setNoteDraft}
                />
              </View>
            )}

            {exercise.canSwitchWeightMode ? (
              <WeightModeTabs
                weightMode={weightMode}
                weight={tabWeight}
                onSwitch={switchWeightMode}
                disabled={isWorkoutDone || switchingWeightMode}
              />
            ) : null}

            <SetList
              sets={exercise.sets}
              exerciseId={exercise.exercise_id}
              exerciseName={exercise.exercise_name}
              visibleColumns={visibleColumns}
              restUnitRequestKey={restUnitRequestKey}
              onToggleSet={onToggleSet}
              updateWeight={updateWeight}
              updateUI={updateUI}
              onAddSet={addSet}
              onOpenSettings={() => setPanelModalVisible(true)}
              onWorkoutMetadataChange={onWorkoutMetadataChange}
              recordColor={recordColor}
              recordLightColor={recordLightColor}
              recordDarkColor={recordDarkColor}
              recordControlFillColor={exerciseCheckboxFillColor}
              recordControlTextColor={exerciseCheckboxCheckmarkColor}
              weightStep={weightStep}
              automaticWeightStep={automaticWeightStep}
              onWeightStepChange={changeWeightStep}
              recommendedWeightStep={recommendedWeightStep}
              onWeightBarOpen={readRecommendedWeightStep}
              exerciseWeightMode={exercise.exercise_weight_mode ?? null}
              historyWeight={historyWeight}
            />

            {weightModeUndo ? (
              <UndoToast
                message={weightModeUndoMessage}
                actionLabel={t("workout.weightMode.undo")}
                onUndo={undoWeightModeSwitch}
              />
            ) : null}
            </View>
          </ReanimatedAnimated.View>
        )}
      </View>
      </View>

      {/* Outside the card: a touch in a modal still reaches the views it is
          written inside, and the card's long press starts a drag. */}
      <ExerciseHistorySheet
        sheet={historySheet}
        exerciseName={exercise.exercise_name}
        topAreaBottom={topAreaBottom}
      />
      <PanelSettingsModal
        visible={panelModalVisible}
        currentColumns={visibleColumns}
        onDismiss={runPendingPanelAction}
        onDelete={confirmDeleteExercise}
        onOpenRestUnit={() => closePanelThen("restUnit")}
        onClose={async ({ columns }) => {
          await saveExerciseSettings({ columns });
          setPanelModalVisible(false);
        }}
      />
      <ThemedConfirmModal
        visible={deleteConfirmVisible}
        title={t("workout.exercise.deleteTitle")}
        message={t("workout.exercise.deleteMessage")}
        confirmLabel={t("workout.exercise.deleteConfirm")}
        tone="danger"
        onConfirm={async () => {
          setDeleteConfirmVisible(false);
          await deleteExercise(exercise.exercise_id);
          setPanelModalVisible(false);
        }}
        onClose={() => setDeleteConfirmVisible(false)}
      />
    </>
  );
};

export default ExerciseRow;
