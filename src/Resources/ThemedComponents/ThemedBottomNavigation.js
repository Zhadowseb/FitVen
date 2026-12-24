import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  AppState,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "@localization";

import { Colors } from "../GlobalStyling/colors";
import StartWorkoutSheet from "../Components/StartWorkoutSheet";
import WorkoutPlayerBar, { positionText } from "../Components/WorkoutPlayerBar/WorkoutPlayerBar";
import useWorkoutPosition from "../Components/WorkoutPlayerBar/useWorkoutPosition";
import {
  isWorkoutComingSoon,
  isWorkoutTypeComingSoon,
} from "../../Utils/workoutTypeAvailability";
import Home from "../Icons/UI-icons/Home";
import Note from "../Icons/UI-icons/Note";
import Search from "../Icons/UI-icons/Search";
import UpwardGraf from "../Icons/UI-icons/UpwardGraf";
import {
  notificationService,
  programService,
  workoutPlayerService,
  workoutService,
} from "../../Services";
import { useAuth } from "../../Contexts/AuthContext";
import {
  getTodaysDate,
  normalizeLocalDateString,
  parseCustomDate,
} from "../../Utils/dateUtils";
import {
  formatCountdownTime,
  formatElapsedTime,
  getCurrentStoredTimestampSeconds,
  normalizeElapsedDurationSeconds,
} from "../../Utils/timeUtils";
import {
  getWorkoutClockSeconds,
  isWorkoutClockRunning,
} from "@utils/workoutClock";
import { subscribeWorkoutDataChanges } from "@utils/workoutDataEvents";
import { subscribeQuickWorkoutMenu } from "../../Utils/quickWorkoutMenuEvents";
import { STARTED_FROM } from "../../Utils/startedFrom";
import {
  clearActiveRestTimer,
  getActiveRestTimer,
  subscribeRestTimer,
} from "../../Utils/restTimerEvents";
import { workoutDisplayName } from "@utils/workoutTypeLabel";

const RECENT_WORKOUT_PREVIEW_LIMIT = 2;
const RECENT_WORKOUT_PAGE_SIZE = 10;

// No labels under the tabs (the design leaves them out), so the icons carry
// the row on their own and are drawn a little larger than before.
const TAB_ICON_SIZE = 26;
// The tabs without the phone's own bottom inset, until they are laid out: the
// border, the row's padding and a tab's height, from the styles below.
const TABS_HEIGHT = 63;

function getWorkoutType(workout) {
  return workout?.workout_type ?? workout?.label ?? null;
}

function getPlannedShortcut(snapshots, date) {
  const workouts = snapshots.flatMap((snapshot) =>
    snapshot.workouts
      .filter((workout) => Number(workout.done) !== 1)
      .map((workout) => ({
        date,
        day: snapshot.day,
        programId: snapshot.program?.program_id ?? null,
        // No program: the sheet shows its translated "Workout calendar".
        programName: snapshot.program?.program_name ?? null,
        workout,
      }))
  );

  return workouts.length > 0 ? { date, workouts } : null;
}

const PROFILE_ROUTES = new Set([
  "ProfilePage",
  "EditProfilePage",
  "SocialPostSettingsPage",
  "ExerciseSocialPostSettingsPage",
  "WorkoutTypesSettingsPage",
  "MusicSettingsPage",
]);
// Explore is where things are found, and everything found from it stays under
// it however deep you go: the search, centres - the list, one centre, one
// exercise there - and the whole country.
const EXPLORE_ROUTES = new Set([
  "ExplorePage",
  "ExploreSearchPage",
  "ProgramsBrowsePage",
  "CustomExercisesPage",
  // Knowledge is a way in from Explore.
  "KnowledgePage",
  "CenterPostsPage",
  "GymsPage",
  "GymLeaderboardPage",
  "GymExerciseLeaderboardPage",
  "NationalExerciseLeaderboardPage",
  // One category - Consistency, Powerlifting, Progress, Calisthenics - at the
  // level it was opened from.
  "CategoryLeaderboardPage",
]);
const FEED_ROUTES = new Set([
  "FeedPage",
  "WorkoutPostsPage",
]);
const LIBRARY_ROUTES = new Set([
  "ExerciseLibraryPage",
  "ExerciseCatalogPage",
  "PersonalRecordsPage",
  "RecordsExercisePage",
  "StatisticsPage",
  "StatisticsDetailPage",
  "ProgramPage",
  "ProgramOverviewPage",
  "MicrocyclePage",
  "WeekPage",
  "WorkoutCalendarPage",
  "SicknessPage",
  "OneRepMaxCalculatorPage",
  // Your own exercise - what it is, and whether others can find it - is
  // opened from your exercise library.
  "MyExercisePage",
  // "New workout" on the Train page: the workout types, and the treadmill's
  // own choices under it.
  "NewWorkoutPage",
  "TreadmillPage",
  "TreadmillIntervalsPage",
]);
// Somebody's profile and their posts are opened from a name anywhere - the
// feed, a leaderboard, Explore - and stay under the tab they were opened from.
const INHERIT_TAB_ROUTES = new Set([
  "NotificationHistoryPage",
  "NotificationSettingsPage",
  "PublicProfilePage",
  "UserPostsPage",
  // Your followers and the people search: from Explore's Social button, from
  // the counts on your profile, from Home's friends strip.
  "SocialPage",
  "SocialUserListPage",
  // One shared exercise: from Explore's library, and from your own exercise
  // as "see it as others do".
  "CustomExerciseDetailPage",
  // The steps: from Home's card and from Statistics.
  "StepsPage",
  // An article is opened from Knowledge, from the Steps page and from Statistics.
  "KnowledgeArticlePage",
]);

