import { Alert, TouchableOpacity, View } from "react-native";
import { useColorScheme } from "react-native";
import { useEffect, useRef, useState } from "react";
import { useSQLiteContext } from "expo-sqlite";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import {
  formatTime,
  getCurrentStoredTimestampSeconds,
} from "@utils/timeUtils";
import {
  clearActiveRestTimer,
  subscribeRestTimer,
} from "@utils/restTimerEvents";

import styles from "./SetListStyle.js";
import Title from "./Title";

import {
  ThemedBouncyCheckbox,
  ThemedCard,
  ThemedEditableCell,
  ThemedModal,
  ThemedText,
} from "@resources/ThemedComponents";
import Note from "@resources/Icons/UI-icons/Note";
import Amrap from "@resources/Icons/UI-icons/Amrap";
import Expand from "@resources/Icons/UI-icons/Expand";
import Plus from "@resources/Icons/UI-icons/Plus";
import Cogwheel from "@resources/Icons/UI-icons/Cogwheel";
import Star from "@resources/Icons/UI-icons/Star";
import { restCountUpService, weightliftingService } from "@services";
import {
  REST_UNIT_MINUTES,
  REST_UNIT_SECONDS,
  isRestCountUpVisible,
  parsePauseValue,
  restCountUpElapsed,
  restDisplayFor,
} from "@utils/restCountUp";
import { formatNumber, useTranslation } from "@localization";
import ReanimatedAnimated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import {
  clampSetValue,
  isClampedSetField,
} from "@utils/setValueLimits";
import {
  canBePersonalRecord,
  dropParentWeight,
  labelSets,
  orderSetsForDisplay,
  resolveSetType,
} from "@utils/setTypes";
import { repsAsNumber } from "@utils/repsCarousel";
import { newSetEditorOwnerId, setEditorBar } from "@utils/setEditorBar";
import { tick } from "@utils/tick";
import {
  DEFAULT_WEIGHT_STEP,
  createWeightDrafts,
  isSteppableSet,
  parseWeightStepInput,
  showsSetEditors,
  showsWeightStepper,
  stepWeight,
  weightStepToStore,
} from "@utils/weightStep";
import SetTypeSheet from "./SetTypeSheet";
import { hasNoteText } from "../exerciseNoteRule";
import UndoToast from "./UndoToast";
import { isToneRow, setTypeColor } from "./setTypeColors";

const SET_LIST_COLUMN_KEYS = [
  "note",
  "rest",
  "set",
  "reps",
  "rpe",
  "rm_percentage",
  "weight",
  "done",
];
const SET_LIST_OPT_IN_COLUMN_KEYS = ["note", "rpe", "rm_percentage"];
const SET_LIST_DEFAULT_VISIBLE_COLUMNS = SET_LIST_COLUMN_KEYS.reduce(
  (columns, key) => ({
    ...columns,
    [key]: !SET_LIST_OPT_IN_COLUMN_KEYS.includes(key),
  }),
  {}
);
const REST_DIVIDER_BUBBLE_SIZE = 32;

// Two or more warm-ups can be folded into one row at any time, by hand. They
// also fold by themselves once every one is ticked off: after a beat, so the
// last tick is seen landing, and animated the way the card itself opens.
const WARMUP_FOLD_DELAY_MS = 450;
const WARMUP_FOLD_DURATION_MS = 260;
const WARMUP_FADE_DURATION_MS = 180;
const WARMUP_FOLD_EASING = Easing.bezier(0.2, 0.8, 0.2, 1);

// How long a deleted set can still be brought back.
const UNDO_DELETE_MS = 4000;

// The weight steppers (1e), now in the bar over the keyboard (Resources/
// Components/SetEditorBar): a press is saved this long after the last one, so
// five quick taps are one write. Held, a button repeats after the first
// delay at the second, and the write waits for the release.
const WEIGHT_STEP_SAVE_DELAY_MS = 400;
const WEIGHT_STEP_REPEAT_DELAY_MS = 500;
const WEIGHT_STEP_REPEAT_INTERVAL_MS = 150;
const WEIGHT_STEP_HAPTIC_MS = 8;
// Reps swiped on the carousel are saved this long after the last number
// passed, so a swipe over five reps is one write.
const REPS_SWIPE_SAVE_DELAY_MS = 400;

// What the person last did by hand to an exercise's warm-ups, "open" or
// "folded", kept for the session. Opened by hand, they no longer fold by
// themselves. Module state rather than a ref: folding the card unmounts this
// list, and the choice has to outlive that.
const warmupFoldChoice = new Map();

// One warm-up folded into one row is the same row with a chevron on it.
const MIN_WARMUPS_TO_FOLD = 2;

function countWarmups(orderedSets) {
  return orderedSets.filter((set) => resolveSetType(set) === "warmup").length;
}

function warmupsAllDone(orderedSets) {
  const warmups = orderedSets.filter((set) => resolveSetType(set) === "warmup");

  return (
    warmups.length >= MIN_WARMUPS_TO_FOLD &&
    warmups.every((set) => Number(set?.done) === 1)
  );
}

function initialWarmupsFolded(sets, foldKey) {
  const choice = warmupFoldChoice.get(foldKey);

  if (choice) {
    return choice === "folded";
  }

  // Already all done when the card opens: start folded, without playing it.
  return warmupsAllDone(orderSetsForDisplay(sets ?? []));
}

function parseWeight(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }

  const numeric = Number(value);

  return Number.isFinite(numeric) ? numeric : null;
}

const resolveSetListVisibleColumns = (visibleColumns) => {
  let parsedColumns = visibleColumns;

  if (typeof parsedColumns === "string") {
    try {
      parsedColumns = JSON.parse(parsedColumns);
    } catch {
      parsedColumns = null;
    }
  }

  const defaultColumns =
    weightliftingService.DEFAULT_VISIBLE_COLUMNS ??
    SET_LIST_DEFAULT_VISIBLE_COLUMNS;

  if (
    !parsedColumns ||
    typeof parsedColumns !== "object" ||
    Array.isArray(parsedColumns)
  ) {
    return defaultColumns;
  }

  const normalizedColumns = SET_LIST_COLUMN_KEYS.reduce(
    (columns, key) => ({
      ...columns,
      [key]: Boolean(parsedColumns[key]),
    }),
    {}
  );

  return Object.values(normalizedColumns).some(Boolean)
    ? normalizedColumns
    : defaultColumns;
};

