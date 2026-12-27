import { StatusBar } from "expo-status-bar";
import { Alert, View, useColorScheme } from "react-native";
import { useCallback, useRef, useState } from "react";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { formatDate, useTranslation } from "@localization";

import styles from "./ExerciseLibraryPageStyle";
import { useAuth } from "../../Contexts/AuthContext";
import { Colors } from "../../Resources/GlobalStyling/colors";
import RepeatWorkoutSheet from "../../Resources/Components/RepeatWorkoutSheet";
import {
  PageScrollView,
  ThemedDateWheelPicker,
  ThemedStateBlock,
  ThemedText,
  ThemedTitle,
  ThemedView,
} from "../../Resources/ThemedComponents";
import { programService, splitService, weightliftingService } from "../../Services";
import { getTodaysDate } from "../../Utils/dateUtils";
import { STARTED_FROM } from "@utils/startedFrom";
import { workoutDisplayName } from "@utils/workoutTypeLabel";
import ActiveProgramCard from "./Components/ActiveProgramCard/ActiveProgramCard";
import SplitCard from "./Components/SplitCard/SplitCard";
import RepeatAlso from "./Components/SplitCard/RepeatAlso";
import SplitEditorSheet from "./Components/SplitCard/SplitEditorSheet";
import TrainCalendarBlock from "./Components/TrainCalendarBlock/TrainCalendarBlock";
import TrainLibraryGrid from "./Components/TrainLibrary/TrainLibraryGrid";
import TrainTools from "./Components/TrainTools/TrainTools";
import NewWorkoutButton from "./Components/NewWorkoutButton/NewWorkoutButton";

const FALLBACK_WORKOUT_TYPE = "Resistance";

/**
 * Train: what to do next, then your library.
 *
 * With an active program the top is that program - its block, its week and
 * today's workout to start (2a). Without one it is your split - the sessions
 * you rotate through, as Home's fan of cards with the next one in front, and
 * what else to repeat (3a).
 * Which of the two is decided again on every visit, so starting or finishing
 * a program shows on the next one without a restart.
 */
