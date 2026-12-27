import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, RefreshControl, TouchableOpacity, useColorScheme } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import styles from "./HomePageStyle";
import GreetingHeader from "./Components/GreetingHeader/GreetingHeader";
import HomeSkeleton from "./Components/HomeSkeleton/HomeSkeleton";
import AskBar from "./Components/AskBar/AskBar";
import BackgroundPostBar from "./Components/BackgroundPostBar/BackgroundPostBar";
import TrainingNow from "./Components/TrainingNow/TrainingNow";
import FriendsRow from "./Components/FriendsRow/FriendsRow";
import ExploreCarousel from "./Components/ExploreCarousel/ExploreCarousel";
import SplitFan from "@resources/Components/SplitFan/SplitFan";
import RecentWorkouts from "./Components/RecentWorkouts/RecentWorkouts";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { PageScrollView, ThemedText, ThemedView } from "@resources/ThemedComponents";
import {
  askService,
  cheerService,
  notificationService,
  programService,
  socialService,
  splitService,
  weightliftingService,
  workoutService,
} from "@services";
import { getTodaysDate } from "@utils/dateUtils";
import { pickFriendsRow, pickTrainingNow } from "@utils/homeSections";
import { STARTED_FROM } from "@utils/startedFrom";
import { useAuth } from "../../Contexts/AuthContext";

// How many different recent workouts Home lists without a split, and how many
// rows it reads to find them (the same workout twice in a row is one).
const RECENT_WORKOUT_COUNT = 4;
const RECENT_WORKOUT_READ = 12;

/**
 * Home (design/screens/flow-home.html, H1): one page in many situations.
 *
 * At the top Ask FitVen, the bell and your profile. Then the people: the
 * friends training right now, with a cheer, and the friends row - when each
 * last trained. Then Explore, starting with your centre. At the bottom what
 * you came for: your split as a fan of cards, the session that is due in
 * front, one tap from started. Without a split, your recent workouts, each
 * one tap from being done again; with nothing trained yet, the first one.
 *
 * A running workout is the player bar over the tabs, on every screen, so Home
 * has no panel of its own for it.
 */

