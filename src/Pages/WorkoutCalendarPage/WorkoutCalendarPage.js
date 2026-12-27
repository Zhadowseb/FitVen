import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  ScrollView,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import styles from "./WorkoutCalendarPageStyle";
import { programService } from "../../Services";
import { Colors } from "../../Resources/GlobalStyling/colors";
import WorkoutCopyTargetModal from "../../Resources/Components/WorkoutCopyTargetModal";
import ChevronRight from "../../Resources/Icons/UI-icons/ChevronRight";
import Copy from "../../Resources/Icons/UI-icons/Copy";
import Delete from "../../Resources/Icons/UI-icons/Delete";
import PlusCircled from "../../Resources/Icons/UI-icons/PlusCircled";
import { getWorkoutIconConfig, getWorkoutIconShortLabel } from "../../Resources/Icons/WorkoutLabels";
import { useReduceMotion } from "../../Resources/Components/animationHooks";
import CalendarMonthList, {
  useCalendarRowHeights,
} from "./Components/CalendarMonthList/CalendarMonthList";
import CalendarTopBar from "./Components/CalendarTopBar/CalendarTopBar";
import {
  ThemedBottomSheet,
  ThemedStateBlock,
  ThemedText,
  ThemedModal,
  ThemedView,
} from "../../Resources/ThemedComponents";
import { parseCustomDate } from "../../Utils/dateUtils";
import { isWorkoutComingSoon } from "../../Utils/workoutTypeAvailability";
import { requestOpenQuickWorkoutMenu } from "../../Utils/quickWorkoutMenuEvents";
import { STARTED_FROM } from "@utils/startedFrom";
import { workoutDisplayName } from "@utils/workoutTypeLabel";
import {
  WEEKDAY_LABELS,
  buildCalendarLookups,
  formatIsoDate,
  formatLocalDate,
  getWorkoutIconLabel,
  getWorkoutType,
  isProgramDaySick,
  startOfDay,
} from "@utils/calendarDays";
import {
  buildCalendarScroll,
  getDateRowPosition,
  getMonthAtOffset,
  getTodayDirection,
  getWorkoutDayStatus,
} from "@utils/calendarScroll";

// Farther than this from today, "Today" jumps instead of scrolling there.
const MAX_ANIMATED_SCREENS = 4;

// "MON" or the stored "Monday" -> "mon", the key of its translation.
function getWeekdayKey(weekday) {
  const key = String(weekday ?? "").trim().slice(0, 3).toLowerCase();
  return WEEKDAY_LABELS.some((label) => label.toLowerCase() === key) ? key : null;
}

function getWeekdayName(weekday, t) {
  const key = getWeekdayKey(weekday);
  return key ? t(`calendar.weekdays.${key}`) : weekday ?? "";
}

function getProgramDayLocation(programDay, t) {
  const locationParts = [
    programDay?.mesocycle_number
      ? t("calendar.programLocation.block", {
          number: programDay.mesocycle_number,
        })
      : null,
    programDay?.microcycle_number
      ? t("calendar.programLocation.week", {
          number: programDay.microcycle_number,
        })
      : null,
    [
      programDay?.weekday ? getWeekdayName(programDay.weekday, t) : null,
      programDay?.date,
    ]
      .filter(Boolean)
      .join(" "),
  ].filter(Boolean);

  return locationParts.length
    ? locationParts.join(" - ")
    : t("calendar.programLocation.programDay");
}

function getProgramCopyLocation(programDay, t) {
  return t("calendar.programLocation.addTo", {
    location: getProgramDayLocation(programDay, t),
  });
}

