import { useCallback, useEffect, useRef, useState } from 'react';
import {
  NavigationContainer,
  DefaultTheme,
  DarkTheme,
  createNavigationContainerRef,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SQLiteProvider } from 'expo-sqlite';
import { initializeDatabase } from './src/Database/db';
import { Linking, View, useColorScheme } from "react-native"
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import * as ScreenOrientation from "expo-screen-orientation";


import LoginPage from './src/Pages/LoginPage/LoginPage';
import RegisterPage from './src/Pages/RegisterPage/RegisterPage';
import FirstStartGate from "./src/Pages/FirstStartPage/FirstStartGate";
import HomeSwitch from './src/Pages/HomePage/HomeSwitch';
import FeedPage from './src/Pages/FeedPage/FeedPage';
import ProfilePage from './src/Pages/ProfilePage/ProfilePage';
import ProgramPage from './src/Pages/ProgramPage/ProgramPage';
import ProgramOverviewPage from './src/Pages/ProgramOverviewPage/ProgramOverviewPage';
import ProgramSettingsPage from './src/Pages/ProgramSettingsPage/ProgramSettingsPage';
import WorkoutPostsPage from './src/Pages/WorkoutPostsPage/WorkoutPostsPage';
import MicrocyclePage from './src/Pages/MicrocyclePage/MicrocyclePage';
import ExplorePage from "./src/Pages/ExplorePage/ExplorePage";
import ExploreSearchPage from "./src/Pages/ExploreSearchPage/ExploreSearchPage";
import ProgramsBrowsePage from "./src/Pages/ProgramsBrowsePage/ProgramsBrowsePage";
import CustomExercisesPage from "./src/Pages/CustomExercisesPage/CustomExercisesPage";
import CustomExerciseDetailPage from "./src/Pages/CustomExercisesPage/CustomExerciseDetailPage";
import MyExercisePage from "./src/Pages/MyExercisePage/MyExercisePage";
import CenterPostsPage from "./src/Pages/CenterPostsPage/CenterPostsPage";
import SocialPage from "./src/Pages/SocialPage/SocialPage";
import PublicProfilePage from "./src/Pages/PublicProfilePage/PublicProfilePage";
import UserPostsPage from "./src/Pages/UserPostsPage/UserPostsPage";
import EditProfilePage from "./src/Pages/EditProfilePage/EditProfilePage";
import PrivacyPolicyPage from "./src/Pages/PrivacyPolicyPage/PrivacyPolicyPage";
import TermsOfUsePage from "./src/Pages/TermsOfUsePage/TermsOfUsePage";
import SocialUserListPage from "./src/Pages/SocialUserListPage/SocialUserListPage";
import WeekPage from './src/Pages/WeekPage/WeekPage';
import WorkoutPage from './src/Pages/WorkoutPage/WorkoutPage';
import ExerciseCatalogPage from "./src/Pages/ExerciseCatalogPage/ExerciseCatalogPage";
import ExerciseLibraryPage from "./src/Pages/ExerciseLibraryPage/ExerciseLibraryPage";
import NewWorkoutPage from "./src/Pages/NewWorkoutPage/NewWorkoutPage";
import TreadmillPage from "./src/Pages/TreadmillPage/TreadmillPage";
import TreadmillIntervalsPage from "./src/Pages/TreadmillIntervalsPage/TreadmillIntervalsPage";
import PersonalRecordsPage from "./src/Pages/PersonalRecordsPage/PersonalRecordsPage";
import RecordsExercisePage from "./src/Pages/RecordsExercisePage/RecordsExercisePage";
import StatisticsPage from "./src/Pages/StatisticsPage/StatisticsPage";
import StepsPage from "./src/Pages/StepsPage/StepsPage";
import AskPage from "./src/Pages/AskPage/AskPage";
import KnowledgePage from "./src/Pages/KnowledgePage/KnowledgePage";
import KnowledgeArticlePage from "./src/Pages/KnowledgeArticlePage/KnowledgeArticlePage";
import StatisticsDetailPage from "./src/Pages/StatisticsDetailPage/StatisticsDetailPage";
import WorkoutLibraryPage from "./src/Pages/WorkoutLibraryPage/WorkoutLibraryPage";
import WorkoutCalendarPage from "./src/Pages/WorkoutCalendarPage/WorkoutCalendarPage";
import SicknessPage from "./src/Pages/SicknessPage/SicknessPage";
import NotificationHistoryPage from "./src/Pages/NotificationHistoryPage/NotificationHistoryPage";
import NotificationSettingsPage from "./src/Pages/NotificationSettingsPage/NotificationSettingsPage";
import SocialPostSettingsPage from "./src/Pages/SocialPostSettingsPage/SocialPostSettingsPage";
import ExerciseSocialPostSettingsPage from "./src/Pages/ExerciseSocialPostSettingsPage/ExerciseSocialPostSettingsPage";
import OneRepMaxCalculatorPage from "./src/Pages/OneRepMaxCalculatorPage/OneRepMaxCalculatorPage";
import WorkoutTypesSettingsPage from "./src/Pages/WorkoutTypesSettingsPage/WorkoutTypesSettingsPage";
import RunHeartRateChartPage from "./src/Pages/WorkoutPage/WorkoutTypes/Run/RunHeartRateChartPage";
import GymsPage from "./src/Pages/GymsPage/GymsPage";
import GymLeaderboardPage from "./src/Pages/GymLeaderboardPage/GymLeaderboardPage";
import GymExerciseLeaderboardPage from "./src/Pages/GymExerciseLeaderboardPage/GymExerciseLeaderboardPage";
import CategoryLeaderboardPage from "./src/Pages/CategoryLeaderboardPage/CategoryLeaderboardPage";
import NationalExerciseLeaderboardPage from "./src/Pages/NationalExerciseLeaderboardPage/NationalExerciseLeaderboardPage";
import MusicSettingsPage from "./src/Pages/MusicSettingsPage/MusicSettingsPage";
import FirstStartTrialPage from "./src/Pages/FirstStartPage/FirstStartTrialPage";
import { FIRST_START_TRIAL_ROUTE, HAS_FIRST_START_TRIAL } from "./src/Utils/firstStart";
import DevDashboardPage from "./src/Pages/DevDashboardPage/DevDashboardPage";

