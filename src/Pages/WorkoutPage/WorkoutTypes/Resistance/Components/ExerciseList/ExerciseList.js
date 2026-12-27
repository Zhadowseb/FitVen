// src/Components/ExerciseList/ExerciseList.js
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Animated,
  TouchableOpacity,
  View,
  Vibration,
  useColorScheme,
} from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { useNavigation } from "@react-navigation/native";

import styles from "./ExerciseListStyle.js";
import { weightliftingService } from "../../../../../../Services";

import ExerciseRow from "./Components/ExerciseRow/ExerciseRow"
import PlusCircled from "../../../../../../Resources/Icons/UI-icons/PlusCircled";
import ReplayHistory from "../../../../../../Resources/Icons/UI-icons/ReplayHistory";
import ThemedText from "../../../../../../Resources/ThemedComponents/ThemedText";
import { Colors } from "../../../../../../Resources/GlobalStyling/colors";
import { EXERCISE_COLLAPSE_DURATION_MS } from "./exerciseCollapseAnimation";
import { useTranslation } from "@localization";
import { carriedRestOf, plannedRestSeconds } from "@utils/restCountUp";

const ExerciseList = ({
  workout_id,
  refreshing,
  updateUI,
  showCompletedExercises = false,
  expansionAction,
  onReorderDragChange,
  onRestTimerStart,
  onRestTimerCancel,
  onWorkoutMetadataChange,
  onExerciseCountChange,
  onSetCompleted,
  collapsedSetsVisible = true,
  collapsedCardLayout = "compact",
  isWorkoutDone = false,
  topAreaBottom = null,
}) => {
  const [exercises, setExercises] = useState([]);
  const [expandedExercises, setExpandedExercises] = useState({});
  const [loading, setLoading] = useState(false);
  const [dragState, setDragState] = useState(null);

  const db = useSQLiteContext();
  const navigation = useNavigation();
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;
  const rowLayoutsRef = useRef({});
  const dragContextRef = useRef(null);
  const dragTargetIndexRef = useRef(null);
  const dragOffsetYValueRef = useRef(0);
  const dragOffsetY = useRef(new Animated.Value(0)).current;
  const loadRequestIdRef = useRef(0);
  const optimisticSetCounterRef = useRef(0);
  // Expansion is restored after the drag settles; the flag tells the layout
  // effect that row heights changed and the drag context must be re-measured.
  const expandedBeforeDragRef = useRef(null);
  const needsDragContextRefreshRef = useRef(false);
  const draggingExerciseId = dragState?.exerciseId ?? null;

  const visibleExercises = useMemo(
    () =>
      exercises.filter(
        (item) => showCompletedExercises || Number(item.done) !== 1
      ),
    [exercises, showCompletedExercises]
  );

  useEffect(() => {
    onExerciseCountChange?.(visibleExercises.length);
  }, [onExerciseCountChange, visibleExercises.length]);

  const moveExercise = (items, fromIndex, toIndex) => {
    const nextItems = [...items];
    const [movedItem] = nextItems.splice(fromIndex, 1);
    nextItems.splice(toIndex, 0, movedItem);
    return nextItems;
  };

  const mergeVisibleExerciseOrder = (allExercises, nextVisibleExercises) => {
    const visibleExerciseIds = new Set(
      nextVisibleExercises.map((exercise) => exercise.exercise_id)
    );
    let visibleIndex = 0;

    return allExercises.map((exercise) => {
      if (!visibleExerciseIds.has(exercise.exercise_id)) {
        return exercise;
      }

      const nextExercise = nextVisibleExercises[visibleIndex];
      visibleIndex += 1;
      return nextExercise;
    });
  };

  const applyLoadedExercises = useCallback((nextExercises) => {
    setExercises(nextExercises);
    setExpandedExercises((prev) => {
      const nextExpandedExercises = {};

      for (const exercise of nextExercises) {
        nextExpandedExercises[exercise.exercise_id] =
          prev[exercise.exercise_id] ?? false;
      }

      return nextExpandedExercises;
    });
  }, []);

  const shouldRequestHydration = useCallback((nextExercises) => {
    if (nextExercises.length === 0) {
      return true;
    }

    return nextExercises.some((exercise) => {
      const expectedSetCount = Number(exercise.plannedSetCount) || 0;
      const actualSetCount = Number(exercise.setCount) || 0;
      return expectedSetCount > 0 && actualSetCount === 0;
    });
  }, []);

  const loadExercises = useCallback(async () => {
    const requestId = loadRequestIdRef.current + 1;
    loadRequestIdRef.current = requestId;

    try {
      setLoading(true);

      const localExercises = await weightliftingService.getWorkoutExercises(
        db,
        workout_id,
        { ensureHydrated: false }
      );

      if (loadRequestIdRef.current !== requestId) {
        return;
      }

      applyLoadedExercises(localExercises);

      if (!shouldRequestHydration(localExercises)) {
        return;
      }

      const hydratedExercises = await weightliftingService.getWorkoutExercises(
        db,
        workout_id,
        { ensureHydrated: true }
      );

      if (loadRequestIdRef.current !== requestId) {
        return;
      }

      applyLoadedExercises(hydratedExercises);
      await onWorkoutMetadataChange?.();

    } catch (error) {
      console.error("Error loading exercises", error);
    } finally {
      if (loadRequestIdRef.current === requestId) {
        setLoading(false);
      }
    }
  }, [
    applyLoadedExercises,
    db,
    onWorkoutMetadataChange,
    shouldRequestHydration,
    workout_id,
  ]);

  const normalizeSetCompletion = (completion) => {
    if (typeof completion === "object" && completion !== null) {
      const doneValue = completion.done ? 1 : 0;

      return {
        done: doneValue,
        failed: doneValue === 1 && completion.failed ? 1 : 0,
      };
    }

    return {
      done: completion ? 1 : 0,
      failed: 0,
    };
  };


  const getSetRestTimerPayload = (setsId, sourceSet = null) => {
    for (const exercise of exercises) {
      const sets = exercise.sets ?? [];
      const setIndex = sets.findIndex(
        (set) => Number(set.sets_id) === Number(setsId)
      );

      if (setIndex < 0) {
        continue;
      }

      const storedSet = sets[setIndex];
      const fromSource =
        sourceSet && Object.prototype.hasOwnProperty.call(sourceSet, "pause");
      // A rest the app counted after this set last time is no rest to count
      // down: ticked off again, it counts up again (@utils/restCountUp).
      const restSeconds = plannedRestSeconds(fromSource ? sourceSet : storedSet);

      if (restSeconds <= 0) {
        return null;
      }

      return {
        setId: storedSet.sets_id,
        exerciseId: exercise.exercise_id,
        exerciseName: exercise.exercise_name,
        setNumber: storedSet.set_number,
        durationSeconds: restSeconds,
      };
    }

    return null;
  };

  const applySetCompletionOptimistic = (setsId, completion) => {
    const { done, failed } = normalizeSetCompletion(completion);

    setExercises((prevExercises) =>
      prevExercises.map((exercise) => {
        let didUpdateSet = false;
        const nextSets = (exercise.sets ?? []).map((set) => {
          if (Number(set.sets_id) !== Number(setsId)) {
            return set;
          }

          didUpdateSet = true;
          return {
            ...set,
            done,
            failed,
          };
        });

        if (!didUpdateSet) {
          return exercise;
        }

        return {
          ...exercise,
          sets: nextSets,
          done:
            nextSets.length > 0 &&
            nextSets.every((set) => Number(set.done) === 1)
              ? 1
              : 0,
        };
      })
    );
  };

  const applyPersonalRecordFlagsOptimistic = (setsId, personalRecordSetIds) => {
    if (!Array.isArray(personalRecordSetIds)) {
      return;
    }

    const personalRecordIds = new Set(
      personalRecordSetIds.map((setId) => Number(setId))
    );

    setExercises((prevExercises) =>
      prevExercises.map((exercise) => {
        const ownsSet = (exercise.sets ?? []).some(
          (set) => Number(set.sets_id) === Number(setsId)
        );

        if (!ownsSet) {
          return exercise;
        }

        const nextSets = (exercise.sets ?? []).map((set) => ({
          ...set,
          personal_record: personalRecordIds.has(Number(set.sets_id)) ? 1 : 0,
        }));

        return {
          ...exercise,
          sets: nextSets,
          hasPersonalRecord: nextSets.some(
            (set) =>
              Number(set.personal_record) === 1 &&
              Number(set.done) === 1 &&
              Number(set.failed) !== 1
          ),
        };
      })
    );
  };

  // Adding a set costs six queries plus a workout relabel, so the row is
  // inserted locally first and reconciled when loadExercises catches up.
  const addSetToExercise = useCallback(
    async (exerciseId) => {
      const placeholderId = `pending-${exerciseId}-${optimisticSetCounterRef.current++}`;

      setExercises((prevExercises) =>
        prevExercises.map((exercise) => {
          if (Number(exercise.exercise_id) !== Number(exerciseId)) {
            return exercise;
          }

          const sets = exercise.sets ?? [];
          // The same three fields the service copies. Repeated here so the row
          // appears already filled in: leaving it blank would show empty boxes
          // for as long as the write takes and then fill them in by itself,
          // which looks like the app typing over you.
          const previousSet = sets[sets.length - 1];

          return {
            ...exercise,
            setCount: sets.length + 1,
            sets: [
              ...sets,
              {
                sets_id: placeholderId,
                set_number: sets.length + 1,
                reps: previousSet?.reps ?? null,
                weight: previousSet?.weight ?? null,
                rpe: null,
                // Not a rest the app counted: the service does not copy one.
                pause: carriedRestOf(previousSet),
                rm_percentage: null,
                personal_record: 0,
                done: 0,
                failed: 0,
                isPending: true,
              },
            ],
          };
        })
      );

      try {
        await weightliftingService.addSetToExercise(db, exerciseId);
      } catch (error) {
        console.error("addSetToExercise failed:", error);
      }

      loadExercises();
      onWorkoutMetadataChange?.();
    },
    [db, loadExercises, onWorkoutMetadataChange]
  );

  const updateSetDone = async (sets_id, completion, sourceSet = null) => {
    // Placeholder rows have no database id yet.
    if (!Number.isFinite(Number(sets_id))) {
      return;
    }

    const { done, failed } = normalizeSetCompletion(completion);
    const restTimerPayload =
      done === 1 && failed !== 1
        ? getSetRestTimerPayload(sets_id, sourceSet)
        : null;

    applySetCompletionOptimistic(sets_id, { done, failed });

    if (restTimerPayload) {
      onRestTimerStart?.(restTimerPayload);
    } else if (done !== 1 || failed === 1) {
      onRestTimerCancel?.(sets_id);
    }

    if (done === 1 && failed !== 1) {
      onSetCompleted?.();
    }

    try {
      const result = await weightliftingService.updateStrengthSetDone(db, {
        workoutId: workout_id,
        setId: sets_id,
        done,
        failed,
      });

      applyPersonalRecordFlagsOptimistic(
        sets_id,
        result?.personalRecordSetIds
      );

      //Reloades ui
      loadExercises();
      updateUI();

    } catch (error) {
      console.error("updateSetDone failed:", error);
      if (restTimerPayload) {
        onRestTimerCancel?.(sets_id);
      }
      loadExercises();
    }
  };


  useEffect(() => {
    loadExercises();
  }, [loadExercises, refreshing]);

  useEffect(() => {
    const unsubscribe = navigation.addListener("focus", () => {
      loadExercises();
    });

    return unsubscribe;
  }, [loadExercises, navigation]);

  useEffect(() => {
    if (!expansionAction?.type) {
      return;
    }

    setExpandedExercises((prev) => {
      const nextExpandedExercises = { ...prev };

      for (const exercise of exercises) {
        nextExpandedExercises[exercise.exercise_id] =
          expansionAction.type === "expand";
      }

      return nextExpandedExercises;
    });
  }, [expansionAction]);

  const toggleExpanded = (exerciseId) => {
    setExpandedExercises((prev) => ({
      ...prev,
      [exerciseId]: !prev[exerciseId],
    }));
  };

  const handleExerciseLayout = (exerciseId, event) => {
    const { y, height } = event.nativeEvent.layout;
    rowLayoutsRef.current[exerciseId] = { y, height };
  };

  const getTargetIndexForDrag = (dragContext, dy) => {
    const currentCenterY = dragContext.startCenterY + dy;
    let targetIndex = 0;

    for (const exercise of dragContext.baseVisibleExercises) {
      if (exercise.exercise_id === dragContext.exerciseId) {
        continue;
      }

      const rowLayout = dragContext.layoutsById[exercise.exercise_id];

      if (!rowLayout) {
        continue;
      }

      if (currentCenterY > rowLayout.y + rowLayout.height / 2) {
        targetIndex += 1;
      }
    }

    return Math.max(
      0,
      Math.min(dragContext.baseVisibleExercises.length - 1, targetIndex)
    );
  };

  const getFinalTopForTargetIndex = (dragContext, targetIndex) => {
    const activeLayout = dragContext.layoutsById[dragContext.exerciseId];

    if (!activeLayout || targetIndex === dragContext.startIndex) {
      return activeLayout?.y ?? 0;
    }

    const targetExercise = dragContext.baseVisibleExercises[targetIndex];
    const targetLayout = targetExercise
      ? dragContext.layoutsById[targetExercise.exercise_id]
      : null;

    if (!targetLayout) {
      return activeLayout.y;
    }

    if (targetIndex > dragContext.startIndex) {
      return targetLayout.y + targetLayout.height - dragContext.activeHeight;
    }

    return targetLayout.y;
  };

  const finishDrag = useCallback(() => {
    dragContextRef.current = null;
    dragTargetIndexRef.current = null;
    dragOffsetYValueRef.current = 0;
    dragOffsetY.setValue(0);
    setDragState(null);
    needsDragContextRefreshRef.current = false;

    if (expandedBeforeDragRef.current) {
      setExpandedExercises(expandedBeforeDragRef.current);
      expandedBeforeDragRef.current = null;
    }

    onReorderDragChange?.(false);
  }, [dragOffsetY, onReorderDragChange]);

  const handleDragStart = useCallback(
    (exerciseId) => {
      const startIndex = visibleExercises.findIndex(
        (exercise) => exercise.exercise_id === exerciseId
      );
      const rowLayout = rowLayoutsRef.current[exerciseId];

      if (startIndex < 0 || visibleExercises.length < 2 || !rowLayout) {
        return false;
      }

      const layoutsById = {};
      for (const exercise of visibleExercises) {
        layoutsById[exercise.exercise_id] =
          rowLayoutsRef.current[exercise.exercise_id];
      }

      dragContextRef.current = {
        exerciseId,
        startIndex,
        targetIndex: startIndex,
        activeHeight: rowLayout.height,
        startCenterY: rowLayout.y + rowLayout.height / 2,
        baseExercises: exercises,
        baseVisibleExercises: visibleExercises,
        layoutsById,
      };
      dragTargetIndexRef.current = startIndex;
      dragOffsetY.stopAnimation();
      dragOffsetY.setValue(0);
      dragOffsetYValueRef.current = 0;
      setDragState({
        exerciseId,
        startIndex,
        targetIndex: startIndex,
        activeHeight: rowLayout.height,
        isSettling: false,
      });
      // Collapsing every card makes the list short enough to see where the
      // exercise is going. The rows change height, so the context captured
      // above is re-measured once the new layout lands.
      expandedBeforeDragRef.current = expandedExercises;
      needsDragContextRefreshRef.current = true;
      setExpandedExercises({});

      onReorderDragChange?.(true);
      Vibration.vibrate(12);
      return true;
    },
    [
      dragOffsetY,
      exercises,
      expandedExercises,
      onReorderDragChange,
      visibleExercises,
    ]
  );

  // Re-measure after the collapse so the drop target is calculated against the
  // heights the user is actually looking at.
  useEffect(() => {
    if (!dragState || dragState.isSettling) {
      return;
    }

    if (!needsDragContextRefreshRef.current) {
      return;
    }

    // Waits out the collapse animation: mid-animation heights would give the
    // wrong drop target.
    const timeout = setTimeout(() => {
      {
        const dragContext = dragContextRef.current;

        if (!dragContext) {
          return;
        }

        const layoutsById = {};
        for (const exercise of dragContext.baseVisibleExercises) {
          layoutsById[exercise.exercise_id] =
            rowLayoutsRef.current[exercise.exercise_id];
        }

        const rowLayout = layoutsById[dragContext.exerciseId];

        if (!rowLayout) {
          return;
        }

        needsDragContextRefreshRef.current = false;
        dragContextRef.current = {
          ...dragContext,
          layoutsById,
          activeHeight: rowLayout.height,
          startCenterY: rowLayout.y + rowLayout.height / 2,
        };
        setDragState((previous) =>
          previous &&
          previous.exerciseId === dragContext.exerciseId &&
          !previous.isSettling
            ? { ...previous, activeHeight: rowLayout.height }
            : previous
        );
      }
    }, EXERCISE_COLLAPSE_DURATION_MS + 40);

    return () => {
      clearTimeout(timeout);
    };
  }, [dragState]);

  const handleDragMove = useCallback((dy) => {
    const dragContext = dragContextRef.current;

    if (!dragContext) {
      return;
    }

    dragOffsetYValueRef.current = dy;
    dragOffsetY.setValue(dy);

    const targetIndex = getTargetIndexForDrag(dragContext, dy);
    if (targetIndex === dragTargetIndexRef.current) {
      return;
    }

    dragTargetIndexRef.current = targetIndex;
    dragContextRef.current = {
      ...dragContext,
      targetIndex,
    };
    setDragState((prev) =>
      prev
        ? {
            ...prev,
            targetIndex,
          }
        : prev
    );
  }, [dragOffsetY]);

  const handleDragEnd = useCallback(async () => {
    const dragContext = dragContextRef.current;

    if (!dragContext) {
      return;
    }

    const targetIndex = dragTargetIndexRef.current ?? dragContext.startIndex;
    const nextVisibleExercises = moveExercise(
      dragContext.baseVisibleExercises,
      dragContext.startIndex,
      targetIndex
    );
    const nextExercises = mergeVisibleExerciseOrder(
      dragContext.baseExercises,
      nextVisibleExercises
    );
    const currentTop =
      (dragContext.layoutsById[dragContext.exerciseId]?.y ?? 0) +
      dragOffsetYValueRef.current;
    const finalTop = getFinalTopForTargetIndex(dragContext, targetIndex);
    const finalOffset = currentTop - finalTop;
    const didReorder = targetIndex !== dragContext.startIndex;

    setDragState({
      exerciseId: dragContext.exerciseId,
      startIndex: targetIndex,
      targetIndex,
      activeHeight: dragContext.activeHeight,
      isSettling: true,
    });
    dragOffsetY.setValue(finalOffset);

    if (didReorder) {
      setExercises(nextExercises);
    }

    Animated.timing(dragOffsetY, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start(() => {
      finishDrag();
    });

    if (!didReorder) {
      return;
    }

    const nextExerciseIds = nextExercises
      .map((exercise) => Number(exercise?.exercise_id))
      .filter((exerciseId) => Number.isFinite(exerciseId));

    if (nextExerciseIds.length !== nextExercises.length) {
      console.error("Exercise reorder failed: invalid exercise id payload", {
        exerciseIds: nextExercises.map((exercise) => exercise?.exercise_id),
      });
      loadExercises();
      return;
    }

    try {
      await weightliftingService.reorderWorkoutExercises(db, {
        workoutId: workout_id,
        exerciseIds: nextExerciseIds,
      });
      updateUI?.();
    } catch (error) {
      console.error("Exercise reorder failed:", error);
      loadExercises();
    }
  }, [db, dragOffsetY, finishDrag, updateUI, workout_id]);

  const getDragWrapperStyle = (exerciseId) => {
    if (!dragState) {
      return null;
    }

    if (dragState.exerciseId === exerciseId) {
      return {
        transform: [
          { translateY: dragOffsetY },
          { scale: dragState.isSettling ? 1 : 1.02 },
        ],
      };
    }

    if (dragState.isSettling) {
      return null;
    }

    const exerciseIndex = visibleExercises.findIndex(
      (exercise) => exercise.exercise_id === exerciseId
    );

    if (exerciseIndex < 0) {
      return null;
    }

    const { startIndex, targetIndex, activeHeight } = dragState;

    if (targetIndex > startIndex) {
      if (exerciseIndex > startIndex && exerciseIndex <= targetIndex) {
        return { transform: [{ translateY: -activeHeight }] };
      }
    }

    if (targetIndex < startIndex) {
      if (exerciseIndex >= targetIndex && exerciseIndex < startIndex) {
        return { transform: [{ translateY: activeHeight }] };
      }
    }

    return null;
  };

  const renderItem = (item) => (
    <Animated.View
      key={item.exercise_id}
      onLayout={(event) => handleExerciseLayout(item.exercise_id, event)}
      style={[
        styles.dragWrapper,
        draggingExerciseId === item.exercise_id && styles.dragWrapperActive,
        getDragWrapperStyle(item.exercise_id),
      ]}
    >

      <ExerciseRow 
        exercise={item}
        workoutId={workout_id}
        isExpanded={Boolean(expandedExercises[item.exercise_id])}
        onToggleExpanded={() => toggleExpanded(item.exercise_id)}
        updateUI={updateUI}
        onAddSet={addSetToExercise}
        onToggleSet={updateSetDone}
        isDragging={draggingExerciseId === item.exercise_id}
        onDragStart={() => handleDragStart(item.exercise_id)}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onWorkoutMetadataChange={onWorkoutMetadataChange}
        collapsedSetsVisible={collapsedSetsVisible}
        collapsedCardLayout={collapsedCardLayout}
        isWorkoutDone={isWorkoutDone}
        topAreaBottom={topAreaBottom}
      />
    </Animated.View>
  );

  return (
    <>
    <View>
      {visibleExercises.map((item) => renderItem(item))}
    </View>

    {/* BUG-10: a program day with no exercises was a blank screen. A finished
        one was worse - the add buttons hide when a workout is done, so a day
        ticked off by mistake had nothing on it and no way to put anything
        there. Only the back button led anywhere. */}
    {visibleExercises.length === 0 && (
      <View style={styles.emptyExercises}>
        <ThemedText style={styles.emptyExercisesText} setColor={quietText}>
          {isWorkoutDone
            ? t("workout.exerciseList.emptyFinished")
            : t("workout.exerciseList.empty")}
        </ThemedText>
      </View>
    )}

    {(!isWorkoutDone || visibleExercises.length === 0) && (
      // Two ways in rather than one bare plus: the whole catalog, and the
      // handful of exercises the last four workouts actually used, which is
      // what someone adding to a session mid-workout is usually reaching for.
      <View style={styles.addExerciseRow}>
        <TouchableOpacity
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityLabel={t("workout.exerciseList.addRecentLabel")}
          style={[styles.addExerciseButton, { borderColor: quietText }]}
          onPress={() => {
            navigation.navigate("ExerciseCatalogPage", {
              workoutPicker: { workoutId: workout_id },
              initialFilter: "recent",
            });
          }}
        >
          <ReplayHistory width={17} height={17} color={quietText} />
          <ThemedText style={styles.addExerciseButtonText} setColor={quietText}>
            {t("workout.exerciseList.recent")}
          </ThemedText>
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.86}
          accessibilityRole="button"
          accessibilityLabel={t("workout.exerciseList.addFromCatalogLabel")}
          style={[styles.addExerciseButton, { borderColor: quietText }]}
          onPress={() => {
            navigation.navigate("ExerciseCatalogPage", {
              workoutPicker: { workoutId: workout_id },
            });
          }}
        >
          <PlusCircled width={17} height={17} color={quietText} />
          <ThemedText style={styles.addExerciseButtonText} setColor={quietText}>
            {t("workout.exerciseList.allExercises")}
          </ThemedText>
        </TouchableOpacity>
      </View>
    )}
    </>
  );
};

export default ExerciseList;
