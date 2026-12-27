import { useCallback, useEffect, useRef, useState } from "react";
import { Alert } from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { treadmillService } from "../../../../Services";
import TreadmillDone from "./TreadmillDone";
import TreadmillLive from "./TreadmillLive";
import TreadmillPlan from "./TreadmillPlan";

const noop = () => {};

// A treadmill interval workout (Services/treadmillService.js): the plan to
// change and start, the run itself, and the end. Which one shows follows the
// workout - running or paused is the run, finished is the end, anything else
// is the plan.
//
// It draws its own header, like a walk, so the page keeps only the options
// sheet and its dialogs (WorkoutPage.js).
export default function Treadmill({ workout_id, title, restartRequestKey = 0, onOpenOptions = noop }) {
  const db = useSQLiteContext();
  const { t } = useTranslation();
  const [timeline, setTimeline] = useState(null);
  const [session, setSession] = useState(() => treadmillService.getSession(workout_id));
  const [clock, setClock] = useState({ bankedSeconds: 0, runningSinceSeconds: null, done: false });
  const handledRestartRef = useRef(restartRequestKey);
  const sawRunRef = useRef(false);
  const askedCloudRef = useRef(false);

  const load = useCallback(async () => {
    try {
      const [steps, nextClock] = await Promise.all([
        treadmillService.getTimeline(db, workout_id),
        treadmillService.getWorkoutSeconds(db, workout_id),
      ]);

      setTimeline(steps);
      setClock(nextClock);

      // A workout from another phone may have its plan only in the cloud.
      // Asked once, and only when this phone has none of it.
      if (steps.length === 0 && !askedCloudRef.current) {
        askedCloudRef.current = true;

        if (await treadmillService.fetchPlanFromCloud(db, workout_id)) {
          setTimeline(await treadmillService.getTimeline(db, workout_id));
        }
      }
    } catch (error) {
      console.error("Failed to load the treadmill workout:", error);
      setTimeline((current) => current ?? []);
    }
  }, [db, workout_id]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  // Every step that ends, every pause and every start changes what is shown.
  useEffect(() => {
    setSession(treadmillService.getSession(workout_id));

    return treadmillService.subscribeSessions(() => {
      setSession(treadmillService.getSession(workout_id));
      void load();
    });
  }, [load, workout_id]);

  // "Restart" in the workout's options.
  useEffect(() => {
    if (!restartRequestKey || handledRestartRef.current === restartRequestKey) {
      return;
    }

    handledRestartRef.current = restartRequestKey;
    treadmillService
      .restartWorkout(db, workout_id)
      .then(load)
      .catch((error) => console.error("Failed to restart the treadmill workout:", error));
  }, [db, load, restartRequestKey, workout_id]);

  // A change to the plan is written and then read back, so what is shown is
  // what is stored.
  const runEdit = useCallback(
    async (edit) => {
      try {
        await edit();
      } catch (error) {
        console.error("Failed to change the treadmill plan:", error);
        Alert.alert(t("treadmill.plan.saveFailedTitle"), t("treadmill.plan.saveFailedMessage"));
      } finally {
        await load();
      }
    },
    [load, t]
  );

  // A workout nobody named is called after its type, which the header already
  // says above the title; the title is the kind of run instead.
  const shownTitle = title && title !== t("workoutTypes.treadmill") ? title : t("treadmill.plan.title");
  const isLive = session.status === "running" || session.status === "paused";

  // Whether the run was seen going on this screen: then the end that follows
  // has just happened, and asks to be shared. A finished run opened later
  // does not ask again; its share button is still there.
  useEffect(() => {
    if (isLive) {
      sawRunRef.current = true;
    }
  }, [isLive]);

  if (isLive && timeline) {
    return <TreadmillLive workoutId={workout_id} timeline={timeline} session={session} clock={clock} />;
  }

  if (clock.done || session.status === "done") {
    return (
      <TreadmillDone
        workoutId={workout_id}
        timeline={timeline ?? []}
        clock={clock}
        title={shownTitle}
        justFinished={sawRunRef.current}
        onOpenOptions={onOpenOptions}
      />
    );
  }

  return (
    <TreadmillPlan
      workoutId={workout_id}
      title={shownTitle}
      timeline={timeline}
      hasStarted={clock.bankedSeconds > 0 || clock.runningSinceSeconds != null}
      onOpenOptions={onOpenOptions}
      onEdit={runEdit}
    />
  );
}