import { Colors } from './src/Resources/GlobalStyling/colors';
import RestoringSession from './src/Resources/Components/RestoringSession/RestoringSession';
import { ThemedBottomNavigation } from './src/Resources/ThemedComponents';
import {
  getDatabaseNameForUserId,
  migrateLegacySharedDatabaseToUserDatabase,
  setActiveDatabaseName,
} from "./src/Database/localDatabase";
import { cheerService, locationService, notificationService } from "./src/Services";
// Defines the task a walk's location updates are delivered to; it has to run
// when the app loads, not when a walk starts.
import "./src/Services/walkLocationTask";
import { AuthProvider, useAuth } from './src/Contexts/AuthContext';
import { ThemeModeProvider, useThemeMode } from './src/Contexts/ThemeContext';
import { LocalizationProvider, t, useTranslation } from './src/Localization';
import { ExerciseViewSettingsProvider } from './src/Contexts/ExerciseViewSettingsContext';
import { RunningWorkoutContext } from './src/Contexts/RunningWorkoutContext';
import { WorkoutBarInsetContext } from './src/Contexts/WorkoutBarInsetContext';
import { nextRunningWorkout } from './src/Utils/runningWorkout';
import PrivacyConsentGate from "./src/Resources/Components/PrivacyConsentGate/PrivacyConsentGate";
import ToastHost, { showToast } from "./src/Resources/Components/Toast/Toast";
import SetEditorKeyboardToolbar from "./src/Resources/Components/SetEditorBar/SetEditorBar";
import ExerciseLibrarySync from "./src/Sync/ExerciseLibrarySync";
import PushNotificationRegistrationSync from "./src/Sync/PushNotificationRegistrationSync";
import SetSync from "./src/Sync/SetSync";
import WorkoutTypeCatalogSync from "./src/Sync/WorkoutTypeCatalogSync";
import WorkoutTypeInstanceSync from "./src/Sync/WorkoutTypeInstanceSync";
import WorkoutMusicSync from "./src/Sync/WorkoutMusicSync";
import GymMatchSync from "./src/Sync/GymMatchSync";
import AppOpenSync from "./src/Sync/AppOpenSync";
import DailyStepsSync from "./src/Sync/DailyStepsSync";
import WatchWalkPrompt from "./src/Resources/Components/WatchWalkPrompt/WatchWalkPrompt";
import { isCheerAction } from "./src/Utils/cheers";
import { parseLiveWorkoutFinishUrl } from "./src/Utils/liveWorkout";
import { pushNotificationTarget } from "./src/Utils/notificationHistory";
import LiveWorkoutSync from "./src/Sync/LiveWorkoutSync";

