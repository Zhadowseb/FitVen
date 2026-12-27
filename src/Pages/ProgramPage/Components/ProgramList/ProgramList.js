import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Image,
  RefreshControl,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { useFocusEffect, useNavigation } from "@react-navigation/native";

import styles from "./ProgramListStyle";
import { programService } from "../../../../Services";
import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import CoverGradient from "../../../../Resources/Components/CoverGradient";
import ProgressBar from "../../../../Resources/Components/ProgressBar";
import StatusPill from "../../../../Resources/Components/StatusPill";
import Checkmark from "../../../../Resources/Icons/UI-icons/Checkmark";
import { getWorkoutIconConfig } from "../../../../Resources/Icons/WorkoutLabels";
import { getWorkoutCoverImage } from "../../../../Utils/workoutCoverImages";
import {
  PageScrollView,
  ThemedCard,
  ThemedButton,
  ThemedText,
  ThemedTitle,
} from "../../../../Resources/ThemedComponents";
import {
  getProgramDateRange,
  getProgramEndDate,
} from "../../../../Utils/programUtils";
import {
  formatDate,
  getTodaysDate,
  parseCustomDate,
} from "../../../../Utils/dateUtils";
import StartProgramModal from "../../../ProgramOverviewPage/Components/StartProgramModal";
import { useTranslation } from "@localization";
import { workoutTypeLabel } from "@utils/workoutTypeLabel";

// "Dark glass" type pill — alpha-tinted one-offs with no shared token.
const TYPE_PILL_GLASS = {
  dark: { background: "rgba(10, 11, 15, 0.72)", border: "rgba(255, 255, 255, 0.14)" },
  light: { background: "rgba(255, 255, 255, 0.88)", border: "rgba(15, 17, 22, 0.14)" },
};

const RESISTANCE_WORKOUT_TYPES = new Set([
  "Resistance",
  "StrengthTraining",
  "Upperbody",
  "Legs",
]);

// Labels are keys, translated at render so they follow a language switch.
const STATUS_FILTERS = [
  { key: "ALL", labelKey: "programs.list.filters.all" },
  {
    key: "ACTIVE",
    labelKey: "programs.list.filters.active",
    emptyKey: "programs.list.filteredEmpty.active",
  },
  {
    key: "COMPLETE",
    labelKey: "programs.list.filters.complete",
    emptyKey: "programs.list.filteredEmpty.complete",
  },
  {
    key: "NOT_STARTED",
    labelKey: "programs.list.filters.draft",
    emptyKey: "programs.list.filteredEmpty.draft",
  },
];

// Stored workout types to their display keys; anything else goes through
// workoutTypeLabel (Utils/workoutTypeLabel.js).
const WORKOUT_TYPE_LABEL_KEYS = {
  Resistance: "workoutStart.types.resistance",
  Run: "workoutStart.types.run",
  Walk: "workoutStart.types.walk",
};

function normalizeWorkoutType(type) {
  return RESISTANCE_WORKOUT_TYPES.has(type) ? "Resistance" : type;
}

function parseWorkoutTypes(value) {
  if (!value) {
    return [];
  }

  const seenTypes = new Set();

  return String(value)
    .split(",")
    .map((type) => normalizeWorkoutType(type.trim()))
    .filter((type) => {
      if (!type || seenTypes.has(type)) {
        return false;
      }

      seenTypes.add(type);
      return true;
    });
}

