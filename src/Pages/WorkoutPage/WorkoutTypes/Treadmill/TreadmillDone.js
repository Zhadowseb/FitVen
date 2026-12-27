import { useEffect, useRef, useState } from "react";
import { Pressable, Text, View, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { useAuth } from "@contexts/AuthContext";
import { socialPostService, treadmillPostService, workoutService } from "@services";
import { goHome } from "@utils/goHome";
import { subscribeWorkoutPost } from "@utils/workoutPostEvents";
import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import { ThemedConfirmModal, ThemedText, ThemedTextInput } from "../../../../Resources/ThemedComponents";
import ArrowLeft from "../../../../Resources/Icons/UI-icons/ArrowLeft";
import Checkmark from "../../../../Resources/Icons/UI-icons/Checkmark";
import ThreeDots from "../../../../Resources/Icons/UI-icons/ThreeDots";
import { formatClock, formatKm } from "../../../../Utils/treadmillPlan";
import styles from "./TreadmillStyle";

// A finished treadmill run: the intervals run, the time on the workout's
// clock, and about how far - the distance of the steps that were done, since
// the phone cannot see the belt.
//
// It can go in the feed (Utils/treadmillPost.js, the card's
// TreadmillSummaryBody). As after a walk, that is asked straight after the
// run, and "Share in the feed" stays here for later - unless the person has
// turned workout posts off, is signed out, or this phone has no steps of the
// run to post. The post goes on in the background and Home shows how it is
// getting on, with a way to try again if it fails.
export default function TreadmillDone({
  workoutId,
  timeline,
  clock,
  title,
  justFinished = false,
  onOpenOptions,
}) {
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t, language } = useTranslation();
  const { user } = useAuth();
  const [canShare, setCanShare] = useState(false);
  const [postConfirmVisible, setPostConfirmVisible] = useState(false);
  const [postNote, setPostNote] = useState("");
  const [postStatus, setPostStatus] = useState(null);
  const offeredRef = useRef(false);
  const separator = language === "en" ? "." : ",";
  const done = timeline.filter((step) => step.done);
  const intervals = done.filter((step) => step.kind === "interval").length;
  // The rests count, as they do in the plan's total: the belt keeps moving.
  const distanceKm = done.reduce((sum, step) => sum + (step.actualKm ?? step.distanceKm), 0);
  const summary = t("treadmill.finish.summary", {
    count: intervals,
    time: formatClock(clock.bankedSeconds),
    distance: formatKm(distanceKm, separator),
  });
  // The screen comes up a moment before the workout is written as finished;
  // a post asked for before then would be refused.
  const isFinished = Boolean(clock.done);
  const userId = user?.id ?? null;
  const isPosting =
    postStatus?.state === "posting" && Number(postStatus.workoutId) === Number(workoutId);

  useEffect(() => subscribeWorkoutPost(setPostStatus), []);

  useEffect(() => {
    if (!isFinished || !userId || workoutId == null) {
      setCanShare(false);
      return undefined;
    }

    let active = true;

    (async () => {
      try {
        const postMode = await socialPostService.getWorkoutSummaryPostMode({ user: { id: userId } });

        if (postMode === socialPostService.WORKOUT_SUMMARY_POST_MODES.OFF) {
          if (active) setCanShare(false);
          return;
        }

        const offer = await treadmillPostService.getTreadmillPostOffer(db, workoutId);

        if (!active) {
          return;
        }

        setCanShare(offer.canPost);

        if (offer.canPost && justFinished && !offeredRef.current) {
          offeredRef.current = true;
          setPostNote("");
          setPostConfirmVisible(true);
        }
      } catch (error) {
        console.error("Could not read the treadmill post setting:", error);

        if (active) setCanShare(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [db, isFinished, justFinished, userId, workoutId]);

  const openPostOffer = () => {
    setPostNote("");
    setPostConfirmVisible(true);
  };

  // Not awaited: the post waits in the sync queue behind the upload that
  // finishing started. An empty note is no note, so sharing again later
  // keeps the one already on the post.
  const postRun = () => {
    workoutService.postWorkoutSummaryInBackground(db, {
      workoutId,
      note: postNote.trim() ? postNote : null,
    });
    setPostConfirmVisible(false);
    goHome(navigation);
  };

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("treadmill.plan.back")}
          hitSlop={10}
          onPress={() => navigation.goBack()}
          style={styles.headerButton}
        >
          <ArrowLeft color={theme.primaryText} />
        </Pressable>
        <View style={styles.headerTitleGroup}>
          <ThemedText style={styles.headerEyebrow} setColor={theme.quietText} numberOfLines={1}>
            {t("treadmill.plan.eyebrow")}
          </ThemedText>
          <ThemedText style={styles.headerTitle} setColor={theme.title} numberOfLines={1}>
            {title ?? t("treadmill.plan.title")}
          </ThemedText>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("treadmill.plan.options")}
          hitSlop={10}
          onPress={onOpenOptions}
          style={styles.headerButton}
        >
          <ThreeDots width={20} height={20} />
        </Pressable>
      </View>

      <View style={styles.doneContent}>
        <View
          style={[
            styles.doneBadge,
            { borderColor: theme.workoutTreadmill, backgroundColor: withAlpha(theme.workoutTreadmill, 0.12) },
          ]}
        >
          <Checkmark width={40} height={40} color={theme.workoutTreadmill} thickness={2.6} />
        </View>
        <ThemedText style={styles.doneTitle} setColor={theme.title} accessibilityRole="header">
          {t("treadmill.finish.title")}
        </ThemedText>
        <ThemedText style={styles.doneSummary} setColor={theme.quietText}>
          {summary}
        </ThemedText>

        {canShare ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: isPosting, busy: isPosting }}
            disabled={isPosting}
            onPress={openPostOffer}
            style={({ pressed }) => [
              styles.startButton,
              styles.outlineButton,
              styles.doneButtonWide,
              { borderColor: theme.primary, opacity: isPosting ? 0.6 : pressed ? 0.7 : 1 },
            ]}
          >
            <Text style={[styles.startLabel, { color: theme.primaryText }]}>
              {isPosting ? t("treadmillPost.offer.posting") : t("treadmillPost.offer.share")}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => navigation.navigate("ExerciseLibraryPage")}
          style={({ pressed }) => [
            styles.startButton,
            styles.doneButtonWide,
            canShare ? styles.doneButtonNext : null,
            { backgroundColor: theme.primary, opacity: pressed ? 0.85 : 1 },
          ]}
        >
          <Text style={[styles.startLabel, { color: theme.textInverted }]}>{t("treadmill.finish.back")}</Text>
        </Pressable>
      </View>

      <ThemedConfirmModal
        visible={postConfirmVisible}
        title={t("treadmillPost.offer.title")}
        message={t("treadmillPost.offer.message", { summary })}
        confirmLabel={t("treadmillPost.offer.confirm")}
        cancelLabel={t("treadmillPost.offer.keepPrivate")}
        tone="positive"
        onConfirm={postRun}
        onClose={() => setPostConfirmVisible(false)}
      >
        <ThemedTextInput
          value={postNote}
          onChangeText={setPostNote}
          placeholder={t("treadmillPost.offer.notePlaceholder")}
          multiline
          inputStyle={styles.postNoteInput}
        />
      </ThemedConfirmModal>
    </View>
  );
}