// Older builds tracked runs with a background location task, and a task that
// is registered is restored natively on launch. Stop any such leftover once,
// so nothing starts a location foreground service that nobody asked for. The
// same goes for a walk's task: a walk that was open when the app was closed
// comes back paused, so nothing is left to track it.
void locationService.stopLegacyRunLocationTask();
void locationService.stopWalkLocationTask();

const Stack = createNativeStackNavigator();
const navigationRef = createNavigationContainerRef();
const NOTIFICATION_HISTORY_ROUTE = "NotificationHistoryPage";
// "Afslut" on the lock-screen card opens the app with a link; each one is
// acted on once, even when the navigator is rebuilt and asks for the link
// the app was opened with again.
const handledLiveWorkoutLinks = new Set();

// Right before Home is drawn after a first start: a tap on a notification or a link from
// before or during it is old, and must not open anything on top of Home.
async function forgetEarlierTaps() {
  notificationService.clearLastNotificationResponse();

  const url = await Promise.race([
    Linking.getInitialURL().catch(() => null),
    new Promise((resolve) => setTimeout(() => resolve(null), 1000)),
  ]);

  if (url) {
    handledLiveWorkoutLinks.add(`initial:${url}`);
  }
}

const RUN_HEART_RATE_CHART_ROUTE = "RunHeartRateChartPage";

// Changing the accent theme remounts RootNavigator (fresh mounts re-read the
// mutated Colors palettes). The latest navigation state is mirrored here so
// the remounted container restores the user's place instead of resetting to
// the initial route. Keyed by auth mode: a state captured while authenticated
// must not be restored into the login stack (and vice versa).
const preservedNavigationState = {
  state: null,
  isAuthenticated: null,
};

function getNotificationResponseKey(response) {
  const notification = response?.notification;
  const request = notification?.request;
  const contentData = request?.content?.data;
  const dataId =
    contentData?.notificationId ??
    contentData?.notification_id ??
    contentData?.eventId ??
    contentData?.event_id ??
    contentData?.id;

  return [
    request?.identifier,
    response?.actionIdentifier,
    dataId,
    notification?.date,
  ]
    .filter((value) => value !== null && value !== undefined && value !== "")
    .join(":");
}