const ProgramList = ({ refreshKey, onCreateProgram }) => {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const db = useSQLiteContext();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const primaryTextColor = theme.primaryText ?? theme.primary;

  const [programs, setPrograms] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [todayWorkoutByProgramId, setTodayWorkoutByProgramId] = useState({});
  const [startProgramTarget, setStartProgramTarget] = useState(null);
  const [isStartingProgram, setIsStartingProgram] = useState(false);
  const hasHandledInitialFocusRef = useRef(false);
  const typePillGlass =
    colorScheme === "dark" ? TYPE_PILL_GLASS.dark : TYPE_PILL_GLASS.light;

  const loadPrograms = useCallback(async ({ showLoader = false } = {}) => {
    try {
      if (showLoader) {
        setLoading(true);
      }

      setErrorMessage("");

      // SPM-4: a program whose last day has passed finishes itself, so the
      // list cannot show something as ACTIVE two months after it ended and
      // the home screen cannot link to it as the programme in progress.
      await programService.completeExpiredPrograms(db);

      const todayDate = getTodaysDate();
      const [rows, todaySnapshots] = await Promise.all([
        programService.getProgramsOverview(db),
        programService.getTodayProgramSnapshots(db, { date: todayDate }),
      ]);

      setPrograms(
        rows.map((program) => ({
          ...program,
          end_date: getProgramEndDate(program.start_date, program.day_count),
        }))
      );

      // Only unfinished sessions count - a program whose day is already done
      // has nothing to continue, so its card falls back to "Open program".
      const nextWorkoutByProgram = {};

      for (const snapshot of todaySnapshots) {
        const workout = snapshot.workouts.find(
          (candidate) => Number(candidate.done) !== 1
        );

        if (!workout) {
          continue;
        }

        nextWorkoutByProgram[snapshot.program.program_id] = {
          workout_id: workout.workout_id,
          workout_label: workout.label,
          workout_type: workout.workout_type ?? workout.label ?? "Resistance",
          day: snapshot.day?.Weekday,
          date: todayDate,
        };
      }

      setTodayWorkoutByProgramId(nextWorkoutByProgram);
    } catch (error) {
      console.error("Error loading programs", error);
      setErrorMessage(
        error instanceof Error && error.message
          ? error.message
          : t("programs.list.loadFailed")
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [db, t]);

  const refreshPrograms = () => {
    setRefreshing(true);
    loadPrograms();
  };

  useEffect(() => {
    loadPrograms({ showLoader: true });
  }, [loadPrograms, refreshKey]);

  useFocusEffect(
    useCallback(() => {
      if (!hasHandledInitialFocusRef.current) {
        hasHandledInitialFocusRef.current = true;
        return undefined;
      }

      loadPrograms();
      return undefined;
    }, [loadPrograms])
  );

  const openProgram = (program) => {
    navigation.navigate("ProgramOverviewPage", {
      program_id: program.program_id,
      program_name: program.program_name,
      start_date: program.start_date,
    });
  };

  const continueTraining = (program) => {
    const todayWorkout = todayWorkoutByProgramId[program.program_id];

    if (!todayWorkout) {
      openProgram(program);
      return;
    }

    navigation.navigate("WorkoutPage", {
      ...todayWorkout,
      program_id: program.program_id,
    });
  };

  const startProgram = async (selectedWeek) => {
    if (!startProgramTarget || isStartingProgram) {
      return;
    }

    try {
      setIsStartingProgram(true);
      await programService.startProgram(db, {
        programId: startProgramTarget.program_id,
        startDate: formatDate(selectedWeek),
      });

      setStartProgramTarget(null);
      await loadPrograms();
    } catch (error) {
      console.error("startProgram failed:", error);
      // SPM-3: only one program runs at a time now, and the refusal names the
      // one still going. Logged to the console, the button did nothing.
      Alert.alert(
        t("programs.start.failedTitle"),
        error instanceof Error
          ? error.message
          : t("programs.start.failedMessage")
      );
    } finally {
      setIsStartingProgram(false);
    }
  };

  const isInitialLoading = loading && programs.length === 0;
  const skeletonTone = withAlpha(theme.title, 0.07);
  const filteredPrograms =
    statusFilter === "ALL"
      ? programs
      : programs.filter((program) => program.status === statusFilter);
  const activeFilterEmptyKey =
    STATUS_FILTERS.find((filter) => filter.key === statusFilter)?.emptyKey ??
    null;

  return (
    <PageScrollView
      contentContainerStyle={styles.listContainer}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refreshPrograms}
          tintColor={theme.primary}
          colors={[theme.primary]}
          progressBackgroundColor={theme.cardBackground}
        />
      }
    >
      {(programs.length > 0 || isInitialLoading) && (
        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((filter) => {
            const isSelected = statusFilter === filter.key;

            return (
              <TouchableOpacity
                key={filter.key}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: isSelected }}
                onPress={() => setStatusFilter(filter.key)}
                style={[
                  styles.filterChip,
                  isSelected
                    ? {
                        backgroundColor: theme.primary,
                        borderColor: theme.primary,
                      }
                    : {
                        backgroundColor: theme.chipBackground,
                        borderColor: theme.cardBorder,
                      },
                ]}
              >
                {isSelected ? (
                  <Checkmark
                    width={12}
                    height={12}
                    color={theme.ink}
                    thickness={3}
                  />
                ) : null}

                <ThemedText
                  style={[
                    styles.filterChipText,
                    isSelected && styles.filterChipTextSelected,
                  ]}
                  setColor={isSelected ? theme.ink : theme.text}
                >
                  {t(filter.labelKey)}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      )}

      <View style={styles.listHeader}>
        <ThemedText style={styles.listHeaderLabel} setColor={theme.quietText}>
          {t("programs.list.yourPrograms")}
        </ThemedText>
        <View
          style={[styles.countBadge, { backgroundColor: theme.chipBackground }]}
        >
          <ThemedText style={styles.countBadgeText} setColor={theme.text}>
            {isInitialLoading ? "-" : filteredPrograms.length}
          </ThemedText>
        </View>
      </View>

      {errorMessage ? (
        <ThemedCard style={styles.errorCard}>
          <View style={styles.errorContent}>
            <ThemedTitle type="h3" style={styles.errorTitle}>
              {t("programs.list.unavailableTitle")}
            </ThemedTitle>

            <ThemedText style={styles.errorText} setColor={theme.quietText}>
              {errorMessage}
            </ThemedText>

            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.84}
              disabled={loading}
              onPress={() => loadPrograms({ showLoader: true })}
              style={[styles.errorAction, { backgroundColor: theme.primary }]}
            >
              <ThemedText
                style={styles.errorActionText}
                setColor={theme.textInverted ?? theme.cardBackground}
              >
                {t("common.retry")}
              </ThemedText>
            </TouchableOpacity>
          </View>
        </ThemedCard>
      ) : null}

      {isInitialLoading
        ? [0, 1].map((skeletonIndex) => (
            <View
              key={`skeleton-${skeletonIndex}`}
              style={[
                styles.skeletonCard,
                {
                  backgroundColor: theme.cardBackground,
                  borderColor: theme.cardBorder,
                },
              ]}
            >
              <View
                style={[
                  styles.skeletonCover,
                  { backgroundColor: skeletonTone },
                ]}
              />

              <View style={styles.skeletonBody}>
                <View
                  style={[
                    styles.skeletonLine,
                    styles.skeletonLineShort,
                    { backgroundColor: skeletonTone },
                  ]}
                />
                <View
                  style={[
                    styles.skeletonLine,
                    styles.skeletonLineTitle,
                    { backgroundColor: skeletonTone },
                  ]}
                />
                <View
                  style={[
                    styles.skeletonLine,
                    styles.skeletonLineWide,
                    { backgroundColor: skeletonTone },
                  ]}
                />
                <View
                  style={[styles.skeletonBar, { backgroundColor: skeletonTone }]}
                />
              </View>
            </View>
          ))
        : null}

      {filteredPrograms.map((item) => {
        const totalWorkouts = Number(item.workout_count) || 0;
        const completedWorkouts = Number(item.completed_workout_count) || 0;
        const isDraft = item.status === "NOT_STARTED";
        const isCompleted =
          item.status === "COMPLETE" ||
          (!isDraft &&
            totalWorkouts > 0 &&
            completedWorkouts >= totalWorkouts);
        // A draft used to be pinned at 0% no matter what its workouts said,
        // so a card could read "5/5 workouts" next to "Progress 0%". The count
        // means the same thing on every card, so the percentage does too.
        const progressPercent = isCompleted
          ? 100
          : totalWorkouts > 0
          ? Math.min(
              100,
              Math.round((completedWorkouts / totalWorkouts) * 100)
            )
          : 0;
        const dateRange = isDraft
          ? t("programs.status.draftUpper")
          : getProgramDateRange(item.start_date, item.end_date);
        const workoutTypes = parseWorkoutTypes(item.workout_types);
        const primaryWorkoutType = workoutTypes[0] ?? null;
        const workoutIcon = getWorkoutIconConfig(primaryWorkoutType);
        const WorkoutIcon = workoutIcon?.Icon;
        const coverImage = getWorkoutCoverImage(primaryWorkoutType);
        const cardIconColor = theme.title;
        // Active/complete get a colored left rail + matching border so the
        // status reads at a glance; draft keeps the neutral hairline.
        const statusAccent = isCompleted
          ? theme.secondary
          : isDraft
          ? null
          : theme.primary;

        return (
          <ThemedCard
            key={item.program_id}
            style={[
              styles.card,
              statusAccent ? { borderColor: statusAccent } : null,
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.92}
              onPress={() => openProgram(item)}
            >
              <View style={styles.cover}>
                <Image
                  source={coverImage}
                  resizeMode="cover"
                  style={styles.coverImage}
                />
                <CoverGradient
                  color={theme.cardBackground}
                  stops={[
                    { offset: "20%", opacity: isCompleted ? 0.25 : 0.1 },
                    { offset: "100%", opacity: 1 },
                  ]}
                />

                {isDraft ? (
                  <StatusPill
                    label={t("programs.status.draftUpper")}
                    color={theme.quietText}
                    backgroundColor={theme.chipBackground}
                    style={styles.statusPill}
                  />
                ) : isCompleted ? (
                  <View
                    style={[
                      styles.statusPill,
                      styles.statusPillComplete,
                      { backgroundColor: withAlpha(theme.secondary, 0.95) },
                    ]}
                  >
                    <Checkmark
                      width={11}
                      height={11}
                      color={theme.inkOnSecondary}
                      thickness={3}
                    />
                    <ThemedText
                      style={styles.statusPillLabel}
                      setColor={theme.inkOnSecondary}
                    >
                      {t("programs.status.completeUpper")}
                    </ThemedText>
                  </View>
                ) : (
                  <StatusPill
                    label={t("programs.status.activeUpper")}
                    color={theme.ink}
                    backgroundColor={withAlpha(theme.primary, 0.95)}
                    dotSize={5}
                    style={styles.statusPill}
                  />
                )}

                {primaryWorkoutType ? (
                  <View
                    style={[
                      styles.typePill,
                      {
                        backgroundColor: typePillGlass.background,
                        borderColor: typePillGlass.border,
                      },
                    ]}
                  >
                    {WorkoutIcon ? (
                      <WorkoutIcon
                        width={12}
                        height={12}
                        color={cardIconColor}
                        primaryColor={cardIconColor}
                      />
                    ) : null}
                    <ThemedText
                      style={styles.typePillLabel}
                      setColor={cardIconColor}
                      numberOfLines={1}
                    >
                      {WORKOUT_TYPE_LABEL_KEYS[primaryWorkoutType]
                        ? t(WORKOUT_TYPE_LABEL_KEYS[primaryWorkoutType])
                        : workoutTypeLabel(primaryWorkoutType, t)}
                    </ThemedText>
                  </View>
                ) : null}
              </View>

              <View style={styles.body}>
                <View style={styles.titleGroup}>
                  {dateRange ? (
                    <ThemedText
                      style={styles.dateRange}
                      setColor={theme.quietText}
                      numberOfLines={1}
                    >
                      {dateRange}
                    </ThemedText>
                  ) : null}

                  <ThemedText
                    style={styles.title}
                    setColor={theme.title}
                    numberOfLines={2}
                  >
                    {item.program_name || t("programs.list.untitled")}
                  </ThemedText>
                </View>

                <View style={styles.metaRow}>
                  <ThemedText style={styles.metaText} setColor={theme.text}>
                    <ThemedText
                      style={styles.metaNumber}
                      setColor={theme.title}
                    >
                      {item.mesocycle_count}
                    </ThemedText>{" "}
                    {t("programs.list.blocksUnit", { count: item.mesocycle_count })}
                  </ThemedText>
                  <View
                    style={[
                      styles.metaDot,
                      { backgroundColor: theme.textDisabled },
                    ]}
                  />
                  <ThemedText style={styles.metaText} setColor={theme.text}>
                    <ThemedText
                      style={styles.metaNumber}
                      setColor={theme.title}
                    >
                      {item.week_count}
                    </ThemedText>{" "}
                    {t("programs.list.weeksUnit", { count: item.week_count })}
                  </ThemedText>
                  <View
                    style={[
                      styles.metaDot,
                      { backgroundColor: theme.textDisabled },
                    ]}
                  />
                  <ThemedText style={styles.metaText} setColor={theme.text}>
                    <ThemedText
                      style={styles.metaNumber}
                      setColor={theme.title}
                    >
                      {completedWorkouts}
                    </ThemedText>
                    /{totalWorkouts}{" "}
                    {t("programs.list.workoutsUnit", { count: totalWorkouts })}
                  </ThemedText>
                </View>

                <View style={styles.progressGroup}>
                  <View style={styles.progressHeaderRow}>
                    <ThemedText
                      style={styles.progressLabel}
                      setColor={theme.quietText}
                    >
                      {t("programs.list.progress")}
                    </ThemedText>

                    {isCompleted ? (
                      <View style={styles.progressCompleteRow}>
                        <Checkmark
                          width={11}
                          height={11}
                          color={theme.secondary}
                          thickness={2.6}
                        />
                        <ThemedText
                          style={styles.progressPercent}
                          setColor={theme.secondary}
                        >
                          100%
                        </ThemedText>
                      </View>
                    ) : (
                      <ThemedText
                        style={styles.progressPercent}
                        setColor={primaryTextColor}
                      >
                        {progressPercent}%
                      </ThemedText>
                    )}
                  </View>

                  <ProgressBar
                    progress={progressPercent / 100}
                    height={6}
                    trackColor={theme.cardBorder}
                    fillColor={isCompleted ? theme.secondary : theme.primary}
                  />
                </View>
              </View>
            </TouchableOpacity>

            {isDraft ? (
              <View style={styles.cardFooter}>
                <TouchableOpacity
                  activeOpacity={0.84}
                  accessibilityRole="button"
                  onPress={() => setStartProgramTarget(item)}
                  style={[
                    styles.cardAction,
                    {
                      backgroundColor: theme.cardBackground,
                      borderColor: withAlpha(theme.primary, 0.5),
                    },
                  ]}
                >
                  <ThemedText
                    style={styles.cardActionText}
                    setColor={primaryTextColor}
                  >
                    {t("programs.start.action")}
                  </ThemedText>
                </TouchableOpacity>
              </View>
            ) : isCompleted ? null : (
              <View style={styles.cardFooter}>
                <TouchableOpacity
                  activeOpacity={0.84}
                  accessibilityRole="button"
                  onPress={() => continueTraining(item)}
                  style={[
                    styles.cardAction,
                    {
                      backgroundColor: theme.primary,
                      borderColor: theme.primary,
                    },
                  ]}
                >
                  <ThemedText
                    style={styles.cardActionText}
                    setColor={theme.ink}
                  >
                    {todayWorkoutByProgramId[item.program_id]
                      ? t("programs.list.continueTraining")
                      : t("programs.list.openProgram")}
                  </ThemedText>
                </TouchableOpacity>
              </View>
            )}

            {statusAccent ? (
              <View
                pointerEvents="none"
                style={[styles.statusRail, { backgroundColor: statusAccent }]}
              />
            ) : null}
          </ThemedCard>
        );
      })}

      {programs.length === 0 && !isInitialLoading && !errorMessage && (
        <ThemedCard style={styles.emptyCard}>
          <View style={styles.emptyContent}>
            <ThemedText style={styles.emptyText} setColor={theme.quietText}>
              {t("programs.list.emptyTitle")}
            </ThemedText>

            <ThemedText style={styles.emptySubtext} setColor={theme.title}>
              {t("programs.list.emptyMessage")}
            </ThemedText>

            <ThemedButton
              title={t("programs.list.createFirst")}
              onPress={onCreateProgram}
              fullWidth
            />
          </View>
        </ThemedCard>
      )}

      <StartProgramModal
        visible={Boolean(startProgramTarget)}
        onClose={() => {
          if (!isStartingProgram) {
            setStartProgramTarget(null);
          }
        }}
        onStart={startProgram}
        isStarting={isStartingProgram}
      />

      {programs.length > 0 && !loading && filteredPrograms.length === 0 && (
        <View style={styles.filteredEmpty}>
          <ThemedText
            style={styles.filteredEmptyText}
            setColor={theme.quietText}
          >
            {activeFilterEmptyKey ? t(activeFilterEmptyKey) : null}
          </ThemedText>

          {/* Without this the filter is a dead end: nothing on screen says how
              to get back to the full list. */}
          <TouchableOpacity
            activeOpacity={0.84}
            accessibilityRole="button"
            onPress={() => setStatusFilter("ALL")}
            style={[
              styles.filteredEmptyAction,
              {
                backgroundColor: withAlpha(theme.primary, 0.12),
                borderColor: withAlpha(theme.primary, 0.45),
              },
            ]}
          >
            <ThemedText
              style={styles.filteredEmptyActionText}
              setColor={primaryTextColor}
            >
              {t("programs.list.showAll")}
            </ThemedText>
          </TouchableOpacity>
        </View>
      )}
    </PageScrollView>
  );
};

export default ProgramList;