export default function ExerciseLibraryPage() {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { user } = useAuth();
  const [programCard, setProgramCard] = useState(null);
  const [split, setSplit] = useState(null);
  // What each split session trains, by its last workout's id.
  const [splitMuscles, setSplitMuscles] = useState({});
  const [loaded, setLoaded] = useState(false);
  const [isStarting, setIsStarting] = useState(false);
  const [isRepeating, setIsRepeating] = useState(false);
  const isRepeatingRef = useRef(false);
  const [repeatTarget, setRepeatTarget] = useState(null);
  const [datePickerFor, setDatePickerFor] = useState(null);
  const [isPlanning, setIsPlanning] = useState(false);
  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [isSavingSplit, setIsSavingSplit] = useState(false);
  const loadIdRef = useRef(0);
  const renamedInEditorRef = useRef(false);

  const load = useCallback(async () => {
    const loadId = ++loadIdRef.current;
    let card = null;

    try {
      card = await programService.getActiveProgramCard(db, { date: getTodaysDate() });
    } catch (error) {
      console.error("Could not load the active program:", error);
    }

    let nextSplit = null;

    if (!card) {
      try {
        nextSplit = await splitService.getSplitCard(db, { userId: user?.id ?? null });
      } catch (error) {
        console.error("Could not load the split:", error);
        nextSplit = { source: "guess", sessions: [], chosenEntries: null, candidates: [], repeatAlso: [] };
      }
    }

    if (loadId === loadIdRef.current) {
      setProgramCard(card);
      setSplit(nextSplit);
      setLoaded(true);
    }

    const workoutIds = (nextSplit?.sessions ?? []).map((session) => session.lastWorkoutId).filter(Boolean);

    if (workoutIds.length > 0) {
      // The muscles on the cards come from the catalog, which may have to ask
      // the cloud. The cards are drawn without them meanwhile.
      weightliftingService
        .getWorkoutMuscleSummaries(db, workoutIds)
        .then((muscles) => {
          if (loadId === loadIdRef.current) {
            setSplitMuscles(muscles);
          }
        })
        .catch((error) => {
          console.warn("Could not work out the split's muscles:", error);
        });
    }
  }, [db, user?.id]);

  useFocusEffect(
    useCallback(() => {
      load();

      return () => {
        loadIdRef.current += 1;
      };
    }, [load])
  );

  const mode = programCard ? "program" : "split";

  const startToday = () => {
    const today = programCard?.today;

    if (!today || isStarting) {
      return;
    }

    setIsStarting(true);
    navigation.navigate("WorkoutPage", {
      workout_id: today.workoutId,
      workout_label: today.label,
      workout_type: today.workoutType,
      day: today.weekday,
      date: today.date,
      program_id: today.programId,
    });
    setIsStarting(false);
  };

  // `entry` is the split session it was started from, if any.
  const repeatToday = async ({ workoutId, label, workoutType, entry = null }) => {
    // The ref, not the state: a second tap can land before the state has been
    // drawn, and would make a second copy.
    if (!workoutId || isRepeating || isRepeatingRef.current) {
      return;
    }

    isRepeatingRef.current = true;
    setIsRepeating(true);

    try {
      const params = await programService.repeatWorkoutToday(db, {
        workoutId,
        label,
        workoutType: workoutType ?? FALLBACK_WORKOUT_TYPE,
        date: getTodaysDate(),
        startedFrom: STARTED_FROM.RECENT,
      });

      if (!params) {
        throw new Error("Nothing was copied");
      }

      // The card points to the copy from now on. Awaited - it only writes on
      // the phone - so the app closing right after does not lose it.
      await splitService.noteSplitSessionStarted(db, {
        userId: user?.id ?? null,
        entry,
        workoutId: params.workout_id,
        sourceWorkoutId: workoutId,
      });

      setRepeatTarget(null);
      navigation.navigate("WorkoutPage", params);
    } catch (error) {
      console.error("Could not repeat the workout:", error);
      Alert.alert(t("calendar.library.startFailedTitle"), t("calendar.library.startFailedMessage"));
    } finally {
      isRepeatingRef.current = false;
      setIsRepeating(false);
    }
  };

  const planInProgram = async (target) => {
    if (!repeatTarget || isRepeating) {
      return;
    }

    setIsRepeating(true);

    try {
      const copiedWorkoutId = await programService.copyWorkoutToProgramDay(db, {
        workoutId: repeatTarget.workout_id,
        dayId: target.dayId,
        date: target.date,
        startedFrom: STARTED_FROM.RECENT,
      });

      if (!copiedWorkoutId) {
        throw new Error("Nothing was planned");
      }

      const name =
        workoutDisplayName(repeatTarget.label, t, repeatTarget.workout_type) ??
        repeatTarget.label;

      setRepeatTarget(null);
      Alert.alert(
        t("calendar.library.plannedTitle"),
        t("calendar.library.plannedMessage", {
          name,
          day: target.weekday ? programService.getWeekdayName(target.weekday, t) : t("calendar.library.theDay"),
        })
      );
      load();
    } catch (error) {
      console.error("Could not plan the workout:", error);
      Alert.alert(t("train.plan.failedTitle"), t("train.plan.failedMessage"));
    } finally {
      setIsRepeating(false);
    }
  };

  const planOnDate = async (date) => {
    const workout = datePickerFor;

    if (!workout || isPlanning) {
      return;
    }

    setIsPlanning(true);

    try {
      const copied = await programService.copyWorkoutToStandaloneDate(db, {
        workoutId: workout.workout_id,
        date,
        startedFrom: STARTED_FROM.RECENT,
      });

      if (!copied) {
        throw new Error("Nothing was planned");
      }

      setDatePickerFor(null);
      Alert.alert(
        t("train.plan.plannedTitle"),
        t("train.plan.plannedMessage", {
          name: workoutDisplayName(workout.label, t, workout.workout_type) ?? workout.label,
          date: formatDate(date, { weekday: "long", day: "numeric", month: "long" }),
        })
      );
      load();
    } catch (error) {
      console.error("Could not plan the workout on a date:", error);
      Alert.alert(t("train.plan.failedTitle"), t("train.plan.failedMessage"));
    } finally {
      setIsPlanning(false);
    }
  };

  const saveSplit = async (entries) => {
    if (!user?.id || isSavingSplit) {
      return;
    }

    setIsSavingSplit(true);

    try {
      await splitService.saveChosenSplit({ userId: user.id, entries });
      renamedInEditorRef.current = false;
      setIsEditorOpen(false);
      load();
    } catch (error) {
      console.error("Could not save the split:", error);
      Alert.alert(t("train.editor.title"), t("train.editor.saveFailed"));
    } finally {
      setIsSavingSplit(false);
    }
  };

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <PageScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <ThemedTitle type="pageTitle" style={styles.title}>
          {t("train.title")}
        </ThemedTitle>

        <NewWorkoutButton onPress={() => navigation.navigate("NewWorkoutPage")} />

        {!loaded ? (
          <ThemedStateBlock style={styles.loading} />
        ) : programCard ? (
          <ActiveProgramCard
            card={programCard}
            isStarting={isStarting}
            onOpen={() =>
              navigation.navigate("ProgramOverviewPage", {
                program_id: programCard.programId,
                program_name: programCard.programName,
                start_date: programCard.programStartDate,
              })
            }
            onStart={startToday}
          />
        ) : (
          <SplitCard
            split={split}
            muscles={splitMuscles}
            isRepeating={isRepeating}
            onEdit={() => setIsEditorOpen(true)}
            onRepeat={(session) =>
              repeatToday({
                workoutId: session.lastWorkoutId,
                label: session.name,
                workoutType: session.workoutType,
                entry: session.entry ?? null,
              })
            }
          />
        )}

        <View style={styles.library}>
          <ThemedText style={styles.sectionEyebrow} setColor={theme.quietText}>
            {t("train.yourLibrary")}
          </ThemedText>
          <TrainCalendarBlock mode={mode} />
          {/* Below the calendar, not under the split card: the split already
              offers its next workout, and these are the ones to fall back on. */}
          {loaded && !programCard ? (
            <RepeatAlso
              items={split?.repeatAlso ?? []}
              onPress={(item) =>
                setRepeatTarget({
                  workout_id: item.workoutId,
                  label: item.name,
                  workout_type: item.workoutType ?? FALLBACK_WORKOUT_TYPE,
                })
              }
            />
          ) : null}
          <TrainLibraryGrid />
          <TrainTools />
        </View>
      </PageScrollView>

      <RepeatWorkoutSheet
        visible={Boolean(repeatTarget)}
        workout={repeatTarget}
        isWorking={isRepeating}
        onClose={() => setRepeatTarget(null)}
        onStart={() =>
          repeatToday({
            workoutId: repeatTarget?.workout_id,
            label: repeatTarget?.label,
            workoutType: repeatTarget?.workout_type,
          })
        }
        onPlan={planInProgram}
        onPlanOnDate={() => {
          const workout = repeatTarget;

          setRepeatTarget(null);
          setDatePickerFor(workout);
        }}
      />

      <ThemedDateWheelPicker
        visible={Boolean(datePickerFor)}
        value={new Date()}
        title={t("train.plan.pickDate")}
        isConfirming={isPlanning}
        onClose={() => setDatePickerFor(null)}
        onConfirm={planOnDate}
      />

      <SplitEditorSheet
        visible={isEditorOpen}
        candidates={split?.candidates ?? []}
        chosenEntries={split?.chosenEntries ?? null}
        isSaving={isSavingSplit}
        onClose={() => {
          setIsEditorOpen(false);

          // A workout renamed in the editor's calendar changes what the card
          // and "Repeat also" show. Not reloaded while the sheet is open: a
          // new split would reset what is being picked.
          if (renamedInEditorRef.current) {
            renamedInEditorRef.current = false;
            load();
          }
        }}
        onRenamed={() => {
          renamedInEditorRef.current = true;
        }}
        onSave={saveSplit}
      />

      <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
    </ThemedView>
  );
}