function RootNavigator() {
  const colorScheme = useColorScheme()
  const theme = Colors[colorScheme] ?? Colors.light
  const { isAuthenticated, isAuthLoading } = useAuth();
  const handledNotificationResponsesRef = useRef(new Set());
  const notificationResponseRetryRef = useRef(null);
  const liveWorkoutLinkRetryRef = useRef(null);
  const [currentRouteName, setCurrentRouteName] = useState(null);
  // What the floating workout bar covers of the screens under it.
  const [workoutBarInset, setWorkoutBarInset] = useState(0);
  // The workout in progress, as the same bar reads it: for Home's start card.
  const [runningWorkout, setRunningWorkout] = useState(null);
  const keepRunningWorkout = useCallback(
    (workout) => setRunningWorkout((before) => nextRunningWorkout(before, workout)),
    []
  );

  const navTheme =
    colorScheme === "dark"
      ? {
          ...DarkTheme,
          colors: {
            ...DarkTheme.colors,
            background: theme.background,
            card: theme.background,
            text: theme.text,
            border: theme.border,
          },
        }
      : {
          ...DefaultTheme,
          colors: {
            ...DefaultTheme.colors,
            background: theme.background,
            card: theme.background,
            text: theme.text,
            border: theme.border,
          },
        };

  const syncCurrentRoute = () => {
    const nextRouteName = navigationRef.getCurrentRoute()?.name ?? null;
    setCurrentRouteName(nextRouteName);

    try {
      preservedNavigationState.state = navigationRef.getRootState() ?? null;
      preservedNavigationState.isAuthenticated = isAuthenticated;
    } catch {
      preservedNavigationState.state = null;
      preservedNavigationState.isAuthenticated = null;
    }
  };

  const restoredNavigationState =
    preservedNavigationState.isAuthenticated === isAuthenticated
      ? preservedNavigationState.state ?? undefined
      : undefined;

  const openNotificationHistoryFromResponse = useCallback((response) => {
    if (!response) {
      return;
    }

    // A reply button on a workout-started push ("💪 Good workout!") sends a
    // cheer and nothing else: it must not open the notification history or
    // count as reading it. cheerService says whether it sent, ignored it or
    // failed.
    if (isCheerAction(response?.actionIdentifier)) {
      void cheerService.handleCheerResponse(response).then((result) => {
        if (result === cheerService.CHEER_RESULT.SENT) {
          showToast(t("cheers.sent"));
        }
      });
      notificationService.clearLastNotificationResponse();
      return;
    }

    // The rest-is-over reminder only brings the app back to where it was:
    // the workout, not the notification history.
    if (
      response?.notification?.request?.content?.data?.kind ===
      notificationService.REST_FINISHED_NOTIFICATION_KIND
    ) {
      return;
    }

    const responseKey = getNotificationResponseKey(response);

    if (
      responseKey &&
      handledNotificationResponsesRef.current.has(responseKey)
    ) {
      return;
    }

    // A like opens the post, on top of the notification page, so back goes
    // to the page. Every other push stops at the page.
    const target = pushNotificationTarget(
      response?.notification?.request?.content?.data
    );

    const navigateToHistory = () => {
      if (!navigationRef.isReady()) {
        return false;
      }

      // Opening the list from the notification counts as reading it, the same
      // as opening it from the bell. This used to pass false, so the unread
      // badge on Home kept counting notifications the user had already been
      // shown and only the bell could ever clear it.
      navigationRef.navigate(NOTIFICATION_HISTORY_ROUTE, {
        markNotificationsRead: true,
        openedFromNotification: true,
        notificationHistoryOpenId: Date.now(),
      });

      if (target) {
        navigationRef.navigate(target.route, target.params);
      }

      notificationService.clearLastNotificationResponse();
      return true;
    };

    if (responseKey) {
      handledNotificationResponsesRef.current.add(responseKey);
    }

    if (navigateToHistory()) {
      return;
    }

    clearTimeout(notificationResponseRetryRef.current);
    notificationResponseRetryRef.current = setTimeout(navigateToHistory, 250);
  }, []);

  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) {
      return undefined;
    }

    const lastResponse = notificationService.getLastNotificationResponse();

    if (lastResponse) {
      openNotificationHistoryFromResponse(lastResponse);
    }

    const subscription =
      notificationService.addNotificationResponseReceivedListener(
        openNotificationHistoryFromResponse
      );

    return () => {
      subscription?.remove?.();
      clearTimeout(notificationResponseRetryRef.current);
    };
  }, [
    isAuthenticated,
    isAuthLoading,
    openNotificationHistoryFromResponse,
  ]);

  // "Afslut" on a lock-screen card with every set done: open that workout and
  // let it finish itself, then ask about the post.
  const openLiveWorkoutFinish = useCallback((url, { initial = false } = {}) => {
    const target = parseLiveWorkoutFinishUrl(url);
    // The link the app was opened with is asked for again on every rebuild;
    // one that arrives while running is new every time.
    const linkKey = initial ? `initial:${url}` : null;

    if (!target || (linkKey && handledLiveWorkoutLinks.has(linkKey))) {
      return;
    }

    if (linkKey) {
      handledLiveWorkoutLinks.add(linkKey);
    }

    let attempts = 0;
    const openWorkout = () => {
      if (!navigationRef.isReady()) {
        attempts += 1;

        if (attempts <= 20) {
          liveWorkoutLinkRetryRef.current = setTimeout(openWorkout, 250);
        }

        return;
      }

      navigationRef.navigate("WorkoutPage", {
        workout_id: target.workoutId,
        workout_type: target.workoutType,
        workout_label: target.workoutType,
        finishRequestKey: Date.now(),
      });
    };

    clearTimeout(liveWorkoutLinkRetryRef.current);
    openWorkout();
  }, []);

  useEffect(() => {
    if (isAuthLoading || !isAuthenticated) {
      return undefined;
    }

    Linking.getInitialURL()
      .then((url) => openLiveWorkoutFinish(url, { initial: true }))
      .catch(() => {});

    const subscription = Linking.addEventListener("url", ({ url }) =>
      openLiveWorkoutFinish(url)
    );

    return () => {
      subscription?.remove?.();
      clearTimeout(liveWorkoutLinkRetryRef.current);
    };
  }, [isAuthenticated, isAuthLoading, openLiveWorkoutFinish]);

  useEffect(() => {
    const orientationLock =
      currentRouteName === RUN_HEART_RATE_CHART_ROUTE
        ? ScreenOrientation.OrientationLock.LANDSCAPE
        : ScreenOrientation.OrientationLock.PORTRAIT_UP;

    ScreenOrientation.lockAsync(orientationLock).catch((error) => {
      console.warn("Unable to lock screen orientation:", error);
    });
  }, [currentRouteName]);

  if (isAuthLoading) {
    return <RestoringSession />;
  }
  
  return (
    <KeyboardProvider>
      <WorkoutBarInsetContext.Provider value={workoutBarInset}>
      <RunningWorkoutContext.Provider value={runningWorkout}>
      <View style={{ flex: 1, backgroundColor: theme.background }}>
        <View style={{ flex: 1 }}>
          <NavigationContainer
          ref={navigationRef}
          theme={navTheme}
          initialState={restoredNavigationState}
          onReady={syncCurrentRoute}
          onStateChange={syncCurrentRoute}
        >
          <Stack.Navigator
                key={isAuthenticated ? "app" : "auth"}
                initialRouteName={isAuthenticated ? 'HomePage' : 'LoginPage'}
                screenOptions={{ 
                  headerShown: true,
                  headerStyle: {
                    backgroundColor: theme.background
                  },
                  contentStyle: {
                    backgroundColor: theme.background
                  }
                }}>
            {isAuthenticated ? (
              <>
                <Stack.Screen name="HomePage" component={HomeSwitch} options={{ headerShown: false }} />
                <Stack.Screen name="FeedPage" component={FeedPage} options={{ headerShown: false }} />
                <Stack.Screen name="ExplorePage" component={ExplorePage} options={{ headerShown: false }} />
                <Stack.Screen name="ExploreSearchPage" component={ExploreSearchPage} options={{ headerShown: false }} />
                <Stack.Screen name="ProgramsBrowsePage" component={ProgramsBrowsePage} options={{ headerShown: false }} />
                <Stack.Screen name="CustomExercisesPage" component={CustomExercisesPage} options={{ headerShown: false }} />
                <Stack.Screen name="CustomExerciseDetailPage" component={CustomExerciseDetailPage} options={{ headerShown: false }} />
                <Stack.Screen name="CenterPostsPage" component={CenterPostsPage} options={{ headerShown: false }} />
                <Stack.Screen name="SocialPage" component={SocialPage} options={{ headerShown: false }} />
                <Stack.Screen name="PublicProfilePage" component={PublicProfilePage} options={{ headerShown: false }} />
                <Stack.Screen name="UserPostsPage" component={UserPostsPage} options={{ headerShown: false }} />
                <Stack.Screen name="EditProfilePage" component={EditProfilePage} options={{ headerShown: false, presentation: "modal" }} />
                <Stack.Screen name="SocialUserListPage" component={SocialUserListPage} options={{ headerShown: false }} />
                <Stack.Screen name="ProfilePage" component={ProfilePage} options={{ headerShown: false }} />
                <Stack.Screen name="ProgramPage" component={ProgramPage} options={{headerShown: false}} />
                <Stack.Screen name="ProgramOverviewPage" component={ProgramOverviewPage} options={{headerShown: false}} />
                <Stack.Screen name="ProgramSettingsPage" component={ProgramSettingsPage} options={{headerShown: false}} />
                <Stack.Screen name="MicrocyclePage" component={MicrocyclePage} options={{headerShown: false}} />
                <Stack.Screen name="WeekPage" component={WeekPage} options={{headerShown: false}} />
                <Stack.Screen name="WorkoutPage" component={WorkoutPage} options={{headerShown: false}} />
                <Stack.Screen name="ExerciseCatalogPage" component={ExerciseCatalogPage} options={{ headerShown: false }} />
                <Stack.Screen name="MyExercisePage" component={MyExercisePage} options={{ headerShown: false }} />
                <Stack.Screen name="ExerciseLibraryPage" component={ExerciseLibraryPage} options={{ headerShown: false }} />
                <Stack.Screen name="NewWorkoutPage" component={NewWorkoutPage} options={{ headerShown: false }} />
                <Stack.Screen name="TreadmillPage" component={TreadmillPage} options={{ headerShown: false }} />
                <Stack.Screen name="TreadmillIntervalsPage" component={TreadmillIntervalsPage} options={{ headerShown: false }} />
                <Stack.Screen name="PersonalRecordsPage" component={PersonalRecordsPage} options={{ headerShown: false }} />
                <Stack.Screen name="RecordsExercisePage" component={RecordsExercisePage} options={{ headerShown: false }} />
                <Stack.Screen name="StatisticsPage" component={StatisticsPage} options={{ headerShown: false }} />
                <Stack.Screen name="StepsPage" component={StepsPage} options={{ headerShown: false }} />
                <Stack.Screen name="AskPage" component={AskPage} options={{ headerShown: false }} />
                <Stack.Screen name="KnowledgePage" component={KnowledgePage} options={{ headerShown: false }} />
                <Stack.Screen name="KnowledgeArticlePage" component={KnowledgeArticlePage} options={{ headerShown: false }} />
                <Stack.Screen name="StatisticsDetailPage" component={StatisticsDetailPage} options={{ headerShown: false }} />
                <Stack.Screen name="WorkoutLibraryPage" component={WorkoutLibraryPage} options={{ headerShown: false }} />
                <Stack.Screen name="WorkoutPostsPage" component={WorkoutPostsPage} options={{ headerShown: false }} />
                <Stack.Screen name="WorkoutCalendarPage" component={WorkoutCalendarPage} options={{ headerShown: false }} />
                <Stack.Screen name="NotificationHistoryPage" component={NotificationHistoryPage} options={{ headerShown: false }} />
                <Stack.Screen name="NotificationSettingsPage" component={NotificationSettingsPage} options={{ headerShown: false }} />
                <Stack.Screen name="SocialPostSettingsPage" component={SocialPostSettingsPage} options={{ headerShown: false }} />
                <Stack.Screen name="ExerciseSocialPostSettingsPage" component={ExerciseSocialPostSettingsPage} options={{ headerShown: false }} />
                <Stack.Screen name="OneRepMaxCalculatorPage" component={OneRepMaxCalculatorPage} options={{ headerShown: false }} />
                <Stack.Screen name="WorkoutTypesSettingsPage" component={WorkoutTypesSettingsPage} options={{ headerShown: false }} />
                <Stack.Screen name="MusicSettingsPage" component={MusicSettingsPage} options={{ headerShown: false }} />
                <Stack.Screen name="DevDashboardPage" component={DevDashboardPage} options={{ headerShown: false }} />
                {HAS_FIRST_START_TRIAL ? (
                  <Stack.Screen name={FIRST_START_TRIAL_ROUTE} component={FirstStartTrialPage} options={{ headerShown: false }} />
                ) : null}
                <Stack.Screen name="GymsPage" component={GymsPage} options={{ headerShown: false }} />
                <Stack.Screen name="GymLeaderboardPage" component={GymLeaderboardPage} options={{ headerShown: false }} />
                <Stack.Screen name="GymExerciseLeaderboardPage" component={GymExerciseLeaderboardPage} options={{ headerShown: false }} />
                <Stack.Screen name="CategoryLeaderboardPage" component={CategoryLeaderboardPage} options={{ headerShown: false }} />
                <Stack.Screen name="NationalExerciseLeaderboardPage" component={NationalExerciseLeaderboardPage} options={{ headerShown: false }} />
                <Stack.Screen name="PrivacyPolicyPage" component={PrivacyPolicyPage} options={{ headerShown: false }} />
                <Stack.Screen name="TermsOfUsePage" component={TermsOfUsePage} options={{ headerShown: false }} />
                <Stack.Screen
                  name={RUN_HEART_RATE_CHART_ROUTE}
                  component={RunHeartRateChartPage}
                  options={{
                    animation: "fade",
                    headerShown: false,
                  }}
                />
                <Stack.Screen
                  name="SicknessPage"
                  component={SicknessPage}
                  options={{ headerShown: false }}
                />
              </>
            ) : (
              <>
                <Stack.Screen name="LoginPage" component={LoginPage} options={{ headerShown: false }} />
                <Stack.Screen name="RegisterPage" component={RegisterPage} options={{ headerShown: false }} />
                {/* Registered on both sides: art. 13 says people have to be
                    able to read this before they hand over an email address,
                    not only after they are signed in. */}
                <Stack.Screen name="PrivacyPolicyPage" component={PrivacyPolicyPage} options={{ headerShown: false }} />
                <Stack.Screen name="TermsOfUsePage" component={TermsOfUsePage} options={{ headerShown: false }} />
              </>
            )}
          </Stack.Navigator>
          </NavigationContainer>
        </View>

        {/* The chat has its own input bar at the bottom, as in its design, and the
            keyboard goes over where the tabs would be. */}
        {isAuthenticated &&
        currentRouteName !== RUN_HEART_RATE_CHART_ROUTE &&
        currentRouteName !== FIRST_START_TRIAL_ROUTE &&
        currentRouteName !== "AskPage" ? (
          <ThemedBottomNavigation
            currentRouteName={currentRouteName}
            navigationRef={navigationRef}
            onWorkoutBarInsetChange={setWorkoutBarInset}
            onWorkoutInProgress={keepRunningWorkout}
          />
        ) : null}

        {/* Over every screen, the navigation included: "Added to your
            exercises" on the screen you went back to. */}
        {isAuthenticated ? <ToastHost /> : null}
      </View>
      </RunningWorkoutContext.Provider>
      </WorkoutBarInsetContext.Provider>

      {/* Gives every field - numeric ones included - a Done button, and the
          weight bar of a set being edited in its middle. */}
      <SetEditorKeyboardToolbar />
    </KeyboardProvider>
  );
}

