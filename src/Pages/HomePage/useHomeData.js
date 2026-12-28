import { useCallback, useEffect, useMemo, useState } from "react";
import { AppState, Platform } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import {
  askService,
  cheerService,
  notificationService,
  programService,
  socialService,
  splitService,
  stepsService,
  weightliftingService,
  workoutService,
} from "@services";
import { getTodaysDate } from "@utils/dateUtils";
import { pickTrainingNow } from "@utils/homeSections";
import { createCheerer } from "@utils/homeTraining";
import { useAuth } from "../../Contexts/AuthContext";

// How many of the friends Home asks about.
const CIRCLE_SIZE = 12;
// The friends are not kept waiting longer than this for who can be cheered.
const CHEERS_WAIT_MS = 1500;

const NOBODY_TRAINING = { people: [], cheers: {} };

/** Who is training now, and which of them can be cheered. Never throws. */
async function readTraining({ people, user }) {
  const now = pickTrainingNow(people);

  if (now.length === 0) {
    return NOBODY_TRAINING;
  }

  let timer = null;
  const cheers = await Promise.race([
    cheerService.getCheerableWorkouts({ user }).catch(() => ({})),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve({}), CHEERS_WAIT_MS);
    }),
  ]);

  clearTimeout(timer);
  return { people: now, cheers: cheers ?? {} };
}

/**
 * Everything the cards on Home are drawn from, asked for once however many cards
 * use it: each time Home comes to the front, and on pull to refresh. The parts
 * are independent - one that fails leaves the others, and what it showed before.
 *
 * `people` is null until the friends have been answered for; `peopleFailed` is an
 * answer that did not come, with nobody to show. The Explore rail and the steps
 * load their own, and `refreshKey` is a refresh reaching them.
 */
export default function useHomeData() {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [circle, setCircle] = useState({ currentUser: null, people: null });
  // { days, name } of the last workout, `days` null before the first; null until read.
  const [lastTrained, setLastTrained] = useState(null);
  // Worked out when the friends are read and not while somebody looks at Home, so the
  // card that shows it comes and goes with them and never by itself.
  const [training, setTraining] = useState(NOBODY_TRAINING);
  // What has happened to the cheers sent from here, by event.
  const [cheering, setCheering] = useState({});
  const [circleFailed, setCircleFailed] = useState(false);
  const [splitGroups, setSplitGroups] = useState([]);
  // What each split session trains, by its last workout's id.
  const [splitMuscles, setSplitMuscles] = useState({});
  const [hasLoadedSplit, setHasLoadedSplit] = useState(false);
  const [hasSteps, setHasSteps] = useState(true);
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  // Read from the phone, so it does not wait for the network.
  const [askEnabled, setAskEnabled] = useState(true);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const loadSplit = useCallback(async () => {
    try {
      // The split you chose, and the app's guess only without one.
      const groups = await splitService.getHomeSplitGroups(db, { userId });

      setSplitGroups(groups);
      setError("");

      // The muscles come from the catalog, which may have to ask the cloud. The
      // cards are drawn without them meanwhile.
      weightliftingService
        .getWorkoutMuscleSummaries(
          db,
          groups.map((group) => group.lastWorkoutId)
        )
        .then(setSplitMuscles)
        .catch((muscleError) => {
          console.warn("Could not work out the split's muscles:", muscleError);
        });
      setHasLoadedSplit(true);
    } catch (splitError) {
      // Not loaded, rather than no split: the error is on the page, and somebody
      // with a split is not to be told to choose one.
      console.error("Failed to load the split for Home:", splitError);
      setError(t("home.couldNotLoad"));
    }
  }, [db, t, userId]);

  const loadLastTrained = useCallback(async () => {
    try {
      const [days, [last]] = await Promise.all([
        workoutService.getDaysSinceLastWorkout(db),
        programService.getRecentWorkouts(db, { limit: 1 }),
      ]);

      setLastTrained({ days, name: last?.label ?? "", workoutType: last?.workout_type ?? null });
    } catch (trainedError) {
      // As it was: a wrong number of days is worse than none.
      console.warn("Could not read the last workout for Home:", trainedError);
    }
  }, [db]);

  const loadCircle = useCallback(async () => {
    if (!user?.id) {
      setCircle({ currentUser: null, people: [] });
      return;
    }

    try {
      const read = await socialService.getCirclePreview({
        user,
        limit: CIRCLE_SIZE,
        date: getTodaysDate(),
      });

      // Both at once: the page moves one time.
      setTraining(await readTraining({ people: read.people, user }));
      setCircle(read);
      setCircleFailed(false);
    } catch (circleError) {
      console.error("Failed to load your friends for Home:", circleError);
      setCircleFailed(true);
    }
  }, [user]);

  const cheer = useMemo(
    () =>
      createCheerer({
        send: cheerService.sendCheer,
        onChange: (eventId, state) => setCheering((all) => ({ ...all, [eventId]: state })),
      }),
    []
  );

  // An iPhone without a step count has nothing to show or to ask for: its card
  // draws nothing, and its place is not to stand empty.
  const loadStepAccess = useCallback(async () => {
    if (Platform.OS === "android") {
      return;
    }

    try {
      setHasSteps((await stepsService.getStepsAccess(db)) !== "unavailable");
    } catch (stepError) {
      console.warn("Could not ask about the step count:", stepError);
    }
  }, [db]);

  const loadUnread = useCallback(async () => {
    try {
      setUnreadNotificationCount(await notificationService.getUnreadNotificationCount({ user }));
    } catch {
      // The bell without a number is the honest version of not knowing.
    }
  }, [user]);

  const loadAsk = useCallback(async () => {
    try {
      setAskEnabled(await askService.isAskEntryEnabled({ userId }));
    } catch {
      // As it was.
    }
  }, [userId]);

  const loadAll = useCallback(
    () =>
      Promise.all([
        loadSplit(),
        loadLastTrained(),
        loadCircle(),
        loadStepAccess(),
        loadUnread(),
        loadAsk(),
      ]),
    [loadAsk, loadCircle, loadLastTrained, loadSplit, loadStepAccess, loadUnread]
  );

  useFocusEffect(
    useCallback(() => {
      loadAll();
    }, [loadAll])
  );

  // A notification that arrives while the app is in the background never reaches
  // the in-app listener, and coming back does not change the screen's focus.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        loadUnread();
      }
    });

    return () => subscription.remove();
  }, [loadUnread]);

  const refresh = useCallback(async () => {
    setIsRefreshing(true);
    setRefreshKey((key) => key + 1);

    try {
      await loadAll();
    } finally {
      setIsRefreshing(false);
    }
  }, [loadAll]);

  return {
    currentUser: circle.currentUser,
    people: circle.people,
    peopleFailed: circleFailed && !circle.people?.length,
    training,
    cheering,
    onCheer: cheer,
    // No answer about the centre, rather than no centre.
    centreFailed: (circleFailed && !circle.currentUser) || Boolean(circle.homeGymFailed),
    reloadCircle: loadCircle,
    lastTrained,
    splitGroups,
    splitMuscles,
    hasLoadedSplit,
    hasSteps,
    unreadNotificationCount,
    askEnabled,
    error,
    retry: loadSplit,
    refreshKey,
    isRefreshing,
    refresh,
  };
}