export default function HomePage() {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const navigation = useNavigation();
  const { user } = useAuth();

  const [circlePreview, setCirclePreview] = useState({
    currentUser: null,
    people: [],
  });
  const [hasLoadedCircle, setHasLoadedCircle] = useState(false);
  const [circleFailed, setCircleFailed] = useState(false);
  // Which friends' running workouts can be cheered: cloud workout id ->
  // { eventId, sent }.
  const [cheers, setCheers] = useState({});
  const [sendingCheerWorkoutId, setSendingCheerWorkoutId] = useState(null);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const [daysSinceLastWorkout, setDaysSinceLastWorkout] = useState(null);
  const [splitGroups, setSplitGroups] = useState([]);
  // What each split session trains, by its last workout's id.
  const [splitMuscles, setSplitMuscles] = useState({});
  const [recentWorkouts, setRecentWorkouts] = useState([]);
  // When the first workout was finished.
  const [firstWorkoutAt, setFirstWorkoutAt] = useState(null);
  // The Explore rail loads its own cards. A new key is pull-to-refresh
  // reaching it.
  const [exploreRefreshKey, setExploreRefreshKey] = useState(0);
  const [hasLoadedHome, setHasLoadedHome] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const isStartingRef = useRef(false);
  const [homeError, setHomeError] = useState("");
  // Ask FitVen's bar is there until it is turned off under Profile. Read from
  // the phone, so it does not wait for the network.
  const [askEnabled, setAskEnabled] = useState(true);

  // Settled, not all: the questions are independent, and one of them failing
  // is no reason to blank the others. A rejection used to empty all of them at
  // once and say nothing, so a person with months of history was told she had
  // never trained - which is the same sentence a real empty account gets.
  // That is the one thing this screen must not get wrong, and it is why the
  // first workout's date is reported like the rest.
  const loadHome = useCallback(async () => {
    try {
      const [days, groups, firstWorkout, recent] = await Promise.allSettled([
        workoutService.getDaysSinceLastWorkout(db),
        // The split you chose, and the app's guess only without one.
        splitService.getHomeSplitGroups(db, { userId: user?.id ?? null }),
        workoutService.getFirstWorkoutAt(db),
        programService.getRecentWorkouts(db, { limit: RECENT_WORKOUT_READ }),
      ]);
      const failures = [days, groups, firstWorkout, recent].filter(
        (result) => result.status === "rejected"
      );

      if (days.status === "fulfilled") {
        setDaysSinceLastWorkout(days.value);
      }

      if (groups.status === "fulfilled") {
        setSplitGroups(groups.value);

        // The muscles on the split cards come from the catalog, which may
        // have to ask the cloud. The cards are drawn without them meanwhile.
        weightliftingService
          .getWorkoutMuscleSummaries(
            db,
            groups.value.map((group) => group.lastWorkoutId)
          )
          .then(setSplitMuscles)
          .catch((error) => {
            console.warn("Could not work out the split's muscles:", error);
          });
      }

      if (firstWorkout.status === "fulfilled") {
        setFirstWorkoutAt(firstWorkout.value);
      }

      if (recent.status === "fulfilled") {
        const seen = new Set();

        setRecentWorkouts(
          recent.value
            .filter((workout) => {
              const name = String(workout.label ?? "").trim().toLocaleLowerCase();

              if (!name || seen.has(name)) {
                return false;
              }

              seen.add(name);
              return true;
            })
            .slice(0, RECENT_WORKOUT_COUNT)
        );
      }

      for (const failure of failures) {
        console.error("Failed to load part of the home screen:", failure.reason);
      }

      setHomeError(failures.length > 0 ? t("home.couldNotLoad") : "");
    } catch (error) {
      console.error("Failed to load the home screen:", error);
      setHomeError(t("home.couldNotLoad"));
    } finally {
      setHasLoadedHome(true);
    }
  }, [db, t, user?.id]);

  const loadCirclePreview = useCallback(async () => {
    if (!user?.id) {
      setCirclePreview({ currentUser: null, people: [] });
      setCheers({});
      setHasLoadedCircle(true);
      return;
    }

    try {
      const preview = await socialService.getCirclePreview({
        user,
        limit: 12,
        date: getTodaysDate(),
      });

      setCirclePreview(preview);
      setCircleFailed(false);

      // A cheer answers the notification that the workout started, so only
      // with somebody training is there anything to look up.
      setCheers(
        pickTrainingNow(preview.people).length > 0
          ? await cheerService.getCheerableWorkouts({ user })
          : {}
      );
    } catch (error) {
      console.error("Failed to load your friends for Home:", error);
      setCircleFailed(true);
    } finally {
      setHasLoadedCircle(true);
    }
  }, [user]);

  const refreshUnreadNotificationCount = useCallback(async () => {
    try {
      setUnreadNotificationCount(
        await notificationService.getUnreadNotificationCount({ user })
      );
    } catch {
      // The bell without a number is the honest version of not knowing.
    }
  }, [user]);

  // A notification that arrives while the app is in the background never
  // reaches the in-app listener, and screen focus does not change when the app
  // is brought back - so without this the badge keeps its old number until the
  // user navigates away from Home and returns.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "active") {
        refreshUnreadNotificationCount();
      }
    });

    return () => subscription.remove();
  }, [refreshUnreadNotificationCount]);

  // A notification that arrives while the app is in the background never
  // reaches the in-app listener, and screen focus does not change when the app
  // is brought back - so without this the badge keeps its old number until the
  // user navigates away from Home and returns.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "active") {
        refreshUnreadNotificationCount();
      }
    });

    return () => subscription.remove();
  }, [refreshUnreadNotificationCount]);

  useFocusEffect(
    useCallback(() => {
      loadHome();
      loadCirclePreview();
      refreshUnreadNotificationCount();
    }, [loadCirclePreview, loadHome, refreshUnreadNotificationCount])
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;

      askService
        .isAskEntryEnabled({ userId: user?.id ?? null })
        .then((enabled) => {
          if (active) {
            setAskEnabled(enabled);
          }
        })
        .catch(() => {});

      return () => {
        active = false;
      };
    }, [user?.id])
  );

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    setExploreRefreshKey((key) => key + 1);

    try {
      await Promise.all([loadHome(), loadCirclePreview(), refreshUnreadNotificationCount()]);
    } finally {
      setIsRefreshing(false);
    }
  }, [loadCirclePreview, loadHome, refreshUnreadNotificationCount]);

  // Both buttons make a workout and open it. No sheet in between: the box
  // exists so somebody who already knows what she is doing does not have to
  // answer a question first. The copy brings the exercises, the sets
  // and the numbers as they were left last time, with nothing ticked off.
  const startWorkout = useCallback(
    async (createWorkout) => {
      // The ref, not the state: a second tap can land before the state has
      // been drawn, and would make a second copy.
      if (isStartingRef.current) {
        return;
      }

      isStartingRef.current = true;
      setIsStarting(true);

      try {
        const workout = await createWorkout();

        if (!workout?.workout_id) {
          throw new Error(t("home.quickStart.startFailedBody"));
        }

        navigation.navigate("WorkoutPage", {
          workout_id: workout.workout_id,
          workout_label: workout.workout_label ?? workout.label ?? null,
          workout_type: workout.workout_type ?? null,
          day: workout.day,
          date: workout.date,
          program_id: workout.program_id,
        });
      } catch (error) {
        console.error("Failed to start the workout:", error);
        Alert.alert(
          t("home.quickStart.startFailedTitle"),
          error instanceof Error
            ? error.message
            : t("home.quickStart.startFailedBody")
        );
      } finally {
        isStartingRef.current = false;
        setIsStarting(false);
      }
    },
    [navigation, t]
  );

  const openWorkoutFromSplit = useCallback(
    (group) => {
      if (!group?.lastWorkoutId) {
        return;
      }

      startWorkout(async () => {
        const copied = await programService.copyWorkoutToStandaloneDate(db, {
          workoutId: group.lastWorkoutId,
          date: new Date(),
          startedFrom: STARTED_FROM.RECENT,
        });

        // The card points to the copy from now on. Awaited - it only writes
        // on the phone - so the app closing right after does not lose it.
        await splitService.noteSplitSessionStarted(db, {
          userId: user?.id ?? null,
          entry: group.entry ?? null,
          workoutId: copied?.workout_id ?? null,
          sourceWorkoutId: group.lastWorkoutId,
        });

        return copied;
      });
    },
    [db, startWorkout, user?.id]
  );

  // An empty workout is one of the new kinds - strength, a walk, the
  // treadmill - so it opens the same choice as Train's "New workout".
  const openNewWorkout = useCallback(() => {
    navigation.navigate("NewWorkoutPage");
  }, [navigation]);

  // "Good workout" from Home: the same cheer as the notification's button.
  const cheerFriend = useCallback(
    async (person, eventId) => {
      const workoutId = String(person.workoutId);

      if (sendingCheerWorkoutId !== null || !eventId) {
        return;
      }

      setSendingCheerWorkoutId(workoutId);

      try {
        const result = await cheerService.sendCheer({ eventId, preset: "good_workout" });

        if (
          result === cheerService.CHEER_RESULT.SENT ||
          result === cheerService.CHEER_RESULT.ALREADY_SENT
        ) {
          setCheers((current) => ({ ...current, [workoutId]: { eventId, sent: true } }));
        } else if (result !== cheerService.CHEER_RESULT.IGNORED) {
          Alert.alert(t("cheers.sendFailed"), t("home.sections.cheerFailed"));
        }
      } finally {
        setSendingCheerWorkoutId(null);
      }
    },
    [sendingCheerWorkoutId, t]
  );

  const people = circlePreview.people;
  const trainingNow = useMemo(() => pickTrainingNow(people), [people]);
  const friendsRow = useMemo(() => pickFriendsRow(people), [people]);
  const hasTrained = daysSinceLastWorkout !== null || firstWorkoutAt !== null;
  const fanCards = useMemo(
    () =>
      splitGroups.map((group, index) => ({
        key: `split:${group.entry ?? group.name}:${index}`,
        group,
        muscles: splitMuscles[group.lastWorkoutId] ?? null,
      })),
    [splitGroups, splitMuscles]
  );
  const fanStartIndex = Math.max(
    0,
    splitGroups.findIndex((group) => group.isUpNext)
  );

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <PageScrollView
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={handleRefresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
            progressBackgroundColor={theme.cardBackground}
          />
        }
      >
        <GreetingHeader
          unreadNotificationCount={unreadNotificationCount}
          onOpenNotifications={() =>
            navigation.navigate("NotificationHistoryPage", {
              markNotificationsRead: true,
              notificationHistoryOpenId: Date.now(),
            })
          }
          onOpenProfile={() => navigation.navigate("ProfilePage")}
          displayName={
            circlePreview.currentUser?.displayName ??
            user?.user_metadata?.display_name ??
            user?.email?.split("@")[0] ??
            null
          }
          avatarUrl={circlePreview.currentUser?.avatarUrl ?? null}
          askBar={askEnabled ? <AskBar style={styles.askBar} showMic={false} /> : null}
        />

        {/* A workout post that went out in the background from the finish
            sheet: how it is getting on, and a retry if it failed. */}
        <BackgroundPostBar />

        {/* Pull-to-refresh already retried this, but nothing on the screen
            said so. Without a line here a failed load is indistinguishable
            from an account that has never trained. */}
        {homeError ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("home.retry")}
            activeOpacity={0.85}
            onPress={loadHome}
            style={[
              styles.errorBanner,
              {
                backgroundColor: withAlpha(theme.danger, 0.12),
                borderColor: withAlpha(theme.danger, 0.4),
              },
            ]}
          >
            <ThemedText style={styles.errorText} setColor={theme.danger}>
              {homeError}
            </ThemedText>
            <ThemedText style={styles.errorRetry} setColor={theme.danger}>
              {t("home.retry")}
            </ThemedText>
          </TouchableOpacity>
        ) : null}

        <TrainingNow
          people={trainingNow}
          cheers={cheers}
          sendingWorkoutId={sendingCheerWorkoutId}
          onCheer={cheerFriend}
          onOpenPerson={(person) => navigation.navigate("PublicProfilePage", { userId: person.id })}
        />

        {/* Before the first answer, or when it failed with nobody to show,
            no invitation to find friends: that would tell somebody with
            twenty friends that they have none. */}
        {hasLoadedCircle && !(circleFailed && people.length === 0) ? (
          <FriendsRow
            rows={friendsRow}
            onSeeAll={() => navigation.navigate("SocialPage", { open: "following" })}
            onOpenPerson={(person) => navigation.navigate("PublicProfilePage", { userId: person.id })}
            onFindFriends={() => navigation.navigate("SocialUserListPage")}
          />
        ) : null}

        <ExploreCarousel refreshKey={exploreRefreshKey} people={people} />

        {!hasLoadedHome ? (
          <HomeSkeleton />
        ) : fanCards.length > 0 ? (
          <SplitFan
            cards={fanCards}
            startIndex={fanStartIndex}
            isStarting={isStarting}
            onStart={openWorkoutFromSplit}
          />
        ) : (
          <RecentWorkouts
            workouts={hasTrained ? recentWorkouts : []}
            isStarting={isStarting}
            onRepeat={(workout) => openWorkoutFromSplit({ lastWorkoutId: workout.workout_id })}
            onFreeWorkout={openNewWorkout}
          />
        )}
      </PageScrollView>

      <StatusBar style="auto" />
    </ThemedView>
  );
}