const SetList = ({
  sets,
  exerciseId = null,
  exerciseName,
  visibleColumns,
  restUnitRequestKey = 0,
  onToggleSet,
  updateUI,
  onAddSet,
  onOpenSettings,
  recordColor,
  recordLightColor,
  recordDarkColor,
  recordControlFillColor,
  recordControlTextColor,
  onWorkoutMetadataChange,
  // The weight steppers (1e): one step for this exercise, the exercise's own
  // weight mode (a bodyweight exercise has none), and the last weight from
  // the history sheet when it has been read - where + starts on an empty set
  // with nothing above it.
  weightStep = DEFAULT_WEIGHT_STEP,
  // The step when the person has chosen none, and what changes the one they
  // chose: called with the step to keep for the exercise, 0 for "automatic".
  automaticWeightStep = DEFAULT_WEIGHT_STEP,
  onWeightStepChange = null,
  // A step suggested from the history (null for none), and what is called the
  // first time the weight bar opens so the card can read it.
  recommendedWeightStep = null,
  onWeightBarOpen = null,
  exerciseWeightMode = null,
  historyWeight = null,
}) => {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const isDark = colorScheme === "dark";
  const tableSurface = isDark ? "rgba(16, 17, 24, 0.58)" : "#f5f4fa";
  const tableBorder = isDark
    ? "rgba(255, 255, 255, 0.07)"
    : "rgba(32, 30, 43, 0.12)";
  const cellSurface = isDark
    ? "rgba(24, 25, 34, 0.9)"
    : "rgba(255, 255, 255, 0.86)";
  const cellBorder = isDark
    ? "rgba(255, 255, 255, 0.045)"
    : "rgba(32, 30, 43, 0.08)";
  const setChipBackground = withAlpha(theme.primary, isDark ? 0.17 : 0.14);
  const primaryColor = theme.primary ?? theme.text;
  const primaryTextColor = theme.primaryText ?? theme.primary;
  const setChipTextColor = primaryColor;
  const personalRecordColor =
    recordColor ?? theme.record ?? setChipTextColor;
  const personalRecordSurface =
    recordLightColor ??
    theme.recordLight ??
    (isDark ? "rgba(55, 63, 174, 0.38)" : "rgba(55, 63, 174, 0.16)");
  const personalRecordBorder =
    recordDarkColor ??
    theme.recordDark ??
    personalRecordColor;
  const personalRecordControlFill =
    recordControlFillColor ?? personalRecordBorder;
  const personalRecordControlText =
    recordControlTextColor ?? personalRecordSurface;
  // Same gold as the collapsed set dots use for a record.
  const personalRecordStarColor = theme.planned;
  const personalRecordStarTextColor = theme.textInverted;
  const addSetColor = theme.iconColor ?? theme.quietText ?? theme.text;
  const exerciseActionColor = theme.primary ?? addSetColor;
  const secondaryColor = theme.secondary;
  const selectedRestUnitTextColor =
    theme.textInverted ?? theme.cardBackground;
  const restUnitBorderColor =
    theme.cardBorder ?? theme.iconColor;
  const restSettingsFieldSurface = theme.fields ?? cellSurface;

  const db = useSQLiteContext();
  const [localSets, setLocalSets] = useState(sets);
  // A deleted set, while it can still be brought back: { setId, label }.
  const [pendingDelete, setPendingDelete] = useState(null);
  const pendingDeleteRef = useRef(null);
  // Deletes that have reached the database. Hidden for good, so the set does
  // not flash back in the moment before the parent's refresh arrives.
  const deletedSetIdsRef = useRef(new Set());
  const updateUIRef = useRef(updateUI);
  const onWorkoutMetadataChangeRef = useRef(onWorkoutMetadataChange);
  // Weights on screen the database does not have yet, by set: steps waiting
  // for the steppers' write, and a typed weight while its own write is out.
  const weightDraftsRef = useRef(null);

  if (weightDraftsRef.current === null) {
    weightDraftsRef.current = createWeightDrafts();
  }

  const weightDrafts = weightDraftsRef.current;
  // The sets as last read, for putting a weight back when its write fails.
  const storedSetsRef = useRef(sets);

  storedSetsRef.current = sets;
  const weightSaveTimerRef = useRef(null);
  const weightRepeatTimerRef = useRef(null);
  // The bar over the keyboard is told apart from other set lists' by this, and
  // calls back through barApiRef, which is rebuilt every render and so never
  // holds a stale step or set list.
  const barOwnerIdRef = useRef(null);

  if (barOwnerIdRef.current === null) {
    barOwnerIdRef.current = newSetEditorOwnerId();
  }

  const barOwnerId = barOwnerIdRef.current;
  const barApiRef = useRef(null);
  // The editable cells' own handles, by cell key, so a press on the bar can
  // save what is typed in the weight field before it steps from it.
  const cellControlsRef = useRef(new Map());
  const [weightBarSetId, setWeightBarSetId] = useState(null);
  // The reps carousel is in the bar over the keyboard too, while the reps are
  // edited: the count a swipe has put on screen before it is saved, by set, and
  // which set's reps the bar is for.
  const [repsDrafts, setRepsDrafts] = useState({});
  const [repsBarSetId, setRepsBarSetId] = useState(null);
  const repsSaveTimerRef = useRef(null);
  const repsDraftsRef = useRef({});
  const flushRepsRef = useRef(null);

  repsDraftsRef.current = repsDrafts;
  const flushWeightStepsRef = useRef(null);
  const localSetsRef = useRef(sets);
  const mountedRef = useRef(true);

  updateUIRef.current = updateUI;
  onWorkoutMetadataChangeRef.current = onWorkoutMetadataChange;
  const resolvedVisibleColumns = resolveSetListVisibleColumns(visibleColumns);
  const showWeightStepper = showsWeightStepper(resolvedVisibleColumns, {
    weightMode: exerciseWeightMode,
  });

  const [setOptionsVisible, setSetOptionsVisible] = useState(false);
  const [selectedSet, set_selectedSet] = useState(null);
  const [selectedSetNote, setSelectedSetNote] = useState("");
  const [noteModalVisible, setNoteModalVisible] = useState(false);
  const [noteModalText, setNoteModalText] = useState("");
  const [activeEditableCell, setActiveEditableCell] = useState(null);
  const [restUnit, setRestUnit] = useState(REST_UNIT_MINUTES);
  const [mirrorRestValues, setMirrorRestValues] = useState(true);
  const [restUnitModalVisible, setRestUnitModalVisible] = useState(false);
  const restUnitRequestSeenRef = useRef(restUnitRequestKey);

  // The rest-unit picker is opened from the exercise settings panel, which
  // lives one level up, so the request arrives as a changing key.
  useEffect(() => {
    if (restUnitRequestKey === restUnitRequestSeenRef.current) {
      return;
    }

    restUnitRequestSeenRef.current = restUnitRequestKey;
    setRestUnitModalVisible(true);
  }, [restUnitRequestKey]);
  const [setRowLayouts, setSetRowLayouts] = useState({});
  const [activeRestTimer, setActiveRestTimer] = useState(null);
  const [completedRestTimer, setCompletedRestTimer] = useState(null);
  const [restTimerTick, setRestTimerTick] = useState(
    getCurrentStoredTimestampSeconds()
  );
  const activeRestTimerRef = useRef(null);
  // The rest counted up after a set without one (Utils/restCountUp.js): shown
  // in that set's rest field from 15 s after the tick, counting up, with no
  // button - the next tick, a pause or the finish ends it.
  const [activeCountUp, setActiveCountUp] = useState(() =>
    restCountUpService.getActiveRestCountUp()
  );
  const [countUpTick, setCountUpTick] = useState(() =>
    getCurrentStoredTimestampSeconds()
  );
  const countsUpHere =
    Boolean(activeCountUp) &&
    (sets ?? []).some((set) => Number(set?.sets_id) === Number(activeCountUp.setId));

  useEffect(() => restCountUpService.subscribeRestCountUp(setActiveCountUp), []);

  useEffect(() => {
    if (!countsUpHere) {
      return undefined;
    }

    setCountUpTick(getCurrentStoredTimestampSeconds());

    const interval = setInterval(() => {
      setCountUpTick(getCurrentStoredTimestampSeconds());
    }, 1000);

    return () => clearInterval(interval);
  }, [countsUpHere, activeCountUp?.id]);

  // A weight not saved yet stays on screen when the list is read again.
  useEffect(() => {
    setLocalSets(
      weightDrafts.isEmpty()
        ? sets
        : (sets ?? []).map((set) =>
            weightDrafts.has(set.sets_id)
              ? { ...set, weight: weightDrafts.weightOf(set.sets_id) }
              : set
          )
    );
  }, [sets]);

  useEffect(() => {
    return subscribeRestTimer((timer) => {
      const now = getCurrentStoredTimestampSeconds();
      const previousTimer = activeRestTimerRef.current;

      if (timer) {
        activeRestTimerRef.current = timer;
        setActiveRestTimer(timer);
        setRestTimerTick(now);
        setCompletedRestTimer((currentTimer) =>
          Number(currentTimer?.setId) === Number(timer.setId)
            ? null
            : currentTimer
        );

        return;
      }

      if (previousTimer && previousTimer.endsAt <= now) {
        setCompletedRestTimer(previousTimer);
      }

      activeRestTimerRef.current = null;
      setActiveRestTimer(null);
      setRestTimerTick(now);
    });
  }, []);

  useEffect(() => {
    if (!activeRestTimer) {
      return;
    }

    const updateRestTimerTick = () => {
      const now = getCurrentStoredTimestampSeconds();
      setRestTimerTick(now);

      if (activeRestTimer.endsAt <= now) {
        setCompletedRestTimer(activeRestTimer);
        clearActiveRestTimer(activeRestTimer.id);
      }
    };

    updateRestTimerTick();
    const interval = setInterval(updateRestTimerTick, 1000);

    return () => clearInterval(interval);
  }, [activeRestTimer]);

  // A deleted set leaves the list at once and the database only when its undo
  // runs out, so it is filtered here rather than dropped from state - a
  // refresh from the parent in the meantime must not bring it back.
  const displayedSets = orderSetsForDisplay(
    (localSets ?? []).filter(
      (set) =>
        set.sets_id !== pendingDelete?.setId &&
        !deletedSetIdsRef.current.has(set.sets_id)
    )
  );
  const setLabels = labelSets(displayedSets);
  const labelBySetId = new Map(
    displayedSets.map((set, index) => [set.sets_id, setLabels[index]])
  );
  const hasSets = displayedSets.length > 0;

  // Warm-ups sort first, so they are the head of the list.
  const warmupSets = displayedSets.filter(
    (set) => resolveSetType(set) === "warmup"
  );
  const canFoldWarmups = warmupSets.length >= MIN_WARMUPS_TO_FOLD;
  const allWarmupsDone = warmupsAllDone(displayedSets);
  const foldKey = exerciseId ?? exerciseName ?? null;
  const [warmupsFolded, setWarmupsFolded] = useState(() =>
    initialWarmupsFolded(sets, foldKey)
  );
  const warmupsShownFolded = warmupsFolded && canFoldWarmups;
  const [warmupsAnimating, setWarmupsAnimating] = useState(false);
  const [warmupBlockY, setWarmupBlockY] = useState(0);
  const [warmupContentHeight, setWarmupContentHeight] = useState(0);
  const [foldedRowHeight, setFoldedRowHeight] = useState(0);
  const warmupFold = useSharedValue(warmupsShownFolded ? 1 : 0);
  const warmupFade = useSharedValue(warmupsShownFolded ? 1 : 0);
  const warmupFoldMountedRef = useRef(false);
  const previousAllWarmupsDoneRef = useRef(allWarmupsDone);
  const previousWarmupCountRef = useRef(warmupSets.length);

  // A tick taken back opens them again straight away. Only the change counts:
  // warm-ups folded by hand before they were done stay folded.
  useEffect(() => {
    const wasAllDone = previousAllWarmupsDoneRef.current;

    previousAllWarmupsDoneRef.current = allWarmupsDone;

    if (wasAllDone && !allWarmupsDone) {
      setWarmupsFolded(false);
    }
  }, [allWarmupsDone]);

  // A set just turned into a warm-up is shown, not folded away out of sight.
  useEffect(() => {
    const previousCount = previousWarmupCountRef.current;

    previousWarmupCountRef.current = warmupSets.length;

    if (warmupSets.length > previousCount) {
      setWarmupsFolded(false);
    }
  }, [warmupSets.length]);

  useEffect(() => {
    if (
      !allWarmupsDone ||
      warmupsFolded ||
      warmupFoldChoice.get(foldKey) === "open"
    ) {
      return undefined;
    }

    const timer = setTimeout(() => setWarmupsFolded(true), WARMUP_FOLD_DELAY_MS);

    return () => clearTimeout(timer);
  }, [allWarmupsDone, foldKey, warmupsFolded]);

  useEffect(() => {
    if (!warmupFoldMountedRef.current) {
      warmupFoldMountedRef.current = true;
      return;
    }

    const target = warmupsShownFolded ? 1 : 0;

    // The rest bubbles are placed from measured rows, which are moving; they
    // are hidden until the rows have settled.
    setWarmupsAnimating(true);
    warmupFade.value = withTiming(target, { duration: WARMUP_FADE_DURATION_MS });
    warmupFold.value = withTiming(
      target,
      { duration: WARMUP_FOLD_DURATION_MS, easing: WARMUP_FOLD_EASING },
      (finished) => {
        if (finished) {
          runOnJS(setWarmupsAnimating)(false);
        }
      }
    );
  }, [warmupFade, warmupFold, warmupsShownFolded]);

  const warmupBlockStyle = useAnimatedStyle(() => {
    if (!(warmupContentHeight > 0) || !(foldedRowHeight > 0)) {
      return {};
    }

    return {
      height:
        warmupContentHeight -
        (warmupContentHeight - foldedRowHeight) * warmupFold.value,
    };
  });
  const warmupRowsStyle = useAnimatedStyle(() => ({
    opacity: 1 - warmupFade.value,
  }));
  const foldedWarmupsStyle = useAnimatedStyle(() => ({
    opacity: warmupFade.value,
  }));

  const openWarmupsByHand = () => {
    warmupFoldChoice.set(foldKey, "open");
    setWarmupsFolded(false);
  };

  const foldWarmupsByHand = () => {
    warmupFoldChoice.set(foldKey, "folded");
    setWarmupsFolded(true);
  };
  const isPersonalRecordSet = (set) =>
    Number(set?.personal_record) === 1 &&
    Number(set?.done) === 1 &&
    Number(set?.failed) !== 1;

  const applyPersonalRecordSetIds = (setIds) => {
    if (!Array.isArray(setIds)) {
      return;
    }

    const personalRecordSetIds = new Set(setIds.map((setId) => Number(setId)));

    setLocalSets((prev) =>
      prev.map((set) => ({
        ...set,
        personal_record: personalRecordSetIds.has(Number(set.sets_id)) ? 1 : 0,
      }))
    );

    set_selectedSet((prev) =>
      prev
        ? {
            ...prev,
            personal_record: personalRecordSetIds.has(Number(prev.sets_id))
              ? 1
              : 0,
          }
        : prev
    );
  };

  const getNextSetCompletion = (set) => {
    const isDone = Number(set.done) === 1;
    const isFailed = Number(set.failed) === 1;

    if (!isDone && !isFailed) {
      return { done: 1, failed: 0 };
    }

    if (isDone && !isFailed) {
      return { done: 1, failed: 1 };
    }

    return { done: 0, failed: 0 };
  };

  const columnConfig = [
    { key: "note", style: styles.note, flexValue: 1 },
    { key: "rest", style: styles.pause, flexValue: 20 },
    { key: "set", style: styles.set, flexValue: 8 },
    { key: "reps", style: styles.reps, flexValue: 13 },
    { key: "rpe", style: styles.rpe, flexValue: 9 },
    { key: "rm_percentage", style: styles.rm_percentage, flexValue: 14 },
    { key: "weight", style: styles.weight, flexValue: 20 },
    { key: "done", style: styles.done, flexValue: 14 },
  ];

  const selectedColumns = columnConfig.filter(
    (col) => resolvedVisibleColumns[col.key]
  );
  const activeColumns =
    selectedColumns.length > 0 ? selectedColumns : columnConfig;
  const renderedVisibleColumns = activeColumns.reduce(
    (columns, column) => ({
      ...columns,
      [column.key]: true,
    }),
    {}
  );
  const showRestForSets =
    Boolean(resolvedVisibleColumns.rest) && displayedSets.length > 0;
  const settingsColumnKey = renderedVisibleColumns.done
    ? "done"
    : activeColumns[activeColumns.length - 1]?.key;

  const getRenderedColumns = (set) => {
    if (resolveSetType(set) !== "amrap" || !renderedVisibleColumns.reps) {
      return activeColumns;
    }

    const renderedColumns = [];

    for (const column of activeColumns) {
      if (column.key === "rpe") {
        continue;
      }

      if (column.key === "reps") {
        renderedColumns.push({
          ...column,
          mergedStyle: {
            flex:
              column.flexValue +
              (renderedVisibleColumns.rpe ? 9 : 0),
          },
        });
        continue;
      }

      renderedColumns.push(column);
    }

    return renderedColumns;
  };

  const getStoredPauseValue = (value) => {
    const pauseValue = parsePauseValue(value);

    if (pauseValue === null) {
      return "";
    }

    return restUnit === REST_UNIT_MINUTES ? pauseValue * 60 : pauseValue;
  };

  // A set added optimistically has no database id until the insert lands, so
  // every write is held back until it does.
  const isPersistedSet = (setId) => Number.isFinite(Number(setId));

  // The delete itself, once the undo has run out. Everything it touches is
  // read through a ref: the timer that calls it was set renders ago.
  const commitPendingDelete = async () => {
    const pending = pendingDeleteRef.current;

    if (!pending) {
      return;
    }

    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;

    try {
      await weightliftingService.deleteSet(db, pending.setId);
      deletedSetIdsRef.current.add(pending.setId);
      await updateUIRef.current?.();
      await onWorkoutMetadataChangeRef.current?.();
    } catch (error) {
      console.error("Error deleting set", error);
    } finally {
      setPendingDelete((current) =>
        current?.setId === pending.setId ? null : current
      );
    }
  };

  const undoPendingDelete = () => {
    const pending = pendingDeleteRef.current;

    if (!pending) {
      return;
    }

    clearTimeout(pending.timer);
    pendingDeleteRef.current = null;
    setPendingDelete(null);
  };

  // No question first: the set goes from the list at once and stays
  // recoverable for a few seconds, which costs less than a dialog every time.
  const deleteSelectedSet = () => {
    const set = selectedSet;

    setSetOptionsVisible(false);

    if (!set || !isPersistedSet(set.sets_id)) {
      return;
    }

    // One undo at a time: a second delete makes the first one final.
    commitPendingDelete();

    pendingDeleteRef.current = {
      setId: set.sets_id,
      timer: setTimeout(commitPendingDelete, UNDO_DELETE_MS),
    };
    setPendingDelete({
      setId: set.sets_id,
      label: labelBySetId.get(set.sets_id)?.label ?? String(set.set_number ?? ""),
    });
  };

  // Leaving - the card folding, the workout closing - ends the undo, and the
  // set is deleted then rather than lost track of.
  useEffect(
    () => () => {
      const pending = pendingDeleteRef.current;

      if (!pending) {
        return;
      }

      clearTimeout(pending.timer);
      pendingDeleteRef.current = null;
      weightliftingService
        .deleteSet(db, pending.setId)
        .then(() => updateUIRef.current?.())
        .then(() => onWorkoutMetadataChangeRef.current?.())
        .catch((error) => console.error("Error deleting set", error));
    },
    [db]
  );

  const applySetType = async (setId, setType, amrapTarget = null) => {
    const current = localSets.find((set) => set.sets_id === setId);
    // Same rule as the service: an unticked set turned warm-up drops the
    // numbers it copied from the set above.
    const clearsLoad = setType === "warmup" && Number(current?.done) !== 1;
    const patch = {
      ...(clearsLoad ? { reps: null, weight: null, rm_percentage: null } : {}),
      set_type: setType,
      amrap: setType === "amrap" ? 1 : 0,
      amrap_target: setType === "amrap" ? amrapTarget : null,
      // A warm-up or a drop set loses its record at once; the service
      // recomputes the rest.
      ...(canBePersonalRecord(setType) ? {} : { personal_record: 0 }),
    };

    setLocalSets((prev) =>
      prev.map((set) => (set.sets_id === setId ? { ...set, ...patch } : set))
    );
    set_selectedSet((prev) =>
      prev?.sets_id === setId ? { ...prev, ...patch } : prev
    );

    try {
      const result = await weightliftingService.setSetType(db, {
        setId,
        setType,
        amrapTarget: patch.amrap_target,
      });

      applyPersonalRecordSetIds(result?.personalRecordSetIds);
    } catch (error) {
      console.error("Error changing set type", error);
    }

    updateUI?.();
  };

  const changeSelectedSetType = async (setType) => {
    const set = selectedSet;

    if (!set || !isPersistedSet(set.sets_id) || resolveSetType(set) === setType) {
      return;
    }

    const keptTarget =
      Number(set.amrap_target) > 0 ? Number(set.amrap_target) : null;

    await applySetType(set.sets_id, setType, keptTarget);
  };

  const changeSelectedAmrapTarget = async (amrapTarget) => {
    const set = selectedSet;

    if (!set || !isPersistedSet(set.sets_id)) {
      return;
    }

    await applySetType(set.sets_id, "amrap", amrapTarget);
  };

  const updateField = async (field, value, setId) => {
    if (!isPersistedSet(setId)) {
      return;
    }

    // The same ceiling the service applies. Without it the row showed the
    // typed number until the screen was reloaded, and the user had no way to
    // tell that something else had been stored.
    const nextValue =
      field === "note"
        ? value === "" ? null : value
        : isClampedSetField(field)
          ? clampSetValue(field, value)
          : value === "" ? null : Number(value);

    // A rest typed by hand is planned, whatever the app counted there.
    const patch =
      field === "pause"
        ? { pause: nextValue, rest_counted: 0 }
        : { [field]: nextValue };

    setLocalSets((prev) =>
      prev.map((set) =>
        set.sets_id === setId ? { ...set, ...patch } : set
      )
    );

    set_selectedSet((prev) =>
      prev?.sets_id === setId ? { ...prev, ...patch } : prev
    );

    const result = await weightliftingService.updateSetField(db, {
      field,
      value: nextValue,
      setId,
    });

    applyPersonalRecordSetIds(result?.personalRecordSetIds);
    updateUI();
  };

  const updateRestPause = async (value, setId) => {
    if (!isPersistedSet(setId)) {
      return;
    }

    if (!mirrorRestValues) {
      await updateField("pause", value, setId);
      return;
    }

    const nextValue = clampSetValue("pause", value);
    const mirroredSetIds = displayedSets
      .map((set) => set.sets_id)
      .filter((id) => id !== null && id !== undefined);

    setLocalSets((prev) =>
      prev.map((set) => ({ ...set, pause: nextValue, rest_counted: 0 }))
    );

    set_selectedSet((prev) =>
      prev ? { ...prev, pause: nextValue, rest_counted: 0 } : prev
    );

    await Promise.all(
      mirroredSetIds.map((mirroredSetId) =>
        weightliftingService.updateSetField(db, {
          field: "pause",
          value: nextValue,
          setId: mirroredSetId,
        })
      )
    );

    updateUI();
  };

  const updateRmPercentage = async (value, setId) => {
    if (!isPersistedSet(setId)) {
      return;
    }

    const result = await weightliftingService.updateSetRmPercentage(db, {
      setId,
      rmPercentage: value,
    });

    setLocalSets((prev) =>
      prev.map((set) => {
        if (set.sets_id !== setId) {
          return set;
        }

        return {
          ...set,
          rm_percentage: result.rmPercentage,
          ...(result.weightUpdated ? { weight: result.weight } : {}),
        };
      })
    );

    set_selectedSet((prev) =>
      prev?.sets_id === setId
        ? {
            ...prev,
            rm_percentage: result.rmPercentage,
            ...(result.weightUpdated ? { weight: result.weight } : {}),
          }
        : prev
    );

    applyPersonalRecordSetIds(result.personalRecordSetIds);
    updateUI();
  };

  const updateWeight = async (value, setId) => {
    if (!isPersistedSet(setId)) {
      return;
    }

    // What was typed is on screen at once, and is where + and − start from
    // while it is saved - a press in that moment used to start from the
    // weight before it, and its write then undid what was typed. It also
    // wins over a step still waiting to be saved.
    const typedWeight = clampSetValue("weight", value);
    const token = weightDrafts.typed(setId, typedWeight);
    const showWeight = (weight) => (prev) =>
      (prev ?? []).map((set) => (set.sets_id === setId ? { ...set, weight } : set));

    localSetsRef.current = showWeight(typedWeight)(localSetsRef.current);
    setLocalSets(showWeight(typedWeight));

    let result;

    try {
      result = await weightliftingService.updateSetWeight(db, {
        setId,
        weight: value,
      });
    } catch (error) {
      console.error("Error saving the weight", error);

      // Not saved: the set shows what is stored again, unless something
      // newer was put on it meanwhile.
      if (weightDrafts.discard(setId, token) && mountedRef.current) {
        const stored = (storedSetsRef.current ?? []).find((set) => set.sets_id === setId);

        setLocalSets(showWeight(stored?.weight ?? null));
      }

      Alert.alert(
        t("workout.setList.weightSaveFailedTitle"),
        t("workout.setList.weightTypedReverted")
      );
      return;
    }

    // A step pressed while this was saved is newer: it stays on screen, and
    // its own write follows.
    const isNewest = weightDrafts.settle([{ setId, token }]).has(Number(setId));
    const withResult = (set) =>
      isNewest
        ? { ...set, weight: result.weight, rm_percentage: result.rmPercentage }
        : { ...set, rm_percentage: result.rmPercentage };

    setLocalSets((prev) =>
      prev.map((set) => (set.sets_id === setId ? withResult(set) : set))
    );

    set_selectedSet((prev) => (prev?.sets_id === setId ? withResult(prev) : prev));

    applyPersonalRecordSetIds(result.personalRecordSetIds);
    updateUI();
  };

  /* ------------------------------------------------ the weight steppers -- */

  localSetsRef.current = localSets;

  const weightOf = (set) => weightDrafts.weightOf(set?.sets_id, parseWeight(set?.weight));

  // Where + starts on an empty set: the nearest set above it with a weight,
  // then last time, then nothing (and so 0 + a step).
  const startingWeightFor = (setId) => {
    const ordered = orderSetsForDisplay(localSetsRef.current ?? []);
    const index = ordered.findIndex((set) => set.sets_id === setId);

    for (let position = index - 1; position >= 0; position -= 1) {
      const weight = weightOf(ordered[position]);

      if (weight !== null) {
        return weight;
      }
    }

    return parseWeight(historyWeight);
  };

  // Shown at once and saved a little later, all of it in one write.
  const applyWeightSteps = (changes) => {
    if (!changes.length) {
      return false;
    }

    const nextBySetId = new Map(changes.map((change) => [change.setId, change.weight]));

    for (const change of changes) {
      weightDrafts.step(change.setId, change.weight);
    }

    setLocalSets((prev) =>
      prev.map((set) =>
        nextBySetId.has(set.sets_id) ? { ...set, weight: nextBySetId.get(set.sets_id) } : set
      )
    );
    tick(WEIGHT_STEP_HAPTIC_MS);

    clearTimeout(weightSaveTimerRef.current);
    weightSaveTimerRef.current = setTimeout(
      () => flushWeightStepsRef.current?.(),
      WEIGHT_STEP_SAVE_DELAY_MS
    );

    return true;
  };

  const stepSetWeight = (setId, direction) => {
    const set = (localSetsRef.current ?? []).find((candidate) => candidate.sets_id === setId);

    if (!set || !isPersistedSet(setId) || !isSteppableSet(set)) {
      return false;
    }

    const current = weightOf(set);
    const next = stepWeight(current, direction, weightStep, {
      startFrom: current === null ? startingWeightFor(setId) : null,
    });

    return next === null ? false : applyWeightSteps([{ setId, weight: next }]);
  };

  const steppableSets = () =>
    orderSetsForDisplay(localSetsRef.current ?? [])
      .filter(
        (set) =>
          isPersistedSet(set.sets_id) &&
          set.sets_id !== pendingDeleteRef.current?.setId &&
          !deletedSetIdsRef.current.has(set.sets_id)
      )
      .map((set) => ({ ...set, weight: weightOf(set) }));

  const stopWeightRepeat = () => {
    clearInterval(weightRepeatTimerRef.current);
    weightRepeatTimerRef.current = null;
  };

  // Held: one step now, then one every 150 ms until the finger lifts or the
  // weight cannot move further. Each step pushes the save back, so the write
  // happens once, after the release.
  const startWeightRepeat = (step) => {
    stopWeightRepeat();

    if (!step()) {
      return;
    }

    weightRepeatTimerRef.current = setInterval(() => {
      if (!step()) {
        stopWeightRepeat();
      }
    }, WEIGHT_STEP_REPEAT_INTERVAL_MS);
  };

  flushWeightStepsRef.current = async () => {
    clearTimeout(weightSaveTimerRef.current);
    weightSaveTimerRef.current = null;

    // The steps stay drafts until the write has gone through: a failed one
    // keeps them on screen and in the next write.
    const drafts = weightDrafts.stepsToSave();
    const changes = drafts.map(({ setId, weight }) => ({ setId, weight }));

    if (changes.length === 0) {
      return;
    }

    try {
      let saved;
      let personalRecordSetIds;

      if (changes.length === 1) {
        const result = await weightliftingService.updateSetWeight(db, changes[0]);

        saved = [{ setId: changes[0].setId, weight: result.weight, rmPercentage: result.rmPercentage }];
        personalRecordSetIds = result.personalRecordSetIds;
      } else {
        const result = await weightliftingService.updateSetWeights(db, changes);

        saved = result.sets;
        personalRecordSetIds = result.personalRecordSetIds;
      }

      const current = weightDrafts.settle(drafts);

      if (mountedRef.current) {
        const savedBySetId = new Map(saved.map((set) => [Number(set.setId), set]));

        // The weight as stored, and the 1RM % that follows it - except on a
        // set with something newer on screen, whose own write follows.
        setLocalSets((prev) =>
          prev.map((set) => {
            const key = Number(set.sets_id);
            const result = savedBySetId.get(key);

            return result && current.has(key)
              ? { ...set, weight: result.weight, rm_percentage: result.rmPercentage }
              : set;
          })
        );
        applyPersonalRecordSetIds(personalRecordSetIds);
      }

      updateUIRef.current?.();
    } catch (error) {
      console.error("Error saving the weight steps", error);
      Alert.alert(
        t("workout.setList.weightSaveFailedTitle"),
        t("workout.setList.weightStepsKept"),
        [
          { text: t("common.ok"), style: "cancel" },
          { text: t("common.retry"), onPress: () => flushWeightStepsRef.current?.() },
        ]
      );
    }
  };

  // Leaving with a step not saved yet saves it now.
  useEffect(
    () => () => {
      mountedRef.current = false;
      stopWeightRepeat();
      flushWeightStepsRef.current?.();
      flushRepsRef.current?.();
      setEditorBar.close(barOwnerId);
    },
    []
  );

  /* ------------------------------------------------ the reps carousel -- */

  const discardRepsDraft = (setId) => {
    clearTimeout(repsSaveTimerRef.current);
    repsSaveTimerRef.current = null;
    setRepsDrafts((current) => {
      if (!(setId in current)) {
        return current;
      }

      const { [setId]: _gone, ...rest } = current;

      return rest;
    });
  };

  // Leaving with a swipe not saved yet saves it now.
  flushRepsRef.current = () => {
    clearTimeout(repsSaveTimerRef.current);
    repsSaveTimerRef.current = null;

    for (const [setId, reps] of Object.entries(repsDraftsRef.current)) {
      void updateField("reps", String(reps), Number(setId));
    }
  };

  // A number passed on the carousel: on screen at once with a light tap, and
  // saved once the swiping has stopped.
  const swipeReps = (setId, next) => {
    const reps = repsAsNumber(next);

    setEditorBar.update(barOwnerId, setId, { reps });
    setRepsDrafts((current) => ({ ...current, [setId]: reps }));
    clearTimeout(repsSaveTimerRef.current);
    repsSaveTimerRef.current = setTimeout(async () => {
      repsSaveTimerRef.current = null;
      const pending = repsDraftsRef.current[setId];

      if (pending === undefined) {
        return;
      }

      try {
        await updateField("reps", String(pending), setId);
      } finally {
        if (mountedRef.current) {
          setRepsDrafts((current) => {
            if (current[setId] !== pending) {
              return current;
            }

            const { [setId]: _gone, ...rest } = current;

            return rest;
          });
        }
      }
    }, REPS_SWIPE_SAVE_DELAY_MS);
  };

  /* ------------------------------------------- the bar over the keyboard -- */

  // The bar shows this set list's step, and a minus only where there is a
  // weight to take from. It is closed when its set can no longer be changed.
  const barSet =
    weightBarSetId === null
      ? null
      : (localSets ?? []).find((candidate) => candidate.sets_id === weightBarSetId) ?? null;
  const barWeight = barSet ? weightOf(barSet) : null;
  const barSteppable = Boolean(barSet) && isSteppableSet(barSet);

  useEffect(() => {
    if (weightBarSetId === null) {
      return;
    }

    if (!barSteppable) {
      setEditorBar.close(barOwnerId, weightBarSetId);
      setWeightBarSetId(null);
      return;
    }

    setEditorBar.update(barOwnerId, weightBarSetId, {
      step: weightStep,
      recommendedStep: recommendedWeightStep,
      canDecrease: (barWeight ?? 0) > 0,
    });
  }, [weightBarSetId, weightStep, recommendedWeightStep, barWeight, barSteppable]);

  // The reps bar shows the count on screen, and goes when its set can no
  // longer be changed.
  const repsBarSet =
    repsBarSetId === null
      ? null
      : (localSets ?? []).find((candidate) => candidate.sets_id === repsBarSetId) ?? null;
  const repsBarSteppable = Boolean(repsBarSet) && isSteppableSet(repsBarSet);
  const repsBarShown = repsBarSet ? repsDrafts[repsBarSetId] ?? repsBarSet.reps : null;

  useEffect(() => {
    if (repsBarSetId === null) {
      return;
    }

    if (!repsBarSteppable) {
      setEditorBar.close(barOwnerId, repsBarSetId);
      setRepsBarSetId(null);
      return;
    }

    setEditorBar.update(barOwnerId, repsBarSetId, { reps: repsBarShown });
  }, [repsBarSetId, repsBarSteppable, repsBarShown]);

  const weightStepLabel = formatNumber(weightStep, { maximumFractionDigits: 2 });

  // A press on the bar: what is typed in the field is saved first, so the step
  // starts from it - the cell's text is not in the drafts until it is committed.
  const stepFromBar = (setId, direction) => {
    cellControlsRef.current.get(`${setId}:weight`)?.commit?.();

    return stepSetWeight(setId, direction);
  };

  // The step typed in the bar's field. Empty means automatic again; a number
  // is kept for the exercise; anything else leaves the step as it was. The
  // answer is the step now in use, so the field can show it at once.
  const saveWeightStepFromBar = (text) => {
    const parsed = parseWeightStepInput(text);

    if (parsed.action === "keep") {
      return { step: weightStep };
    }

    onWeightStepChange?.(weightStepToStore(parsed));

    return { step: parsed.action === "set" ? parsed.step : automaticWeightStep };
  };

  barApiRef.current = {
    step: (setId, direction) => stepFromBar(setId, direction),
    repeat: (setId, direction) => startWeightRepeat(() => stepFromBar(setId, direction)),
    stop: stopWeightRepeat,
    saveStep: saveWeightStepFromBar,
    swipe: (setId, next) => swipeReps(setId, next),
  };

  const barLabelFor = (set) =>
    labelBySetId.get(set.sets_id)?.label ?? String(set.set_number ?? "");

  // The weight of this set got focus: its bar replaces any other.
  const openWeightBar = (set) => {
    const setId = set.sets_id;

    setWeightBarSetId(setId);
    setRepsBarSetId(null);
    onWeightBarOpen?.();
    setEditorBar.open({
      kind: "weight",
      ownerId: barOwnerId,
      setId,
      label: barLabelFor(set),
      step: weightStep,
      recommendedStep: recommendedWeightStep,
      canDecrease: (weightOf(set) ?? 0) > 0,
      repeatDelayMs: WEIGHT_STEP_REPEAT_DELAY_MS,
      onStep: (direction) => barApiRef.current.step(setId, direction),
      onRepeatStart: (direction) => barApiRef.current.repeat(setId, direction),
      onRepeatStop: () => barApiRef.current.stop(),
      onStepSubmit: (text) => barApiRef.current.saveStep(text),
    });
  };

  // The reps of this set got focus: the carousel - the count before, now and
  // after, to swipe - replaces any other bar.
  const openRepsBar = (set, suffix = "") => {
    const setId = set.sets_id;

    setRepsBarSetId(setId);
    setWeightBarSetId(null);
    setEditorBar.open({
      kind: "reps",
      ownerId: barOwnerId,
      setId,
      label: barLabelFor(set),
      reps: repsDrafts[setId] ?? set.reps,
      suffix,
      onChangeReps: (next) => barApiRef.current.swipe(setId, next),
      // The number the carousel is passing, in the cell, before it is saved.
      onPreviewReps: (next) =>
        cellControlsRef.current.get(`${setId}:reps`)?.preview?.(String(next)),
      onActivate: () => cellControlsRef.current.get(`${setId}:reps`)?.focus?.(),
    });
  };

  const handleOpenSetOptions = (set) => {
    set_selectedSet(set);
    setSelectedSetNote(set.note ?? "");
    setSetOptionsVisible(true);
  };

  const persistSelectedSetNote = async () => {
    if (!selectedSet) {
      return;
    }

    const currentNote = selectedSet.note ?? "";

    if (selectedSetNote === currentNote) {
      return;
    }

    await updateField("note", selectedSetNote, selectedSet.sets_id);
  };

  const handleCloseSetOptions = async () => {
    await persistSelectedSetNote();
    setSetOptionsVisible(false);
  };

  const renderEditableValue = ({
    cellKey,
    containerStyle,
    onFocus,
    onBlur,
    ...props
  }) => {
    const isActive = activeEditableCell === cellKey;

    return (
      <View
        style={[
          styles.valuePill,
          containerStyle,
          {
            backgroundColor: isActive ? cellSurface : "transparent",
            borderColor: isActive ? cellBorder : "transparent",
          },
        ]}
      >
        <ThemedEditableCell
          {...props}
          registerControl={(control) => {
            if (control) {
              cellControlsRef.current.set(cellKey, control);
            } else {
              cellControlsRef.current.delete(cellKey);
            }
          }}
          onFocus={(event) => {
            setActiveEditableCell(cellKey);
            onFocus?.(event);
          }}
          onBlur={() => {
            setActiveEditableCell((currentCell) =>
              currentCell === cellKey ? null : currentCell
            );
            onBlur?.();
          }}
        />
      </View>
    );
  };

  const renderCellContent = (key, set, rowIndex) => {
    const setType = labelBySetId.get(set.sets_id)?.type ?? resolveSetType(set);
    const typeColor = setTypeColor(setType, theme);

    switch (key) {
      case "note":
        return hasNoteText(set.note) ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("workout.note.titleWritten")}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            style={styles.note_button}
            onPress={() => {
              setNoteModalText(set.note);
              setNoteModalVisible(true);
            }}
          >
            <Note width={18} height={18} />
          </TouchableOpacity>
        ) : null;

      case "rest":
        // A drop set continues the set above it: a line joins the two where
        // the rest between them would otherwise sit.
        return setType === "drop" && rowIndex > 0 ? (
          <View
            pointerEvents="none"
            style={[styles.dropConnector, { backgroundColor: theme.dropSet }]}
          />
        ) : null;

      case "set": {
        const isPersonalRecord = isPersonalRecordSet(set);
        const isTyped = isToneRow(setType);
        const label =
          labelBySetId.get(set.sets_id)?.label ?? String(set.set_number ?? "");

        return (
          <TouchableOpacity
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={t("workout.setType.badge", { label })}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            style={[
              styles.set_chip,
              isPersonalRecord
                ? styles.set_chip_record
                : isTyped
                  ? {
                      backgroundColor: withAlpha(typeColor, 0.16),
                      borderColor: withAlpha(typeColor, 0.45),
                    }
                  : {
                      backgroundColor: setChipBackground,
                      borderColor: cellBorder,
                    },
            ]}
            onPress={() => handleOpenSetOptions(set)}
            onLongPress={() => handleOpenSetOptions(set)}
            delayLongPress={300}
          >
            {isPersonalRecord ? (
              <View style={styles.set_chip_star} pointerEvents="none">
                <Star
                  width={40}
                  height={40}
                  color={personalRecordStarColor}
                  filled
                  roundness={2.2}
                />
              </View>
            ) : null}

            <ThemedText
              style={[
                styles.set_chip_text,
                isPersonalRecord && styles.set_chip_text_record,
              ]}
              setColor={
                isPersonalRecord
                  ? personalRecordStarTextColor
                  : isTyped
                    ? typeColor
                    : setChipTextColor
              }
            >
              {label}
            </ThemedText>

            {setType === "amrap" && !isPersonalRecord ? (
              <View style={styles.set_chip_amrap} pointerEvents="none">
                <Amrap width={11} height={11} color={typeColor} />
              </View>
            ) : null}
          </TouchableOpacity>
        );
      }

      case "reps": {
        const isAmrap = setType === "amrap";
        const target =
          Number(set.amrap_target) > 0 ? Number(set.amrap_target) : null;
        // "9/6+": nine done against a target of six or more.
        const repsSuffix = isAmrap ? (target ? `/${target}+` : "AMRAP") : "";
        const draft = repsDrafts[set.sets_id];
        // The carousel in the bar over the keyboard belongs to a set that can
        // still be changed, in a table that leaves room for it.
        const hasRepsBar =
          showsSetEditors(resolvedVisibleColumns) &&
          isSteppableSet(set) &&
          isPersistedSet(set.sets_id);

        return renderEditableValue({
          cellKey: `${set.sets_id}:reps`,
          value: (draft ?? set.reps)?.toString() ?? "",
          suffix: repsSuffix,
          suffixStyle: isAmrap
            ? [styles.typeNote, { color: theme.amrap }]
            : undefined,
          showSuffixWhenEmpty: isAmrap,
          onFocus: () => {
            if (hasRepsBar) {
              openRepsBar(set, repsSuffix);
            } else {
              setEditorBar.close();
            }
          },
          // What is typed shows in the bar's carousel before it is committed.
          onLiveChange: (text) =>
            setEditorBar.update(barOwnerId, set.sets_id, { reps: text }),
          onCommit: (value) => {
            // What is typed wins over a swipe still waiting to be saved.
            discardRepsDraft(set.sets_id);
            return updateField("reps", value, set.sets_id);
          },
        });
      }

      case "rpe":
        return renderEditableValue({
          cellKey: `${set.sets_id}:rpe`,
          onFocus: () => setEditorBar.close(),
          value: set.rpe?.toString() ?? "",
          onCommit: (value) => updateField("rpe", value, set.sets_id),
        });

      case "rm_percentage":
        return renderEditableValue({
          cellKey: `${set.sets_id}:rm_percentage`,
          onFocus: () => setEditorBar.close(),
          value: set.rm_percentage?.toString() ?? "",
          suffix: "%",
          onCommit: (value) => updateRmPercentage(value, set.sets_id),
        });

      case "weight": {
        const parentWeight = dropParentWeight(displayedSets, rowIndex);
        const weight = parseWeight(set.weight);
        const drop =
          parentWeight !== null && weight !== null ? parentWeight - weight : null;
        // The bar over the keyboard (minus, plus and the step) belongs to a set
        // that can still be changed: not ticked off, not failed, and saved.
        const hasWeightBar =
          showWeightStepper && isSteppableSet(set) && isPersistedSet(set.sets_id);

        return renderEditableValue({
          cellKey: `${set.sets_id}:weight`,
          value: set.weight?.toString() ?? "",
          suffix: "kg",
          onFocus: () => {
            if (hasWeightBar) {
              openWeightBar(set);
            } else {
              setEditorBar.close();
            }
          },
          // How far it dropped from the set above: "70 kg -17,5".
          trailing:
            drop > 0 ? (
              <ThemedText
                style={[styles.typeNote, styles.dropDifference]}
                setColor={theme.dropSet}
                numberOfLines={1}
              >
                {`\u2212${formatNumber(drop, { maximumFractionDigits: 2 })}`}
              </ThemedText>
            ) : null,
          onCommit: (value) => updateWeight(value, set.sets_id),
        });
      }

      case "done": {
        const isPersonalRecord = isPersonalRecordSet(set);

        return (
          <ThemedBouncyCheckbox
            accessibilityLabel={t("workout.setList.setDone", { number: set.set_number })}
            value={Number(set.done) === 1 || Number(set.failed) === 1}
            onChange={() =>
              onToggleSet(set.sets_id, getNextSetCompletion(set), set)
            }
            size={18}
            edgeSize={2}
            checkmarkColor={
              isPersonalRecord ? personalRecordControlText : theme.cardBackground
            }
            fillColor={
              Number(set.failed) === 1
                ? theme.danger
                : isPersonalRecord
                  ? personalRecordControlFill
                  : setType === "warmup"
                    ? theme.warmup
                    : undefined
            }
          />
        );
      }

      default:
        return null;
    }
  };

  const renderAddSetCell = (key) => {
    const actions = [];

    if (key === "set") {
      actions.push(
        <TouchableOpacity
          key="add-set"
          activeOpacity={0.72}
          style={styles.addSetIconCell}
          onPress={onAddSet}
        >
          <Plus width={18} height={18} color={addSetColor} />
        </TouchableOpacity>
      );
    }

    if (key === settingsColumnKey) {
      actions.push(
        <TouchableOpacity
          key="settings"
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={t("workout.exercise.openSettings")}
          style={styles.addSetIconCell}
          onPress={onOpenSettings}
        >
          <Cogwheel width={17} height={17} color={exerciseActionColor} />
        </TouchableOpacity>
      );
    }

    return actions.length > 0 ? (
      <View style={styles.addSetActions}>{actions}</View>
    ) : null;
  };

  const handleSetRowLayout = (setId, event) => {
    const { y, height } = event.nativeEvent.layout;

    setSetRowLayouts((prev) => {
      const current = prev[setId];

      if (
        current &&
        Math.abs(current.y - y) < 0.5 &&
        Math.abs(current.height - height) < 0.5
      ) {
        return prev;
      }

      return {
        ...prev,
        [setId]: { y, height },
      };
    });
  };

  const getRestTimerState = (setId) => {
    const isActive = Number(activeRestTimer?.setId) === Number(setId);
    const isComplete =
      !isActive && Number(completedRestTimer?.setId) === Number(setId);

    // Counting up: never over a countdown, and not in the first 15 s.
    const isCountingUp =
      !isActive &&
      Number(activeCountUp?.setId) === Number(setId) &&
      isRestCountUpVisible(activeCountUp, countUpTick);

    return {
      isActive,
      isComplete,
      isCountingUp,
      remainingSeconds: isActive
        ? Math.max(0, activeRestTimer.endsAt - restTimerTick)
        : 0,
      countedSeconds: isCountingUp
        ? restCountUpElapsed(activeCountUp, countUpTick)
        : 0,
    };
  };

  // The cell's props for a rest: shown as `display` when there is one, and
  // edited as `value` either way.
  const restDividerProps = (rest) => ({
    value: rest.value,
    suffix: rest.suffix,
    ...(rest.display !== null ? { displayFormatter: () => rest.display } : null),
  });

  const renderRestDivider = (set, renderedColumns, rowIndex) => {
    const rowLayout = setRowLayouts[set.sets_id];

    if (!rowLayout) {
      return null;
    }

    // Straight into a drop set there is no rest; the connector stands in.
    if (
      rowIndex + 1 < displayedSets.length &&
      resolveSetType(displayedSets[rowIndex + 1]) === "drop"
    ) {
      return null;
    }

    // Warm-up rows are measured inside their own block, so they are placed
    // from its top. Folded, only the rest after the last one is left, under
    // the single row that stands for them all.
    let rowBottom = rowLayout.y + rowLayout.height;

    if (rowIndex < warmupSets.length) {
      if (warmupsShownFolded) {
        if (rowIndex !== warmupSets.length - 1) {
          return null;
        }

        rowBottom = warmupBlockY + foldedRowHeight;
      } else {
        rowBottom += warmupBlockY;
      }
    }

    return (
      <View
        key={`${set.sets_id}:rest-divider`}
        pointerEvents="box-none"
        style={[
          styles.container,
          styles.restDividerOverlayRow,
          {
            height: REST_DIVIDER_BUBBLE_SIZE,
            top: rowBottom - REST_DIVIDER_BUBBLE_SIZE / 2,
          },
        ]}
      >
        {renderedColumns.map((col, colIndex) => {
          const isLast = colIndex === renderedColumns.length - 1;
          const restTimerState = getRestTimerState(set.sets_id);
          const restBorderColor =
            restTimerState.isActive || restTimerState.isCountingUp
            ? primaryColor
            : restTimerState.isComplete
              ? secondaryColor
              : tableBorder;

          return (
            <View
              pointerEvents="box-none"
              key={`${set.sets_id}:rest-divider:${col.key}`}
              style={[
                styles.restDividerOverlayCell,
                styles.padding,
                col.style,
                col.mergedStyle,
                isLast && { borderRightWidth: 0 },
              ]}
            >
              {col.key === "rest" ? (
                <View
                  style={[
                    styles.restDividerBubble,
                    {
                      backgroundColor: cellSurface,
                      borderColor: restBorderColor,
                    },
                  ]}
                >
                  {restTimerState.isActive || restTimerState.isCountingUp ? (
                    <View
                      style={[
                        styles.restDividerValuePill,
                        styles.restCountdownPill,
                      ]}
                      accessibilityLabel={
                        restTimerState.isCountingUp
                          ? t("workout.setList.restCountingUp", {
                              time: formatTime(restTimerState.countedSeconds),
                            })
                          : undefined
                      }
                    >
                      <ThemedText
                        style={styles.restCountdownText}
                        setColor={setChipTextColor}
                      >
                        {formatTime(
                          restTimerState.isCountingUp
                            ? restTimerState.countedSeconds
                            : restTimerState.remainingSeconds
                        )}
                      </ThemedText>
                    </View>
                  ) : (
                    renderEditableValue({
                      cellKey: `${set.sets_id}:rest-divider`,
                      containerStyle: styles.restDividerValuePill,
                      // A counted rest reads as it did while it counted
                      // ("4.49"), not as minutes with decimals ("4.82 min").
                      // Editing it still edits the rest in the chosen unit
                      // (Utils/restCountUp.js, restDisplayFor).
                      ...restDividerProps(restDisplayFor(set, restUnit)),
                      onCommit: (value) =>
                        updateRestPause(getStoredPauseValue(value), set.sets_id),
                    })
                  )}
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    );
  };

  const renderSetRow = (set, rowIndex) => {
    const renderedColumns = getRenderedColumns(set);
    const setType = labelBySetId.get(set.sets_id)?.type ?? "working";
    const toneColor = isToneRow(setType) ? setTypeColor(setType, theme) : null;

    return (
      <View
        key={set.sets_id}
        onLayout={(event) => handleSetRowLayout(set.sets_id, event)}
        style={[
          styles.container,
          styles.setRow,
          {
            borderBottomColor: tableBorder,
          },
          rowIndex === displayedSets.length - 1 && styles.lastGrid,
        ]}
      >
        {toneColor ? (
          <View
            pointerEvents="none"
            style={[
              styles.rowTone,
              {
                backgroundColor: withAlpha(toneColor, 0.055),
                borderLeftColor: toneColor,
              },
            ]}
          />
        ) : null}

        {renderedColumns.map((col, colIndex) => {
          const isLast = colIndex === renderedColumns.length - 1;

          return (
            <View
              key={col.key}
              style={[
                styles.editable_cell,
                styles.padding,
                col.style,
                col.mergedStyle,
                {
                  borderColor: tableBorder,
                },
                isLast && { borderRightWidth: 0 },
              ]}
            >
              {renderCellContent(col.key, set, rowIndex)}
            </View>
          );
        })}
      </View>
    );
  };

  // The one row the warm-ups fold into: the last of them, a stacked badge to
  // say there are more, and a chevron where the tick was.
  const renderFoldedWarmupCell = (key, set, label) => {
    const warmupColor = theme.warmup;

    if (key === "set") {
      return (
        <View style={styles.foldedBadgeStack}>
          <View
            style={[
              styles.set_chip,
              styles.foldedBadgeBehind,
              {
                backgroundColor: withAlpha(warmupColor, 0.1),
                borderColor: withAlpha(warmupColor, 0.25),
              },
            ]}
          />
          <View
            style={[
              styles.set_chip,
              {
                backgroundColor: withAlpha(warmupColor, 0.16),
                borderColor: withAlpha(warmupColor, 0.45),
              },
            ]}
          >
            <ThemedText style={styles.set_chip_text} setColor={warmupColor}>
              {label}
            </ThemedText>
          </View>
        </View>
      );
    }

    if (key === "reps") {
      const reps = parseWeight(set?.reps);

      return reps === null ? null : (
        <ThemedText style={styles.foldedValue} setColor={theme.title}>
          {reps}
        </ThemedText>
      );
    }

    if (key === "weight") {
      const weight = parseWeight(set?.weight);

      return weight === null ? null : (
        <ThemedText style={styles.foldedValue} setColor={theme.title} numberOfLines={1}>
          {formatNumber(weight, { maximumFractionDigits: 2 })}
          <ThemedText style={styles.foldedUnit} setColor={theme.quietText}>
            {` ${t("common.kg")}`}
          </ThemedText>
        </ThemedText>
      );
    }

    if (key === "done") {
      return <Expand width={16} height={16} color={warmupColor} />;
    }

    return null;
  };

  // Above the open warm-ups: what they are, and the way to fold them.
  const renderWarmupHeader = () => (
    <TouchableOpacity
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={t("workout.setType.foldWarmups")}
      onPress={foldWarmupsByHand}
      style={[styles.warmupHeader, { borderBottomColor: tableBorder }]}
    >
      <View
        pointerEvents="none"
        style={[
          styles.rowTone,
          {
            backgroundColor: withAlpha(theme.warmup, 0.055),
            borderLeftColor: theme.warmup,
          },
        ]}
      />
      <ThemedText style={styles.warmupHeaderText} setColor={theme.warmup} numberOfLines={1}>
        {t("workout.setType.warmupCount", { count: warmupSets.length })}
      </ThemedText>
      <View style={styles.warmupHeaderChevron}>
        <Expand width={14} height={14} color={theme.warmup} />
      </View>
    </TouchableOpacity>
  );

  const renderFoldedWarmups = () => {
    const lastWarmup = warmupSets[warmupSets.length - 1];
    const label = labelBySetId.get(lastWarmup?.sets_id)?.label ?? "";
    const warmupsAreEverything = warmupSets.length === displayedSets.length;

    return (
      <ReanimatedAnimated.View
        onLayout={(event) => setFoldedRowHeight(event.nativeEvent.layout.height)}
        pointerEvents={warmupsShownFolded ? "auto" : "none"}
        style={[styles.foldedWarmups, foldedWarmupsStyle]}
      >
        <TouchableOpacity
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={t("workout.setType.warmupsFolded", {
            count: warmupSets.length,
          })}
          onPress={openWarmupsByHand}
          style={[
            styles.container,
            styles.setRow,
            { borderBottomColor: tableBorder },
            warmupsAreEverything && styles.lastGrid,
          ]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.rowTone,
              {
                backgroundColor: withAlpha(theme.warmup, 0.055),
                borderLeftColor: theme.warmup,
              },
            ]}
          />

          {activeColumns.map((col, colIndex) => (
            <View
              key={col.key}
              style={[
                styles.editable_cell,
                styles.padding,
                col.style,
                { borderColor: tableBorder },
                colIndex === activeColumns.length - 1 && { borderRightWidth: 0 },
              ]}
            >
              {renderFoldedWarmupCell(col.key, lastWarmup, label)}
            </View>
          ))}
        </TouchableOpacity>
      </ReanimatedAnimated.View>
    );
  };

  const selectedLabel = selectedSet
    ? labelBySetId.get(selectedSet.sets_id)?.label ??
      String(selectedSet.set_number ?? "")
    : "";

  return (
    <>
      <ThemedCard
        collapsable={false}
        style={[
          styles.wrapper,
          {
            backgroundColor: tableSurface,
            borderColor: tableBorder,
          },
        ]}
      >
        {hasSets && (
          <Title visibleColumns={renderedVisibleColumns} />
        )}

        {warmupSets.length > 0 ? (
          <ReanimatedAnimated.View
            onLayout={(event) => setWarmupBlockY(event.nativeEvent.layout.y)}
            style={[styles.warmupBlock, warmupBlockStyle]}
          >
            <ReanimatedAnimated.View
              onLayout={(event) =>
                setWarmupContentHeight(event.nativeEvent.layout.height)
              }
              pointerEvents={warmupsShownFolded ? "none" : "auto"}
              style={warmupRowsStyle}
            >
              {canFoldWarmups ? renderWarmupHeader() : null}
              {warmupSets.map((set, rowIndex) => renderSetRow(set, rowIndex))}
            </ReanimatedAnimated.View>

            {canFoldWarmups ? renderFoldedWarmups() : null}
          </ReanimatedAnimated.View>
        ) : null}

        {displayedSets
          .slice(warmupSets.length)
          .map((set, index) => renderSetRow(set, warmupSets.length + index))}

        <View
          style={[
            styles.container,
            styles.setRow,
            styles.addSetRow,
            {
              borderColor: tableBorder,
            },
          ]}
        >
          {activeColumns.map((col, colIndex) => {
            const isLast = colIndex === activeColumns.length - 1;

            return (
              <View
                key={`add-set-${col.key}`}
                style={[
                  styles.editable_cell,
                  styles.padding,
                  col.style,
                  {
                    borderColor: tableBorder,
                  },
                  isLast && { borderRightWidth: 0 },
                ]}
              >
                {renderAddSetCell(col.key)}
              </View>
            );
          })}
        </View>

        {showRestForSets &&
          !warmupsAnimating &&
          displayedSets.map((set, rowIndex) =>
            renderRestDivider(set, getRenderedColumns(set), rowIndex)
          )}
      </ThemedCard>

      {pendingDelete ? (
        <UndoToast
          message={t("workout.setType.deleted", { label: pendingDelete.label })}
          actionLabel={t("workout.setType.undo")}
          onUndo={undoPendingDelete}
        />
      ) : null}

      <SetTypeSheet
        visible={setOptionsVisible}
        onClose={handleCloseSetOptions}
        label={selectedLabel}
        exerciseName={exerciseName}
        setType={selectedSet ? resolveSetType(selectedSet) : "working"}
        amrapTarget={
          Number(selectedSet?.amrap_target) > 0
            ? Number(selectedSet.amrap_target)
            : null
        }
        onSelectType={changeSelectedSetType}
        onChangeAmrapTarget={changeSelectedAmrapTarget}
        onDelete={deleteSelectedSet}
        note={selectedSetNote}
        onChangeNote={setSelectedSetNote}
        onEndEditingNote={persistSelectedSetNote}
      />

      <ThemedModal
        visible={noteModalVisible}
        onClose={() => setNoteModalVisible(false)}
        title={t("workout.note.title")}
      >
        <ThemedText>{noteModalText}</ThemedText>
      </ThemedModal>

      <ThemedModal
        visible={restUnitModalVisible}
        onClose={() => setRestUnitModalVisible(false)}
        title={t("workout.setList.restModal.title")}
        style={styles.restUnitModal}
        contentStyle={styles.restUnitModalContent}
      >
        <View style={styles.restSettingsSection}>
          <ThemedText
            style={styles.restSettingsLabel}
            setColor={theme.quietText}
          >
            {t("workout.setList.restModal.unit")}
          </ThemedText>

          <View
            style={[
              styles.restUnitToggle,
              {
                backgroundColor: restSettingsFieldSurface,
                borderColor: restUnitBorderColor,
              },
            ]}
          >
            {[
              {
                unit: REST_UNIT_MINUTES,
                label: t("workout.setList.restModal.minutes"),
              },
              {
                unit: REST_UNIT_SECONDS,
                label: t("workout.setList.restModal.seconds"),
              },
            ].map((option) => {
              const selected = restUnit === option.unit;

              return (
                <TouchableOpacity
                  key={option.unit}
                  activeOpacity={0.82}
                  style={[
                    styles.restUnitOption,
                    selected && { backgroundColor: secondaryColor },
                  ]}
                  onPress={() => {
                    setRestUnit(option.unit);
                  }}
                >
                  <ThemedText
                    style={styles.restUnitOptionText}
                    setColor={selected ? selectedRestUnitTextColor : theme.text}
                  >
                    {option.label}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        <View style={styles.restSettingsSection}>
          <ThemedText
            style={styles.restSettingsLabel}
            setColor={theme.quietText}
          >
            {t("workout.setList.restModal.apply")}
          </ThemedText>

          <TouchableOpacity
            activeOpacity={0.82}
            style={[
              styles.restMirrorButton,
              {
                backgroundColor: restSettingsFieldSurface,
                borderColor: restUnitBorderColor,
              },
            ]}
            onPress={() => setMirrorRestValues((prev) => !prev)}
          >
            <View style={styles.restMirrorTextGroup}>
              <ThemedText style={styles.restMirrorTitle}>
                {t("workout.setList.restModal.mirror")}
              </ThemedText>
              <ThemedText
                style={styles.restMirrorDescription}
                setColor={theme.quietText}
              >
                {t("workout.setList.restModal.mirrorDetail")}
              </ThemedText>
            </View>

            <View
              style={[
                styles.restMirrorSwitch,
                {
                  backgroundColor: mirrorRestValues
                    ? secondaryColor
                    : restUnitBorderColor,
                },
              ]}
            >
              <View
                style={[
                  styles.restMirrorSwitchThumb,
                  mirrorRestValues && styles.restMirrorSwitchThumbActive,
                  { backgroundColor: selectedRestUnitTextColor },
                ]}
              />
            </View>
          </TouchableOpacity>
        </View>
      </ThemedModal>
    </>
  );
};

export default SetList;