function UserScopedDatabaseApp() {
  const { accentTheme, isThemeLoading } = useThemeMode();
  const { language, isLanguageLoading } = useTranslation();
  const { user, isAuthLoading } = useAuth();
  const userId = user?.id ?? null;
  const databaseName = getDatabaseNameForUserId(userId);

  const handleInitializeDatabase = useCallback(async (db) => {
    await setActiveDatabaseName(databaseName);
    await initializeDatabase(db);

    if (userId) {
      await migrateLegacySharedDatabaseToUserDatabase({
        userId,
        targetDatabaseName: databaseName,
        targetDb: db,
      });
    }
  }, [databaseName, userId]);

  // The navigator is keyed on the accent, so mounting it before the stored
  // one has been read means throwing the whole screen tree away and building
  // it again a tick later - with every loader on the home screen running
  // twice. Waiting costs one AsyncStorage read on a screen that was already
  // waiting for auth. The language is the same story: without the wait the
  // first screen is painted in English and repainted in Danish a tick later.
  if (isAuthLoading || isThemeLoading || isLanguageLoading) {
    return <RestoringSession />;
  }

  return (
    <SQLiteProvider
      key={databaseName}
      databaseName={databaseName}
      onInit={handleInitializeDatabase}>
      <WorkoutTypeCatalogSync />
      <ExerciseLibrarySync />
      <SetSync />
      <WorkoutTypeInstanceSync />
      <PushNotificationRegistrationSync />
      <WorkoutMusicSync />
      <GymMatchSync />
      <AppOpenSync />
      <DailyStepsSync />
      <LiveWorkoutSync />
      <PrivacyConsentGate>
        {/* Outside the key below: choosing a colour in it must not start it over. */}
        <FirstStartGate onLeave={forgetEarlierTaps}>
          {/* Keyed on the language too: a screen's header options and anything
              else the navigator captured at mount are rebuilt in the new one. */}
          <RootNavigator key={`accent-${accentTheme}-${language}`} />
          {/* A walk found on the phone: add it to FitVen? After the policy is accepted. */}
          <WatchWalkPrompt />
        </FirstStartGate>
      </PrivacyConsentGate>
    </SQLiteProvider>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeModeProvider>
        <ExerciseViewSettingsProvider>
          <AuthProvider>
            <LocalizationProvider>
              <UserScopedDatabaseApp />
            </LocalizationProvider>
          </AuthProvider>
        </ExerciseViewSettingsProvider>
      </ThemeModeProvider>
    </SafeAreaProvider>
  );
}