function ThemedBottomNavigation({
  currentRouteName,
  navigationRef,
  onWorkoutBarInsetChange,
}) {
  const db = useSQLiteContext();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const insets = useSafeAreaInsets();
  const { t, language } = useTranslation();
  const [quickWorkoutModalVisible, setQuickWorkoutModalVisible] =
    useState(false);
  const [isCreatingQuickWorkout, setIsCreatingQuickWorkout] = useState(false);
  const [plannedTodayShortcut, setPlannedTodayShortcut] = useState(null);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const { user } = useAuth();
  const [usualWorkouts, setUsualWorkouts] = useState([]);
  const [isLoadingUsualWorkouts, setIsLoadingUsualWorkouts] = useState(false);
  const [recentWorkouts, setRecentWorkouts] = useState([]);
  const [isLoadingRecentWorkouts, setIsLoadingRecentWorkouts] = useState(false);
  const [hasMoreRecentWorkouts, setHasMoreRecentWorkouts] = useState(false);
  const [isLoadingMoreRecentWorkouts, setIsLoadingMoreRecentWorkouts] =
    useState(false);
  const [activeWorkoutTimer, setActiveWorkoutTimer] = useState(null);
  const [startableWorkout, setStartableWorkout] = useState(null);
  const [isStartingWorkoutTimer, setIsStartingWorkoutTimer] = useState(false);
  const [activeRestTimer, setActiveRestTimer] = useState(() =>
    getActiveRestTimer()
  );
  const [timerTick, setTimerTick] = useState(getCurrentStoredTimestampSeconds());
  const quickWorkoutDateRef = useRef(getTodaysDate());
  const quickWorkoutTargetRef = useRef(null);
  const activeWorkoutLoadRef = useRef(false);
  const activeWorkoutReloadRef = useRef(false);
  const recentWorkoutLoadRequestRef = useRef(0);
  const recentWorkoutAppendLoadRef = useRef(false);
  const lastResolvedTabRef = useRef("home");

  // Notification settings is reached from the Home bell and from Profile, so
  // no fixed table can be right for both: listing it under Profile meant the
  // tab changed under a user halfway through a flow they started on Home.
  // These routes keep whichever tab the user was already on.
  const inheritedTab = INHERIT_TAB_ROUTES.has(currentRouteName)
    ? lastResolvedTabRef.current
    : null;
  const isProfileActive =
    inheritedTab === "profile" ||
    (!inheritedTab && PROFILE_ROUTES.has(currentRouteName));
  const isExploreActive =
    inheritedTab === "explore" ||
    (!inheritedTab && EXPLORE_ROUTES.has(currentRouteName));
  const isLibraryActive =
    inheritedTab === "library" ||
    (!inheritedTab && LIBRARY_ROUTES.has(currentRouteName));
  const isFeedActive =
    inheritedTab === "feed" ||
    (!inheritedTab && FEED_ROUTES.has(currentRouteName));
  const isHomeActive =
    !isProfileActive && !isExploreActive && !isLibraryActive && !isFeedActive;
  const resolvedTab = isProfileActive
    ? "profile"
    : isFeedActive
      ? "feed"
      : isExploreActive
        ? "explore"
        : isLibraryActive
          ? "library"
          : "home";

  useEffect(() => {
    if (!INHERIT_TAB_ROUTES.has(currentRouteName)) {
      lastResolvedTabRef.current = resolvedTab;
    }
  }, [currentRouteName, resolvedTab]);
  // The active tab is the theme's title colour, not the accent: the accent is
  // now only the rule above it. Contrast comes for free, which
  // the accent never had on the light bar - #F7742E is 2.8:1 there, worse than
  // the inactive grey it is meant to stand out from.
  const activeColor = theme.title ?? theme.text;
  const indicatorColor =
    colorScheme === "light" ? theme.primaryDark ?? theme.primary : theme.primary;
  const inactiveColor = theme.iconColor ?? theme.quietText ?? theme.text;
  const barBackground =
    theme.navBackground ?? theme.cardBackground ?? theme.background;
  const barBorder = theme.hairline ?? theme.cardBorder ?? theme.iconColor;
  // The workout in progress is running or paused. Paused, its clock stands
  // still at what it had banked, in the bar above the tabs, and counts on
  // from there once it is resumed.
  const isActiveWorkoutRunning = isWorkoutClockRunning(activeWorkoutTimer);
  const activeWorkoutElapsed = getWorkoutClockSeconds(
    activeWorkoutTimer,
    timerTick
  );
  const restTimerRemaining = activeRestTimer
    ? Math.max(0, activeRestTimer.endsAt - timerTick)
    : 0;
  const isRestTimerActive = restTimerRemaining > 0;

  // The tabs keep the stack at [Home] or [Home, that tab], and Home is never
  // rebuilt to get there.
  //
  // Both halves were costing seconds. Home used to call resetRoot, which threw
  // the stack away and mounted a brand new Home: skeleton, every query from
  // cold, the friends strip and the avatar fetched again - measured on a
  // phone with three months of history at 2.3 s before anything showed and
  // 4.1 s before it was all there, on every tap. And the other three used
  // navigate(), which in React Navigation 7 pushes a fresh copy of a screen
  // that is not on top rather than going back to it, so Train -> Feed ->
  // Train was two Trains, each mounted from nothing, and the stack grew with
  // every press.
  //
  // `reset` keeps a route that is handed back with its key - the component
  // instance survives - so passing the existing Home route through keeps it
  // mounted with what it last drew, and its focus effect refreshes it in the
  // background. A tab already on the stack is reused the same way.
  const goToTab = (routeName) => {
    if (!navigationRef?.isReady?.()) {
      return;
    }

    const state = navigationRef.getRootState?.();
    const routes = state?.routes ?? [];
    const home = routes.find((route) => route.name === "HomePage");

    // Signed out, or a state this does not recognise: fall back to the one
    // thing that always works.
    if (!home) {
      navigationRef.resetRoot({ index: 0, routes: [{ name: routeName }] });
      return;
    }

    if (routeName === "HomePage") {
      if (routes.length > 1) {
        navigationRef.reset({ index: 0, routes: [home] });
      }
      return;
    }

    const existing = routes.find((route) => route.name === routeName);

    navigationRef.reset({
      index: 1,
      routes: [home, existing ?? { name: routeName }],
    });
  };

  const handleHomePress = () => {
    goToTab("HomePage");
  };

  const handleProfilePress = () => {
    if (!navigationRef?.isReady?.() || currentRouteName === "ProfilePage") {
      return;
    }

    navigationRef.navigate("ProfilePage");
  };

  const refreshUnreadNotificationCount = useCallback(async () => {
    if (!user?.id) {
      setUnreadNotificationCount(0);
      return;
    }

    try {
      setUnreadNotificationCount(
        await notificationService.getUnreadNotificationCount({ user })
      );
    } catch {
      // No dot is the honest version of not knowing.
    }
  }, [user]);

  useEffect(() => {
    refreshUnreadNotificationCount();

    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "active") {
        refreshUnreadNotificationCount();
      }
    });

    return () => subscription.remove();
  }, [refreshUnreadNotificationCount, currentRouteName]);

  const handleFeedPress = () => {
    if (!navigationRef?.isReady?.() || currentRouteName === "FeedPage") {
      return;
    }

    goToTab("FeedPage");
  };

  const handleExplorePress = () => {
    if (!navigationRef?.isReady?.() || currentRouteName === "ExplorePage") {
      return;
    }

    goToTab("ExplorePage");
  };

  const handleLibraryPress = () => {
    if (!navigationRef?.isReady?.() || currentRouteName === "ExerciseLibraryPage") {
      return;
    }

    goToTab("ExerciseLibraryPage");
  };

  // The bar above the tabs, pressed anywhere but its square: the workout in
  // progress, or the one a rest counts down for.
  const handleOpenWorkoutInProgress = () => {
    if (activeWorkoutTimer && navigationRef?.isReady?.()) {
      navigationRef.navigate("WorkoutPage", {
        workout_id: activeWorkoutTimer.workout_id,
        workout_label:
          activeWorkoutTimer.label ?? activeWorkoutTimer.workout_type,
        workout_type:
          activeWorkoutTimer.workout_type ?? activeWorkoutTimer.label,
        day: activeWorkoutTimer.day,
        date: activeWorkoutTimer.date,
        program_id: activeWorkoutTimer.program_id,
      });
      return;
    }

    if (
      isRestTimerActive &&
      activeRestTimer?.navigationTarget &&
      navigationRef?.isReady?.()
    ) {
      navigationRef.navigate("WorkoutPage", activeRestTimer.navigationTarget);
    }
  };

  // Its square: pause or resume, through whoever keeps that workout's clock
  // (workoutPlayerService). A kind only its own screen can pause - the run -
  // is opened instead.
  const [isTogglingWorkoutClock, setIsTogglingWorkoutClock] = useState(false);
  const handleToggleWorkoutInProgress = async () => {
    if (!activeWorkoutTimer || isTogglingWorkoutClock) {
      handleOpenWorkoutInProgress();
      return;
    }

    setIsTogglingWorkoutClock(true);

    try {
      const toggled = await workoutPlayerService.toggleWorkoutClock(
        db,
        activeWorkoutTimer
      );

      if (!toggled) {
        handleOpenWorkoutInProgress();
        return;
      }

      await loadActiveWorkoutTimer();
    } catch (error) {
      console.error("Failed to pause or resume the workout from the bar:", error);
    } finally {
      setIsTogglingWorkoutClock(false);
    }
  };

  // A workout planned for today and not started: the bar opens it as it is,
  // and its square starts it (handleStartWorkoutTimer).
  const handleOpenStartableWorkout = () => {
    if (!startableWorkout || !navigationRef?.isReady?.()) {
      return;
    }

    navigationRef.navigate("WorkoutPage", {
      workout_id: startableWorkout.workout_id,
      workout_label: startableWorkout.label ?? startableWorkout.workout_type,
      workout_type: startableWorkout.workout_type ?? startableWorkout.label,
      day: startableWorkout.day,
      date: startableWorkout.date,
      program_id: startableWorkout.program_id,
    });
  };

  const loadPlannedShortcut = useCallback(async (workoutDate) => {
    try {
      const snapshots = await programService.getTodayWorkoutSnapshots(
        db,
        { date: workoutDate }
      );

      setPlannedTodayShortcut(
        getPlannedShortcut(snapshots, workoutDate)
      );
    } catch (error) {
      console.error("Failed to load the planned workout:", error);
      setPlannedTodayShortcut(null);
    }
  }, [db]);

  const loadRecentWorkouts = useCallback(
    async (
      todayDate,
      {
        append = false,
        limit = RECENT_WORKOUT_PREVIEW_LIMIT,
        offset = 0,
      } = {}
    ) => {
      if (append && recentWorkoutAppendLoadRef.current) {
        return;
      }

      const requestId = recentWorkoutLoadRequestRef.current + 1;
      recentWorkoutLoadRequestRef.current = requestId;

      try {
        if (append) {
          recentWorkoutAppendLoadRef.current = true;
          setIsLoadingMoreRecentWorkouts(true);
        } else {
          recentWorkoutAppendLoadRef.current = false;
          setIsLoadingMoreRecentWorkouts(false);
          setIsLoadingRecentWorkouts(true);
        }

        const workouts = await programService.getRecentWorkouts(db, {
          date: todayDate,
          limit: limit + 1,
          offset,
        });
        const visibleWorkouts = workouts.slice(0, limit);

        if (recentWorkoutLoadRequestRef.current !== requestId) {
          return;
        }

        setHasMoreRecentWorkouts(workouts.length > limit);
        setRecentWorkouts((currentWorkouts) =>
          append ? [...currentWorkouts, ...visibleWorkouts] : visibleWorkouts
        );
      } catch (error) {
        if (recentWorkoutLoadRequestRef.current !== requestId) {
          return;
        }

        console.error("Failed to load recent workouts:", error);
        setHasMoreRecentWorkouts(false);

        if (!append) {
          setRecentWorkouts([]);
        }
      } finally {
        if (recentWorkoutLoadRequestRef.current !== requestId) {
          return;
        }

        if (append) {
          recentWorkoutAppendLoadRef.current = false;
          setIsLoadingMoreRecentWorkouts(false);
        } else {
          setIsLoadingRecentWorkouts(false);
        }
      }
    },
    [db]
  );

  const loadUsualWorkouts = useCallback(async (todayDate) => {
    try {
      setIsLoadingUsualWorkouts(true);
      const workouts = await programService.getUsualWorkouts(db, {
        date: todayDate,
        limit: 2,
        minOccurrences: 2,
      });

      setUsualWorkouts(workouts);
    } catch (error) {
      console.error("Failed to load usual workouts:", error);
      setUsualWorkouts([]);
    } finally {
      setIsLoadingUsualWorkouts(false);
    }
  }, [db]);

  const handleQuickWorkoutPress = useCallback((target = null) => {
    if (isCreatingQuickWorkout) {
      return;
    }

    const quickWorkoutDate =
      normalizeLocalDateString(target?.date) ?? getTodaysDate();
    quickWorkoutDateRef.current = quickWorkoutDate;
    quickWorkoutTargetRef.current = target
      ? {
          date: quickWorkoutDate,
          day: target.day ?? null,
          dayId: target.dayId ?? null,
          programId: target.programId ?? null,
          programName: target.programName ?? null,
          // Set by the screen that opened the sheet: the calendar, or a
          // program's week. From the centre button there is none.
          startedFrom: target.startedFrom ?? null,
        }
      : null;
    setPlannedTodayShortcut(null);
    setUsualWorkouts([]);
    setRecentWorkouts([]);
    setHasMoreRecentWorkouts(false);
    setIsLoadingMoreRecentWorkouts(false);
    setQuickWorkoutModalVisible(true);
    loadPlannedShortcut(quickWorkoutDate);
    loadUsualWorkouts(quickWorkoutDate);
    loadRecentWorkouts(quickWorkoutDate, {
      limit: RECENT_WORKOUT_PAGE_SIZE,
    });
  }, [
    isCreatingQuickWorkout,
    loadPlannedShortcut,
    loadRecentWorkouts,
    loadUsualWorkouts,
  ]);

  const handleLoadMoreRecentWorkouts = useCallback(() => {
    if (
      isLoadingRecentWorkouts ||
      isLoadingMoreRecentWorkouts ||
      !hasMoreRecentWorkouts
    ) {
      return;
    }

    loadRecentWorkouts(quickWorkoutDateRef.current, {
      append: true,
      limit: RECENT_WORKOUT_PAGE_SIZE,
      offset: recentWorkouts.length,
    });
  }, [
    hasMoreRecentWorkouts,
    isLoadingMoreRecentWorkouts,
    isLoadingRecentWorkouts,
    loadRecentWorkouts,
    recentWorkouts.length,
  ]);

  useEffect(() => {
    return subscribeQuickWorkoutMenu(handleQuickWorkoutPress);
  }, [handleQuickWorkoutPress]);

  useEffect(() => {
    return subscribeRestTimer(setActiveRestTimer);
  }, []);

  // Starts the day's existing workout straight from the nav button and drops
  // the user into it, so they skip the create-workout sheet.
  const handleStartWorkoutTimer = useCallback(async () => {
    if (!startableWorkout || isStartingWorkoutTimer) {
      return;
    }

    setIsStartingWorkoutTimer(true);

    try {
      const startTime = getCurrentStoredTimestampSeconds();

      if (startableWorkout.original_start_time === null) {
        await workoutService.setWorkoutOriginalStartTime(db, {
          workoutId: startableWorkout.workout_id,
          startTime,
        });
        workoutService.notifyWorkoutStartedInBackground(db, {
          workoutId: startableWorkout.workout_id,
          startedAt: startTime,
        });
      }

      await workoutService.persistWorkoutTimerState(db, {
        workoutId: startableWorkout.workout_id,
        timerStart: startTime,
        elapsedTime: normalizeElapsedDurationSeconds(
          startableWorkout.elapsed_time,
          0
        ),
      });

      if (navigationRef?.isReady?.()) {
        navigationRef.navigate("WorkoutPage", {
          workout_id: startableWorkout.workout_id,
          workout_label: startableWorkout.label ?? startableWorkout.workout_type,
          workout_type: startableWorkout.workout_type ?? startableWorkout.label,
          day: startableWorkout.day,
          date: startableWorkout.date,
          program_id: startableWorkout.program_id,
        });
      }
    } catch (error) {
      console.error("Failed to start workout from the nav button:", error);
    } finally {
      setIsStartingWorkoutTimer(false);
    }
  }, [db, isStartingWorkoutTimer, startableWorkout]);

  const loadActiveWorkoutTimer = useCallback(async () => {
    if (activeWorkoutLoadRef.current) {
      // A change heard while a read is out is read again after it: a start
      // is two writes in a row, and the second one must not be dropped.
      activeWorkoutReloadRef.current = true;
      return;
    }

    activeWorkoutLoadRef.current = true;

    try {
      do {
        activeWorkoutReloadRef.current = false;

        const workout = await workoutService.getWorkoutInProgress(db);
        setActiveWorkoutTimer(workout ?? null);
        setStartableWorkout(
          workout
            ? null
            : await workoutService.getStartableWorkout(db, {
                date: getTodaysDate(),
              })
        );
        setTimerTick(getCurrentStoredTimestampSeconds());
      } while (activeWorkoutReloadRef.current);
    } catch (error) {
      console.error("Failed to load active workout timer:", error);
      setActiveWorkoutTimer(null);
      setStartableWorkout(null);
    } finally {
      activeWorkoutLoadRef.current = false;
    }
  }, [db]);

  // This bar is mounted for the whole signed-in session, and its interval used
  // to run at 1 Hz regardless: a SQLite query and a state update - which
  // re-renders this component and everything under it - sixty times a minute
  // with no workout anywhere in sight. The app never went idle.
  //
  // A second is what a running clock needs. Nothing else here does - a paused
  // workout's clock stands still, and its resume is heard, below.
  const hasRunningTimer = isActiveWorkoutRunning || Boolean(activeRestTimer);
  const pollIntervalMs = hasRunningTimer ? 1000 : 10000;

  useEffect(() => {
    loadActiveWorkoutTimer();

    const interval = setInterval(() => {
      // The tick exists to advance a displayed clock. Without one, setting it
      // only forces a re-render of a screen that has not changed.
      if (hasRunningTimer) {
        setTimerTick(getCurrentStoredTimestampSeconds());
      }

      loadActiveWorkoutTimer();
    }, pollIntervalMs);
    const appStateSubscription = AppState.addEventListener(
      "change",
      (nextAppState) => {
        if (nextAppState === "active") {
          loadActiveWorkoutTimer();
        }
      }
    );

    return () => {
      clearInterval(interval);
      appStateSubscription.remove();
    };
  }, [loadActiveWorkoutTimer, hasRunningTimer, pollIntervalMs]);

  // Moving between screens is how a workout usually starts or ends, so the
  // slower idle poll almost never decides anything on its own.
  useEffect(() => {
    loadActiveWorkoutTimer();
  }, [currentRouteName, loadActiveWorkoutTimer]);

  // Nor does the poll hear a workout started, paused, resumed, finished or
  // restarted on the workout screen, which stays on one route. Every such
  // write says so here, so the square follows it at once - with the 10 s
  // poll a paused one gets, a resume would otherwise stand still that long.
  useEffect(
    () =>
      subscribeWorkoutDataChanges((scope) => {
        if (scope === "workouts") {
          loadActiveWorkoutTimer();
        }
      }),
    [loadActiveWorkoutTimer]
  );

  useEffect(() => {
    if (activeRestTimer && activeRestTimer.endsAt <= timerTick) {
      clearActiveRestTimer(activeRestTimer.id);
    }
  }, [activeRestTimer, timerTick]);

  const resolveQuickWorkoutTarget = async () => {
    const target = quickWorkoutTargetRef.current;

    if (!target?.programId || target.dayId) {
      return target;
    }

    const day = await programService.getDayByDate(db, {
      programId: target.programId,
      date: target.date,
    });

    if (!day?.day_id) {
      throw new Error(t("nav.quickWorkout.programDayNotFound"));
    }

    const resolvedTarget = {
      ...target,
      dayId: day.day_id,
    };
    quickWorkoutTargetRef.current = resolvedTarget;

    return resolvedTarget;
  };

  const handleCreateQuickWorkout = async (workoutType) => {
    if (!navigationRef?.isReady?.() || isCreatingQuickWorkout) {
      return;
    }

    // Backstop for the disabled types - the sheet already blocks the tap.
    if (isWorkoutTypeComingSoon(workoutType?.id)) {
      return;
    }

    setIsCreatingQuickWorkout(true);
    setQuickWorkoutModalVisible(false);

    try {
      const workoutLabel = workoutType.displayName ?? workoutType.id;
      const target = await resolveQuickWorkoutTarget();
      // A new, empty workout - unless the calendar or a program opened the sheet.
      const startedFrom = target?.startedFrom ?? STARTED_FROM.EMPTY;
      let workout;

      if (target?.dayId) {
        const workoutResult = await programService.createWorkoutForDay(db, {
          date: target.date,
          dayId: target.dayId,
          workoutType: workoutType.id,
          label: null,
          startedFrom,
        });

        workout = {
          workout_id: workoutResult.lastInsertRowId,
          workout_type: workoutType.id,
          workout_label: workoutLabel,
          date: target.date,
          day: target.day,
          program_id: target.programId,
          program_name: target.programName,
        };
      } else {
        workout = await programService.createQuickWorkout(db, {
          date: quickWorkoutDateRef.current,
          workoutType: workoutType.id,
          label: null,
          startedFrom,
        });
      }

      navigationRef.navigate("WorkoutPage", {
        program_id: workout.program_id,
        day: workout.day,
        date: workout.date,
        workout_id: workout.workout_id,
        workout_label: workoutLabel,
        workout_type: workoutType.id,
      });
    } catch (error) {
      console.error("Failed to create quick workout:", error);
      Alert.alert(
        t("nav.quickWorkout.createFailedTitle"),
        t("nav.quickWorkout.pleaseTryAgain")
      );
    } finally {
      setIsCreatingQuickWorkout(false);
    }
  };

  const handleOpenPlannedWorkout = (plannedSelection) => {
    const selectedWorkout =
      plannedSelection ?? plannedTodayShortcut?.workouts?.[0] ?? null;
    const plannedWorkout = selectedWorkout?.workout;

    if (!navigationRef?.isReady?.() || !plannedWorkout) {
      return;
    }

    setQuickWorkoutModalVisible(false);

    navigationRef.navigate("WorkoutPage", {
      workout_id: plannedWorkout.workout_id,
      workout_label: plannedWorkout.label,
      workout_type: getWorkoutType(plannedWorkout),
      day: selectedWorkout.day?.Weekday,
      date: selectedWorkout.date,
      program_id: selectedWorkout.programId,
    });
  };

  const handleCopyRecentWorkout = async (workout) => {
    if (!navigationRef?.isReady?.() || !workout || isCreatingQuickWorkout) {
      return;
    }

    if (isWorkoutComingSoon(workout)) {
      return;
    }

    setIsCreatingQuickWorkout(true);
    setQuickWorkoutModalVisible(false);

    try {
      const target = await resolveQuickWorkoutTarget();
      // Repeated from the sheet's list - unless the calendar or a program opened it.
      const startedFrom = target?.startedFrom ?? STARTED_FROM.RECENT;
      let copiedWorkout;

      if (target?.dayId && target?.programId) {
        const copiedWorkoutId = await programService.copyWorkoutToDate(db, {
          workoutId: workout.workout_id,
          programId: target.programId,
          date: parseCustomDate(target.date),
          startedFrom,
        });

        copiedWorkout = copiedWorkoutId
          ? {
              workout_id: copiedWorkoutId,
              workout_label: workout.label ?? workout.workout_type,
              workout_type: workout.workout_type ?? workout.label,
              day: target.day,
              date: target.date,
              program_id: target.programId,
            }
          : null;
      } else {
        copiedWorkout = await programService.copyWorkoutToStandaloneDate(db, {
          workoutId: workout.workout_id,
          date: quickWorkoutDateRef.current,
          startedFrom,
        });
      }

      if (!copiedWorkout) {
        throw new Error(t("nav.quickWorkout.recentCopyFailed"));
      }

      navigationRef.navigate("WorkoutPage", {
        workout_id: copiedWorkout.workout_id,
        workout_label: copiedWorkout.workout_label,
        workout_type: copiedWorkout.workout_type,
        day: copiedWorkout.day,
        date: copiedWorkout.date,
        program_id: copiedWorkout.program_id,
      });
    } catch (error) {
      console.error("Failed to copy recent workout:", error);
      Alert.alert(
        t("nav.quickWorkout.copyFailedTitle"),
        error instanceof Error
          ? error.message
          : t("nav.quickWorkout.pleaseTryAgain")
      );
    } finally {
      setIsCreatingQuickWorkout(false);
    }
  };

  // The bar above the tabs (Components/WorkoutPlayerBar): the workout in
  // progress, running or paused; or, with none, a rest still counting down;
  // or, with neither, today's planned workout, ready to start.
  const playerPosition = useWorkoutPosition(db, activeWorkoutTimer);
  const playerWorkout =
    activeWorkoutTimer ??
    (isRestTimerActive ? activeRestTimer?.navigationTarget ?? null : null) ??
    startableWorkout;
  const playerMode = activeWorkoutTimer
    ? isActiveWorkoutRunning
      ? "running"
      : "paused"
    : isRestTimerActive
      ? "running"
      : startableWorkout
        ? "ready"
        : null;
  const playerWorkoutId = playerWorkout?.workout_id ?? null;
  // Not on that workout's own page, which shows all of it already.
  const currentRouteParams = navigationRef?.isReady?.()
    ? navigationRef.getCurrentRoute?.()?.params ?? null
    : null;
  const isOnPlayerWorkoutPage =
    currentRouteName === "WorkoutPage" &&
    playerWorkoutId !== null &&
    Number(currentRouteParams?.workout_id) === Number(playerWorkoutId);
  const showPlayer = Boolean(playerMode && playerWorkout) && !isOnPlayerWorkoutPage;
  const playerTitle = playerWorkout
    ? workoutDisplayName(
        playerWorkout.label ?? playerWorkout.workout_label,
        t,
        playerWorkout.workout_type
      )
    : "";
  const playerLine = positionText(playerPosition, t, language);
  const playerSubtitle =
    playerMode === "ready"
      ? t("nav.player.ready")
      : isRestTimerActive
        ? [t("nav.player.rest"), playerLine].filter(Boolean).join(" · ")
        : playerLine;
  const playerTime = isRestTimerActive
    ? formatCountdownTime(restTimerRemaining)
    : activeWorkoutTimer
      ? formatElapsedTime(activeWorkoutElapsed)
      : null;

  // The bar floats over the screens, on top of the tabs. App.js is told how
  // much of them it covers, so a page can scroll clear of it - and that it
  // covers nothing once it is gone, or these tabs are.
  const [tabsHeight, setTabsHeight] = useState(null);
  const [playerHeight, setPlayerHeight] = useState(0);
  const workoutBarInset = showPlayer ? playerHeight : 0;

  useEffect(() => {
    onWorkoutBarInsetChange?.(workoutBarInset);
  }, [onWorkoutBarInsetChange, workoutBarInset]);

  useEffect(
    () => () => onWorkoutBarInsetChange?.(0),
    [onWorkoutBarInsetChange]
  );

  return (
    <>
      {showPlayer ? (
        <WorkoutPlayerBar
          bottom={tabsHeight ?? TABS_HEIGHT + insets.bottom}
          onHeightChange={setPlayerHeight}
          title={playerTitle}
          subtitle={playerSubtitle}
          timeText={playerTime}
          mode={playerMode}
          isRest={isRestTimerActive}
          disabled={
            playerMode === "ready"
              ? isStartingWorkoutTimer
              : isTogglingWorkoutClock || isCreatingQuickWorkout
          }
          onOpen={
            playerMode === "ready"
              ? handleOpenStartableWorkout
              : handleOpenWorkoutInProgress
          }
          onToggle={
            playerMode === "ready"
              ? handleStartWorkoutTimer
              : handleToggleWorkoutInProgress
          }
        />
      ) : null}
      <View
        onLayout={(event) => setTabsHeight(event.nativeEvent.layout.height)}
        style={[
          styles.container,
          {
            backgroundColor: barBackground,
            borderTopColor: barBorder,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <View style={styles.itemsRow}>
          <TouchableOpacity
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={t("nav.tabs.home")}
            accessibilityState={{ selected: isHomeActive }}
            onPress={handleHomePress}
            style={styles.tab}
          >
            <View
              style={[
                styles.tabIndicator,
                {
                  backgroundColor: isHomeActive ? indicatorColor : "transparent",
                },
              ]}
            />
            <View style={styles.tabIcon}>
              <Home
                width={TAB_ICON_SIZE}
                height={TAB_ICON_SIZE}
                color={isHomeActive ? activeColor : inactiveColor}

                thickness={1.8}
              />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={t("nav.tabs.train")}
            accessibilityState={{ selected: isLibraryActive }}
            onPress={handleLibraryPress}
            style={styles.tab}
          >
            <View
              style={[
                styles.tabIndicator,
                {
                  backgroundColor: isLibraryActive ? indicatorColor : "transparent",
                },
              ]}
            />
            <View style={styles.tabIcon}>
              <UpwardGraf
                width={TAB_ICON_SIZE}
                height={TAB_ICON_SIZE}
                color={isLibraryActive ? activeColor : inactiveColor}

                thickness={1.6}
              />
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={t("nav.tabs.feed")}
            accessibilityState={{ selected: isFeedActive }}
            onPress={handleFeedPress}
            style={styles.tab}
          >
            <View
              style={[
                styles.tabIndicator,
                {
                  backgroundColor: isFeedActive ? indicatorColor : "transparent",
                },
              ]}
            />
            <View style={styles.tabIcon}>
              <Note
                width={TAB_ICON_SIZE}
                height={TAB_ICON_SIZE}
                color={isFeedActive ? activeColor : inactiveColor}
                thickness={1.5}
              />

              {unreadNotificationCount > 0 ? (
                <View
                  style={[
                    styles.tabDot,
                    { backgroundColor: theme.primary, borderColor: barBackground },
                  ]}
                />
              ) : null}
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.82}
            accessibilityRole="button"
            accessibilityLabel={t("nav.tabs.explore")}
            accessibilityState={{ selected: isExploreActive }}
            onPress={handleExplorePress}
            style={styles.tab}
          >
            <View
              style={[
                styles.tabIndicator,
                {
                  backgroundColor: isExploreActive ? indicatorColor : "transparent",
                },
              ]}
            />
            <View style={styles.tabIcon}>
              <Search
                width={TAB_ICON_SIZE}
                height={TAB_ICON_SIZE}
                color={isExploreActive ? activeColor : inactiveColor}
                thickness={1.8}
              />
            </View>
          </TouchableOpacity>

        </View>
      </View>

      <StartWorkoutSheet
        visible={quickWorkoutModalVisible}
        onClose={() => setQuickWorkoutModalVisible(false)}
        onStartFresh={handleCreateQuickWorkout}
        onOpenPlannedWorkout={handleOpenPlannedWorkout}
        plannedTodayShortcut={plannedTodayShortcut}
        usualWorkouts={usualWorkouts}
        isLoadingUsualWorkouts={isLoadingUsualWorkouts}
        recentWorkouts={recentWorkouts}
        isLoadingRecentWorkouts={isLoadingRecentWorkouts}
        isLoadingMoreRecentWorkouts={isLoadingMoreRecentWorkouts}
        onLoadMoreRecentWorkouts={handleLoadMoreRecentWorkouts}
        onCopyRecentWorkout={handleCopyRecentWorkout}
        isStartingWorkout={isCreatingQuickWorkout}
        targetDate={quickWorkoutDateRef.current}
      />
    </>
  );
}

export default ThemedBottomNavigation;

const styles = StyleSheet.create({
  container: {
    borderTopWidth: 1,
  },
  itemsRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    paddingTop: 10,
    // Replaces the padding the removed handle row used to provide, so the tabs
    // do not sit flush against the edge on devices without a bottom inset.
    paddingBottom: 8,
    paddingHorizontal: 10,
  },
  tab: {
    flex: 1,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "flex-start",
    gap: 0,
  },
  // Always drawn, transparent when the tab is not active. Without the space it
  // holds, the active tab's icon sits 2 dp higher than the rest.
  tabIndicator: {
    width: 22,
    height: 2,
    borderRadius: 1,
  },
  tabIcon: {
    marginTop: 9,
  },
  // Eight across, on the icon rather than the column, so it sits against the
  // glyph and not against whatever the label's width happens to be.
  tabDot: {
    position: "absolute",
    top: -2,
    right: -4,
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 2,
  },
});