const WorkoutCalendarPage = () => {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const listRef = useRef(null);
  const viewportHeightRef = useRef(0);
  const scrollOffsetRef = useRef(0);
  const hasSyncedCalendarRef = useRef(false);
  const calendarMountedRef = useRef(false);
  const calendarLoadRequestRef = useRef(0);
  const loadCalendarWorkoutsRef = useRef(null);
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const reduceMotion = useReduceMotion();
  const [today, setToday] = useState(() => startOfDay(new Date()));
  // The month the list is built around. It stays put when the date turns over
  // while the page is open, so the rows do not move.
  const [anchorDate] = useState(today);
  const todayLabel = useMemo(() => formatLocalDate(today), [today]);
  const todayIsoDate = useMemo(() => formatIsoDate(today), [today]);
  const [workouts, setWorkouts] = useState([]);
  const [programDays, setProgramDays] = useState([]);
  const [sicknessPeriods, setSicknessPeriods] = useState([]);
  const [selectedCalendarDay, setSelectedCalendarDay] = useState(null);
  const [daySheetVisible, setDaySheetVisible] = useState(false);
  const [programTargetModalVisible, setProgramTargetModalVisible] =
    useState(false);
  const [copyDatePickerVisible, setCopyDatePickerVisible] = useState(false);
  const [copySourceWorkout, setCopySourceWorkout] = useState(null);
  const [pendingCopyTarget, setPendingCopyTarget] = useState(null);
  const rowHeights = useCalendarRowHeights();
  const calendarScroll = useMemo(
    () => buildCalendarScroll({ anchorDate, heights: rowHeights }),
    [anchorDate, rowHeights]
  );
  const todayRow = useMemo(
    () => getDateRowPosition(calendarScroll, today),
    [calendarScroll, today]
  );
  const [visibleMonthDate, setVisibleMonthDate] = useState(
    () => new Date(anchorDate.getFullYear(), anchorDate.getMonth(), 1)
  );
  const [todayDirection, setTodayDirection] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isCopyingWorkout, setIsCopyingWorkout] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const titleColor = theme.title ?? theme.text;
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;
  const cardSurface = theme.cardBackground ?? theme.background;
  const cardBorder = theme.cardBorder ?? theme.border ?? theme.iconColor ?? theme.text;
  const primaryColor = theme.primary;
  const primaryTextColor = theme.primaryText ?? theme.primary;
  const secondaryColor = theme.secondary;
  const modalCardSurface = theme.fields ?? theme.cardBackground ?? theme.background;
  const actionTextColor = theme.textInverted ?? theme.cardBackground;
  const dangerColor = theme.danger;
  const recordColor = theme.record ?? secondaryColor;
  const sickColor = theme.planned;
  const calendarLookups = useMemo(
    () =>
      buildCalendarLookups({
        workouts,
        programDays,
        sicknessPeriods,
        startIsoDate: calendarScroll.startIsoDate,
        endIsoDate: calendarScroll.endIsoDate,
      }),
    [
      calendarScroll.endIsoDate,
      calendarScroll.startIsoDate,
      programDays,
      sicknessPeriods,
      workouts,
    ]
  );
  const { workoutsByDate, programsByDate, sickDates } = calendarLookups;

  // Derived, not stored: the sheet keeps showing the truth after a workout is
  // deleted or copied, without having to be reopened.
  const selectedDayWorkouts = selectedCalendarDay
    ? workoutsByDate.get(selectedCalendarDay.dateLabel) ?? []
    : [];
  const selectedDayPrograms = selectedCalendarDay
    ? programsByDate.get(selectedCalendarDay.dateLabel) ?? []
    : [];
  const selectedDayIsSick = Boolean(
    selectedCalendarDay &&
      (sickDates.has(selectedCalendarDay.dateLabel) ||
        selectedDayPrograms.some(isProgramDaySick))
  );
  const selectedDayIsPast = Boolean(
    selectedCalendarDay && selectedCalendarDay.isoDate < todayIsoDate
  );
  const selectedDayIsToday = selectedCalendarDay?.dateLabel === todayLabel;
  const selectedDayWeekday = getWeekdayName(selectedCalendarDay?.label, t);
  const copyDatePickerValue = useMemo(() => {
    const fallbackDate = new Date();

    if (!copySourceWorkout?.date) {
      return fallbackDate;
    }

    const parsedDate = parseCustomDate(copySourceWorkout.date);
    return Number.isNaN(parsedDate.getTime()) ? fallbackDate : parsedDate;
  }, [copySourceWorkout?.date]);

  useEffect(() => {
    calendarMountedRef.current = true;

    return () => {
      calendarMountedRef.current = false;
    };
  }, []);

  // One fetch for everything the list can reach, so scrolling never waits for
  // the database. Rows are indexed by date and looked up per day, so holding
  // the whole history costs nothing to draw.
  const loadCalendarWorkouts = useCallback(async () => {
    const requestId = calendarLoadRequestRef.current + 1;
    calendarLoadRequestRef.current = requestId;
    const isCurrentRequest = () =>
      calendarMountedRef.current && calendarLoadRequestRef.current === requestId;
    const range = {
      startIsoDate: calendarScroll.startIsoDate,
      endIsoDate: calendarScroll.endIsoDate,
    };

    setIsLoading(true);
    setErrorMessage("");

    try {
      const [workoutRows, programDayRows] = await Promise.all([
        programService.getWorkoutCalendarWorkouts(db, range),
        programService.getWorkoutCalendarProgramDays(db, range),
      ]);

      if (!isCurrentRequest()) {
        return;
      }

      setWorkouts(workoutRows);
      setProgramDays(programDayRows);
      setIsLoading(false);
    } catch (error) {
      if (!isCurrentRequest()) {
        return;
      }

      setWorkouts([]);
      setProgramDays([]);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("calendar.couldNotLoadWorkouts")
      );
      setIsLoading(false);
    }
  }, [calendarScroll.endIsoDate, calendarScroll.startIsoDate, db, t]);

  // Sickness periods are read on focus only: the read also tidies them up, so
  // it is not part of the fetch above.
  const loadSicknessPeriods = useCallback(async () => {
    try {
      setSicknessPeriods(await programService.getSicknessPeriods(db));
    } catch (error) {
      console.warn("Could not load sickness periods:", error);
    }
  }, [db]);

  useEffect(() => {
    loadCalendarWorkoutsRef.current = loadCalendarWorkouts;
  }, [loadCalendarWorkouts]);

  useFocusEffect(
    useCallback(() => {
      loadSicknessPeriods();

      // The page may have been left open past midnight.
      setToday((previous) => {
        const now = startOfDay(new Date());
        return now.getTime() === previous.getTime() ? previous : now;
      });

      loadCalendarWorkoutsRef.current?.();
    }, [loadSicknessPeriods])
  );

  useEffect(() => {
    if (hasSyncedCalendarRef.current) {
      return undefined;
    }

    hasSyncedCalendarRef.current = true;

    const syncTimer = setTimeout(() => {
      programService
        .syncWorkoutTypeInstancesWithCloud(db)
        .then(() => {
          if (!calendarMountedRef.current) {
            return;
          }

          loadCalendarWorkoutsRef.current?.();
        })
        .catch((syncError) => {
          console.warn("Could not refresh workouts for calendar:", syncError);
        });
    }, 0);

    return () => clearTimeout(syncTimer);
  }, [db]);

  // Runs on every scroll event; React skips the render while neither the month
  // nor the direction has changed.
  const handleListScroll = useCallback(
    (offset, viewportHeight) => {
      scrollOffsetRef.current = offset;
      viewportHeightRef.current = viewportHeight;
      setVisibleMonthDate(
        // A month takes over the header once its own heading reaches the top.
        getMonthAtOffset(calendarScroll, offset + calendarScroll.heights.gap)
          .monthDate
      );
      setTodayDirection(getTodayDirection(todayRow, offset, viewportHeight));
    },
    [calendarScroll, todayRow]
  );

  const showToday = () => {
    if (!todayRow) {
      return;
    }

    const distance = Math.abs(todayRow.openingOffset - scrollOffsetRef.current);

    listRef.current?.scrollToOffset({
      offset: todayRow.openingOffset,
      animated:
        !reduceMotion &&
        distance <= MAX_ANIMATED_SCREENS * viewportHeightRef.current,
    });
  };

  const openWorkout = (workout) => {
    if (!workout) {
      return;
    }

    closeDaySheet();
    navigation.navigate("WorkoutPage", {
      workout_id: workout.workout_id,
      workout_label: workout.label,
      workout_type: getWorkoutType(workout),
      day: workout.weekday,
      date: workout.date,
      program_id: workout.program_id,
    });
  };

  // A tap and a long press on a day both open this one sheet, and every action
  // for the day lives inside it, so there is a single rule to learn.
  const openDaySheet = useCallback((day) => {
    if (!day?.dateLabel) {
      return;
    }

    setSelectedCalendarDay({
      dateLabel: day.dateLabel,
      isoDate: day.isoDate,
      label: day.label,
    });
    setDaySheetVisible(true);
  }, []);

  const closeDaySheet = () => {
    setDaySheetVisible(false);
  };

  const openProgramOverview = (programDay) => {
    closeDaySheet();
    navigation.navigate("ProgramOverviewPage", {
      program_id: programDay.program_id,
      program_name: programDay.program_name,
      start_date: programDay.start_date,
    });
  };

  const beginAddWorkout = () => {
    const programDayRows = selectedDayPrograms;

    closeDaySheet();

    if (programDayRows.length > 1) {
      setProgramTargetModalVisible(true);
      return;
    }

    openAddWorkoutMenu(programDayRows[0] ?? null);
  };

  const chooseProgramTarget = (programDay) => {
    setProgramTargetModalVisible(false);
    openAddWorkoutMenu(programDay);
  };

  const openAddWorkoutMenu = (programDay = null) => {
    if (!selectedCalendarDay) {
      return;
    }

    requestOpenQuickWorkoutMenu({
      date: selectedCalendarDay.dateLabel,
      day: programDay?.weekday ?? selectedCalendarDay.label,
      dayId: programDay?.day_id ?? null,
      programId: programDay?.program_id ?? null,
      programName: programDay?.program_name ?? null,
      // For whatever the start sheet creates from here.
      startedFrom: STARTED_FROM.CALENDAR,
    });
    setSelectedCalendarDay(null);
  };

  const deleteWorkoutFromCalendar = async (workout) => {
    if (!workout?.workout_id) {
      return;
    }

    // The sheet stays open on purpose: it is derived from the calendar data, so
    // it shows what is left on the day right after the delete.
    try {
      await programService.deleteWorkout(db, workout.workout_id);
      await loadCalendarWorkouts();
    } catch (error) {
      console.error("Failed to delete workout from calendar:", error);
      Alert.alert(
        t("calendar.deleteWorkout.failed"),
        t("calendar.pleaseTryAgain")
      );
    }
  };

  const confirmDeleteWorkoutFromCalendar = (workout) => {
    if (!workout?.workout_id) {
      return;
    }

    Alert.alert(
      t("calendar.deleteWorkout.title"),
      t("calendar.deleteWorkout.message"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: t("calendar.deleteWorkout.confirm"),
          style: "destructive",
          onPress: () => {
            void deleteWorkoutFromCalendar(workout);
          },
        },
      ]
    );
  };

  const completeWorkoutCopy = async () => {
    setPendingCopyTarget(null);
    setCopySourceWorkout(null);
    await loadCalendarWorkouts();
  };

  const copyWorkoutToProgramTarget = async (target) => {
    const workout = pendingCopyTarget?.workout;

    if (!target?.day_id || !workout?.workout_id || isCopyingWorkout) {
      return;
    }

    setIsCopyingWorkout(true);

    try {
      const copiedWorkoutId = await programService.copyWorkoutToProgramDay(db, {
        workoutId: workout.workout_id,
        dayId: target.day_id,
        date: target.date ?? pendingCopyTarget.date,
        startedFrom: STARTED_FROM.CALENDAR,
      });

      if (!copiedWorkoutId) {
        throw new Error("The workout could not be copied.");
      }

      await completeWorkoutCopy();
    } catch (error) {
      console.error("Failed to copy workout to program day:", error);
      Alert.alert(t("calendar.copyFailed"), t("calendar.pleaseTryAgain"));
    } finally {
      setIsCopyingWorkout(false);
    }
  };

  const copyWorkoutToCalendarOnly = async (workout, selectedDate) => {
    if (!workout?.workout_id || isCopyingWorkout) {
      return;
    }

    setIsCopyingWorkout(true);

    try {
      await programService.copyWorkoutToStandaloneDate(db, {
        workoutId: workout.workout_id,
        date: selectedDate,
        startedFrom: STARTED_FROM.CALENDAR,
      });
      await completeWorkoutCopy();
    } catch (error) {
      console.error("Failed to copy workout to calendar:", error);
      Alert.alert(t("calendar.copyFailed"), t("calendar.pleaseTryAgain"));
    } finally {
      setIsCopyingWorkout(false);
    }
  };

  const copyProgramWorkoutToDate = async (workout, selectedDate) => {
    if (!workout?.workout_id || isCopyingWorkout) {
      return;
    }

    setIsCopyingWorkout(true);

    try {
      const copiedWorkoutId = await programService.copyProgramWorkoutToDate(db, {
        workoutId: workout.workout_id,
        programId: workout.program_id,
        date: selectedDate,
        startedFrom: STARTED_FROM.CALENDAR,
      });

      if (!copiedWorkoutId) {
        throw new Error("The workout could not be copied.");
      }

      await completeWorkoutCopy();
    } catch (error) {
      console.error("Failed to copy program workout from calendar:", error);
      Alert.alert(t("calendar.copyFailed"), t("calendar.pleaseTryAgain"));
    } finally {
      setIsCopyingWorkout(false);
    }
  };

  const copyWorkoutToDate = async (workout, selectedDate) => {
    if (!workout?.workout_id || isWorkoutComingSoon(workout)) {
      return;
    }

    if (workout.program_id) {
      await copyProgramWorkoutToDate(workout, selectedDate);
      return;
    }

    try {
      const programTargets = await programService.getWorkoutCopyProgramTargets(db, {
        date: selectedDate,
      });

      if (programTargets.length === 0) {
        await copyWorkoutToCalendarOnly(workout, selectedDate);
        return;
      }

      setPendingCopyTarget({
        workout,
        date: selectedDate,
        dateLabel: formatLocalDate(selectedDate),
        programTargets,
      });
      setCopySourceWorkout(null);
    } catch (error) {
      console.error("Failed to resolve workout copy target:", error);
      Alert.alert(t("calendar.copyFailed"), t("calendar.pleaseTryAgain"));
    }
  };

  const closeCopyTargetModal = () => {
    if (isCopyingWorkout) {
      return;
    }

    setPendingCopyTarget(null);
  };

  const startWorkoutCopy = (workout) => {
    if (!workout?.workout_id) {
      return;
    }

    closeDaySheet();
    setCopySourceWorkout(workout);
    setCopyDatePickerVisible(true);
  };

  return (
    <ThemedView safe={["left", "right"]} style={styles.container}>
      <CalendarTopBar
        monthDate={visibleMonthDate}
        todayDirection={errorMessage ? null : todayDirection}
        onBack={() => navigation.goBack()}
        onPressToday={showToday}
      />

      {errorMessage ? (
        <ThemedStateBlock
          fill
          variant="error"
          title={t("calendar.unavailable")}
          message={errorMessage}
          actionLabel={t("common.retry")}
          actionDisabled={isLoading}
          onAction={() => {
            void loadCalendarWorkouts();
          }}
        />
      ) : (
        <CalendarMonthList
          listRef={listRef}
          scroll={calendarScroll}
          lookups={calendarLookups}
          todayLabel={todayLabel}
          todayIsoDate={todayIsoDate}
          onPressDay={openDaySheet}
          onScrollTo={handleListScroll}
        />
      )}

      <ThemedBottomSheet
        visible={daySheetVisible}
        onClose={closeDaySheet}
        footer={
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.85}
            onPress={beginAddWorkout}
            style={[
              styles.daySheetAddButton,
              { backgroundColor: primaryColor },
            ]}
          >
            <PlusCircled width={20} height={20} color={actionTextColor} />
            <ThemedText
              style={styles.daySheetAddText}
              setColor={actionTextColor}
            >
              {t("calendar.daySheet.addWorkout")}
            </ThemedText>
          </TouchableOpacity>
        }
      >
        <View style={[styles.daySheetHeader, { borderBottomColor: cardBorder }]}>
          <View style={styles.daySheetHeaderText}>
            <ThemedText style={styles.daySheetEyebrow} setColor={primaryTextColor}>
              {selectedDayWeekday}
            </ThemedText>
            <ThemedText style={styles.daySheetTitle} setColor={titleColor}>
              {selectedCalendarDay?.dateLabel ?? ""}
            </ThemedText>
          </View>

          {selectedDayIsSick || selectedDayIsToday ? (
            <View
              style={[
                styles.daySheetBadge,
                { backgroundColor: selectedDayIsSick ? sickColor : primaryColor },
              ]}
            >
              <ThemedText
                style={styles.daySheetBadgeText}
                setColor={actionTextColor}
              >
                {selectedDayIsSick
                  ? t("calendar.daySheet.sickDayBadge")
                  : t("calendar.daySheet.todayBadge")}
              </ThemedText>
            </View>
          ) : null}
        </View>

        {selectedDayWorkouts.length > 0 && (
          <ThemedText style={styles.daySheetSectionLabel} setColor={quietText}>
            {t("common.workouts", { count: selectedDayWorkouts.length })}
          </ThemedText>
        )}

        {selectedDayWorkouts.length === 0 ? (
          <ThemedText style={styles.daySheetEmptyText} setColor={quietText}>
            {t("calendar.daySheet.nothingPlanned")}
          </ThemedText>
        ) : (
          <View style={styles.daySheetList}>
            {selectedDayWorkouts.map((workout) => {
              const iconConfig = getWorkoutIconConfig(getWorkoutType(workout));
              const WorkoutIcon = iconConfig?.Icon;
              const status = getWorkoutDayStatus(workout, {
                isSick: selectedDayIsSick,
                isPast: selectedDayIsPast,
              });
              const statusColor =
                status.tone === "record"
                  ? recordColor
                  : status.tone === "done"
                  ? secondaryColor
                  : status.tone === "sick"
                  ? sickColor
                  : status.tone === "overdue"
                    ? dangerColor
                    : primaryColor;
              const comingSoon = isWorkoutComingSoon(workout);

              return (
                <View
                  key={workout.workout_id}
                  style={[
                    styles.dayWorkoutCard,
                    {
                      backgroundColor: modalCardSurface,
                      borderColor: cardBorder,
                    },
                  ]}
                >
                  <TouchableOpacity
                    accessibilityRole="button"
                    activeOpacity={0.82}
                    onPress={() => openWorkout(workout)}
                    style={styles.dayWorkoutMain}
                  >
                    <View
                      style={[
                        styles.dayWorkoutIcon,
                        { backgroundColor: statusColor },
                      ]}
                    >
                      {WorkoutIcon ? (
                        <WorkoutIcon
                          width={20}
                          height={20}
                          color={cardSurface}
                          fill={cardSurface}
                          primaryColor={cardSurface}
                          backgroundColor="transparent"
                        />
                      ) : (
                        <ThemedText
                          style={styles.dayWorkoutIconLabel}
                          setColor={cardSurface}
                        >
                          {getWorkoutIconShortLabel(iconConfig) ?? getWorkoutIconLabel(workout, t)}
                        </ThemedText>
                      )}
                    </View>

                    <View style={styles.dayWorkoutText}>
                      <ThemedText
                        style={styles.dayWorkoutName}
                        setColor={titleColor}
                        numberOfLines={1}
                      >
                        {workoutDisplayName(workout.label, t, getWorkoutType(workout))}
                      </ThemedText>
                      <ThemedText
                        style={styles.dayWorkoutStatus}
                        setColor={statusColor}
                      >
                        {t(status.labelKey)}
                      </ThemedText>
                      {!!workout.program_name && (
                        <ThemedText
                          style={styles.dayWorkoutMeta}
                          setColor={quietText}
                          numberOfLines={1}
                        >
                          {workout.program_name}
                        </ThemedText>
                      )}
                    </View>

                    <ChevronRight width={18} height={18} color={quietText} />
                  </TouchableOpacity>

                  <View
                    style={[
                      styles.dayWorkoutActions,
                      { borderTopColor: cardBorder },
                    ]}
                  >
                    {!comingSoon && (
                      <TouchableOpacity
                        accessibilityRole="button"
                        activeOpacity={0.78}
                        onPress={() => startWorkoutCopy(workout)}
                        style={styles.dayWorkoutAction}
                      >
                        <Copy width={17} height={17} />
                        <ThemedText
                          style={styles.dayWorkoutActionText}
                          setColor={secondaryColor}
                        >
                          {t("calendar.daySheet.copyToDate")}
                        </ThemedText>
                      </TouchableOpacity>
                    )}

                    <TouchableOpacity
                      accessibilityRole="button"
                      activeOpacity={0.78}
                      onPress={() => confirmDeleteWorkoutFromCalendar(workout)}
                      style={styles.dayWorkoutAction}
                    >
                      <Delete width={17} height={17} color={dangerColor} />
                      <ThemedText
                        style={styles.dayWorkoutActionText}
                        setColor={dangerColor}
                      >
                        {t("common.delete")}
                      </ThemedText>
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })}
          </View>
        )}

        {selectedDayPrograms.length > 0 && (
          <View>
            <ThemedText
              style={styles.daySheetSectionLabel}
              setColor={quietText}
            >
              {selectedDayPrograms.length === 1
                ? t("calendar.daySheet.program")
                : t("calendar.daySheet.programs")}
            </ThemedText>

            <View style={styles.daySheetList}>
              {selectedDayPrograms.map((programDay) => (
                <TouchableOpacity
                  key={`${programDay.program_id}-${programDay.day_id}`}
                  accessibilityRole="button"
                  activeOpacity={0.82}
                  onPress={() => openProgramOverview(programDay)}
                  style={[
                    styles.dayProgramRow,
                    {
                      backgroundColor: modalCardSurface,
                      borderColor: cardBorder,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.programDayDot,
                      { backgroundColor: primaryColor },
                    ]}
                  />
                  <View style={styles.programDayText}>
                    <ThemedText
                      style={styles.programDayName}
                      setColor={titleColor}
                      numberOfLines={1}
                    >
                      {programDay.program_name}
                    </ThemedText>
                    <ThemedText
                      style={styles.programDayMeta}
                      setColor={quietText}
                    >
                      {getProgramDayLocation(programDay, t)}
                    </ThemedText>
                  </View>
                  <ChevronRight width={18} height={18} color={quietText} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        )}
      </ThemedBottomSheet>

      {copyDatePickerVisible && (
        <DateTimePicker
          value={copyDatePickerValue}
          mode="date"
          display="default"
          onChange={async (event, selectedDate) => {
            const sourceWorkout = copySourceWorkout;
            setCopyDatePickerVisible(false);

            if (event.type !== "set" || !selectedDate || !sourceWorkout) {
              setCopySourceWorkout(null);
              return;
            }

            await copyWorkoutToDate(sourceWorkout, selectedDate);
          }}
        />
      )}

      <ThemedModal
        visible={programTargetModalVisible}
        onClose={() => setProgramTargetModalVisible(false)}
        title={t("calendar.chooseProgram")}
        style={styles.programTargetModal}
        contentStyle={styles.programTargetModalBody}
      >
        <ThemedText style={styles.programTargetDate} setColor={quietText}>
          {t("calendar.addWorkoutOn", {
            date: selectedCalendarDay?.dateLabel ?? "",
          })}
        </ThemedText>
        <ScrollView
          style={styles.programTargetList}
          contentContainerStyle={styles.programTargetListContent}
          showsVerticalScrollIndicator={false}
        >
          {selectedDayPrograms.map((programDay) => (
            <TouchableOpacity
              key={`${programDay.program_id}-${programDay.day_id}`}
              activeOpacity={0.82}
              onPress={() => chooseProgramTarget(programDay)}
              style={[
                styles.programTargetOption,
                {
                  backgroundColor: modalCardSurface,
                  borderColor: cardBorder,
                },
              ]}
            >
              <ThemedText
                style={styles.programTargetName}
                setColor={titleColor}
              >
                {getProgramCopyLocation(programDay, t)}
              </ThemedText>
              <ThemedText style={styles.programTargetMeta} setColor={quietText}>
                {programDay.program_name ?? t("calendar.daySheet.program")}
              </ThemedText>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </ThemedModal>

      <WorkoutCopyTargetModal
        visible={Boolean(pendingCopyTarget)}
        onClose={closeCopyTargetModal}
        dateLabel={pendingCopyTarget?.dateLabel}
        programTargets={pendingCopyTarget?.programTargets ?? []}
        isSubmitting={isCopyingWorkout}
        onConfirmProgramTarget={copyWorkoutToProgramTarget}
        onConfirmSingleWorkout={() =>
          copyWorkoutToCalendarOnly(
            pendingCopyTarget?.workout,
            pendingCopyTarget?.date
          )
        }
      />

    </ThemedView>
  );
};

export default WorkoutCalendarPage;
