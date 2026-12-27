import { TouchableOpacity, View, useColorScheme } from "react-native";
import Feather from "@expo/vector-icons/Feather";
import { useTranslation } from "@localization";

import styles from "./WorkoutSummaryCardStyle";
import PostHeaderGlow from "./PostHeaderGlow";
import ProgressionBar from "./ProgressionBar";
import TreadmillSummaryBody from "./TreadmillSummaryBody";
import WalkSummaryBody from "./WalkSummaryBody";
import TreadmillIcon from "../../../../Resources/Icons/WorkoutLabels/Treadmil";
import WalkIcon from "../../../../Resources/Icons/WorkoutLabels/Walk";
import Checkmark from "../../../../Resources/Icons/UI-icons/Checkmark";
import Star from "../../../../Resources/Icons/UI-icons/Star";
import ThreeDots from "../../../../Resources/Icons/UI-icons/ThreeDots";
import MapPin from "../../../../Resources/Icons/UI-icons/MapPin";
import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import { formatRelativeDay, formatTimeAgo } from "../../../../Utils/dateUtils";
import { ThemedText, UserAvatar } from "../../../../Resources/ThemedComponents";
import { workoutDisplayName, workoutTypeLabel } from "@utils/workoutTypeLabel";

// No tokens for these two: the gold bar gradient is specific to this card.
const GOLD_BAR_FROM = "#C98F2C";
const GOLD_BAR_TO = "#F0C868";

/** 81 min reads as "1 hour 21 min", not "81 min". */
function buildDurationParts(durationSeconds, t) {
  const numericValue = Number(durationSeconds);
  const minutesUnit = t("home.summary.minutesUnit");

  if (!Number.isFinite(numericValue) || numericValue <= 0) {
    return [{ value: "0", unit: minutesUnit }];
  }

  const totalMinutes = Math.max(1, Math.round(numericValue / 60));

  if (totalMinutes < 60) {
    return [{ value: `${totalMinutes}`, unit: minutesUnit }];
  }

  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const parts = [
    { value: `${hours}`, unit: t("home.summary.hoursUnit", { count: hours }) },
  ];

  if (minutes > 0) {
    parts.push({ value: `${minutes}`, unit: minutesUnit });
  }

  return parts;
}

function normalizeNumber(value) {
  const numericValue = Number(value);

  return Number.isFinite(numericValue) ? numericValue : null;
}

function getPersonalRecordExerciseNames(records) {
  if (!Array.isArray(records)) {
    return new Set();
  }

  return new Set(
    records
      .map((record) => record?.exerciseName ?? record?.exercise_name)
      .filter(Boolean)
      .map((name) => String(name).trim().toLowerCase()),
  );
}

function normalizeTopSet(record, personalRecordExerciseNames, t) {
  const exercise = String(
    record?.exerciseName ?? record?.exercise_name ?? record?.exercise ?? "",
  ).trim();
  const weight = normalizeNumber(record?.weight);
  // Posts created before the baseline shipped carry no previousBest field at
  // all. That differs from an explicit null (genuinely no history), so their
  // bars are skipped rather than drawn full.
  const hasBaseline =
    record !== null &&
    typeof record === "object" &&
    ("previousBest" in record || "previous_best" in record);
  const previousBest = normalizeNumber(
    record?.previousBest ?? record?.previous_best,
  );
  const flaggedRecord = Boolean(
    record?.personalRecord ?? record?.personal_record,
  );
  const isRecord =
    flaggedRecord ||
    personalRecordExerciseNames.has(exercise.toLowerCase()) ||
    (hasBaseline &&
      weight !== null &&
      (previousBest === null || weight >= previousBest));

  const knownRatio =
    weight !== null && previousBest !== null && previousBest > 0
      ? weight / previousBest
      : null;

  const weightDisplay =
    record?.weightDisplay ??
    (weight !== null ? `${weight} ${record?.unit ?? t("common.kg")}` : "");

  return {
    exercise,
    // "pr. side" in the reader's language when the lift was written per side
    // (4d). A post from before that says nothing, and reads as it always did.
    weightDisplay:
      weightDisplay && record?.weightMode === "per_side"
        ? `${weightDisplay} ${t("workout.weightMode.suffix")}`
        : weightDisplay,
    reps: normalizeNumber(record?.reps),
    weight,
    hasBaseline,
    // A record with no earlier lift to measure against fills the whole track.
    // Without a baseline and without a record there is nothing honest to draw,
    // so the track stays empty rather than showing an invented ratio.
    ratio: knownRatio ?? (isRecord ? 1 : null),
    isRecord,
  };
}

export default function WorkoutSummaryCard({
  post,
  onToggleLike,
  onOpenOptions,
  onOpenComments,
  onShare,
  onPost,
  onManage,
  // The author's picture and name open their profile when this is given.
  onOpenAuthor,
  isLikeBusy = false,
  isPostBusy = false,
  showPostedState = false,
  showFooter = true,
}) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  if (!post) {
    return null;
  }

  const payload = post?.payload ?? {};
  const personalRecordExerciseNames = getPersonalRecordExerciseNames(
    payload.personalRecords,
  );
  const topSets = Array.isArray(payload.topSets)
    ? payload.topSets
        .map((record) => normalizeTopSet(record, personalRecordExerciseNames, t))
        .filter((record) => record.exercise)
    : [];
  const prCount = topSets.filter((record) => record.isRecord).length;

  const authorName = post?.author?.displayName ?? t("home.summary.defaultAuthor");
  // A post says when it went out. A workout not posted yet - on "Your posts" -
  // has no such moment, so it says which day it was done instead. A post
  // still on its way to the server has neither, and is "Just now".
  const createdAtLabel = post?.createdAt
    ? formatTimeAgo(post.createdAt)
    : post?.performedAt
      ? formatRelativeDay(post.performedAt)
      : formatTimeAgo(null);
  const postTitle = String(post?.title ?? "").trim();
  const workoutType = String(post?.workoutType ?? "").trim();
  const note = String(post?.body ?? "").trim();
  const showTitle =
    postTitle.length > 0 &&
    postTitle.toLowerCase() !== workoutType.toLowerCase();
  const durationParts = buildDurationParts(payload.durationSeconds, t);
  const setsCount = Number(payload.setsCount) || 0;
  const exerciseCount = Number(payload.exerciseCount) || 0;

  // A walk post is the same card in green where a strength post is orange: the
  // avatar ring, the glow, the type label and the note rule. The like and the
  // "Post" button stay in the accent, so nothing else changes colour. A
  // treadmill run is the same again in the treadmill's own colour.
  const isWalk = workoutType.toLowerCase() === "walk";
  const isTreadmill = workoutType.toLowerCase() === "treadmill";
  const accent = theme.primary;
  const tone = isWalk
    ? theme.secondary ?? accent
    : isTreadmill
      ? theme.workoutTreadmill ?? accent
      : accent;
  const gold = theme.planned;
  const titleColor = theme.title;
  const bodyText = theme.textStrong ?? titleColor;
  const noteColor = theme.text ?? titleColor;
  const quietText = theme.quietText ?? theme.iconColor;
  const surface = theme.cardBackground ?? theme.background;
  const cardBorder = theme.cardBorder ?? theme.hairline;
  const divider = withAlpha(titleColor, 0.06);
  const barTrack = withAlpha(titleColor, colorScheme === "dark" ? 0.055 : 0.07);
  const glowColor = prCount > 0 ? gold : tone;
  const likeColor = post?.isLiked ? accent : quietText;
  // The picture and the lines beside it are one target, so a thumb aimed at
  // the name does not have to find a 15 pt line of text.
  const canOpenAuthor = Boolean(onOpenAuthor) && Boolean(post?.author?.id);
  const AuthorArea = canOpenAuthor ? TouchableOpacity : View;
  const authorAreaProps = canOpenAuthor
    ? {
        activeOpacity: 0.75,
        accessibilityRole: "button",
        accessibilityHint: t("publicProfile.opensProfile"),
        onPress: () => onOpenAuthor(post),
      }
    : {};

  return (
    <View style={styles.cardWrapper}>
      <View
        style={[
          styles.card,
          { backgroundColor: surface, borderColor: cardBorder },
        ]}
      >
        <PostHeaderGlow
          color={glowColor}
          starColor={prCount > 0 ? gold : null}
          centerOpacity={colorScheme === "dark" ? 0.38 : 0.22}
          starOpacity={colorScheme === "dark" ? 0.13 : 0.1}
        />

        <View style={styles.header}>
          <View style={styles.headerRow}>
            <AuthorArea style={styles.authorArea} {...authorAreaProps}>
              <UserAvatar
                uri={post.author?.avatarUrl}
                size={42}
                iconSize={21}
                iconColor={tone}
                borderColor={tone}
                borderWidth={2}
              />

              <View style={styles.headerCopy}>
                <ThemedText
                  style={styles.authorName}
                  setColor={titleColor}
                  numberOfLines={1}
                >
                  {authorName}
                </ThemedText>

                <View style={styles.metaRow}>
                  {createdAtLabel ? (
                    <ThemedText style={styles.metaText} setColor={quietText}>
                      {createdAtLabel}
                    </ThemedText>
                  ) : null}

                  {workoutType ? (
                    <>
                      {createdAtLabel ? (
                        <View
                          style={[styles.metaDot, { backgroundColor: quietText }]}
                        />
                      ) : null}
                      {isWalk ? (
                        <WalkIcon width={13} height={13} primaryColor={tone} />
                      ) : null}
                      {/* Without a fill of its own: the icon paints a square
                          of card colour, which would cut into the glow. */}
                      {isTreadmill ? (
                        <TreadmillIcon
                          width={13}
                          height={13}
                          primaryColor={tone}
                          backgroundColor="transparent"
                        />
                      ) : null}
                      {/* Stored, and posted, as the English id. */}
                      <ThemedText style={styles.workoutType} setColor={tone}>
                        {workoutTypeLabel(workoutType, t)}
                      </ThemedText>
                    </>
                  ) : null}
                </View>

                {/* Where the workout was done, when it was matched to a centre. */}
                {post?.gym?.shortName ? (
                  <View style={styles.gymRow}>
                    <MapPin width={11} height={11} color={quietText} thickness={2.4} />
                    <ThemedText style={styles.gymText} setColor={quietText} numberOfLines={1}>
                      {post.gym.shortName}
                    </ThemedText>
                  </View>
                ) : null}
              </View>
            </AuthorArea>

            {onOpenOptions ? (
              <TouchableOpacity
                style={styles.optionsButton}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t("home.summary.postOptions")}
                onPress={() => onOpenOptions(post)}
              >
                <ThreeDots width={18} height={18} color={quietText} />
              </TouchableOpacity>
            ) : null}
          </View>

          {showTitle || prCount > 0 ? (
            <View style={styles.titleRow}>
              {showTitle ? (
                <ThemedText
                  style={styles.title}
                  setColor={titleColor}
                  numberOfLines={1}
                >
                  {workoutDisplayName(postTitle, t, workoutType) ?? postTitle}
                </ThemedText>
              ) : null}

              {prCount > 0 ? (
                <View
                  style={[
                    styles.prBadge,
                    {
                      backgroundColor: withAlpha(gold, 0.16),
                      borderColor: withAlpha(gold, 0.4),
                    },
                  ]}
                >
                  <Star width={11} height={11} color={gold} roundness={1} />
                  <ThemedText style={styles.prBadgeText} setColor={gold}>
                    {t("home.summary.prCount", { count: prCount })}
                  </ThemedText>
                </View>
              ) : null}
            </View>
          ) : null}

          {note ? (
            <View style={styles.noteRow}>
              <View
                style={[
                  styles.noteRule,
                  { backgroundColor: withAlpha(tone, 0.45) },
                ]}
              />
              <ThemedText style={styles.noteText} setColor={noteColor}>
                {note}
              </ThemedText>
            </View>
          ) : null}

          {/* Sets across exercises is a strength workout's line. A walk and a
              treadmill run say their own numbers in the body below. */}
          {isWalk || isTreadmill ? null : (
          <View style={styles.statsRow}>
            <View style={styles.statsGroup}>
              {durationParts.map((part) => (
                <View key={part.unit} style={styles.statsGroup}>
                  <ThemedText
                    style={styles.durationValue}
                    setColor={titleColor}
                  >
                    {part.value}
                  </ThemedText>
                  <ThemedText style={styles.statsUnit} setColor={quietText}>
                    {part.unit}
                  </ThemedText>
                </View>
              ))}
            </View>

            <View style={styles.statsSpacer} />

            <View style={styles.statsGroup}>
              <ThemedText style={styles.volumeValue} setColor={noteColor}>
                {setsCount}
              </ThemedText>
              <ThemedText style={styles.statsUnit} setColor={quietText}>
                {t("home.summary.setsAcross")}
              </ThemedText>
              <ThemedText style={styles.volumeValue} setColor={noteColor}>
                {exerciseCount}
              </ThemedText>
              <ThemedText style={styles.statsUnit} setColor={quietText}>
                {t("home.summary.exercisesUnit", { count: exerciseCount })}
              </ThemedText>
            </View>
          </View>
          )}
        </View>

        {isWalk ? (
          <WalkSummaryBody
            payload={payload}
            authorName={authorName}
            theme={theme}
            green={tone}
            divider={divider}
          />
        ) : null}

        {isTreadmill ? (
          <TreadmillSummaryBody
            payload={payload}
            authorName={authorName}
            theme={theme}
            tone={tone}
            divider={divider}
          />
        ) : null}

        <View style={[styles.divider, { backgroundColor: divider }]} />

        {topSets.length > 0 ? (
          <>
            <View style={styles.topSetsHeader}>
              <View style={styles.starColumn} />
              <ThemedText style={styles.topSetsLabel} setColor={quietText}>
                {t("home.summary.topSets")}
              </ThemedText>
              <ThemedText
                style={styles.topSetsCompareLabel}
                setColor={withAlpha(quietText, 0.8)}
              >
                {t("home.summary.vsPersonalBest")}
              </ThemedText>
            </View>

            <View style={styles.topSetsList}>
              {topSets.map((record, index) => (
                <View key={`${record.exercise}-${index}`}>
                  <View style={styles.topSetRow}>
                    <View style={styles.starColumn}>
                      {record.isRecord ? (
                        <Star
                          width={11}
                          height={11}
                          color={gold}
                          roundness={1}
                        />
                      ) : null}
                    </View>

                    <ThemedText
                      style={[
                        styles.topSetName,
                        { fontWeight: record.isRecord ? "800" : "700" },
                      ]}
                      setColor={record.isRecord ? titleColor : bodyText}
                      numberOfLines={1}
                    >
                      {record.exercise}
                    </ThemedText>

                    {record.reps !== null ? (
                      <ThemedText
                        style={styles.topSetReps}
                        setColor={quietText}
                      >
                        {t("common.reps", { count: record.reps })}
                      </ThemedText>
                    ) : null}

                    <ThemedText
                      style={styles.topSetWeight}
                      setColor={record.isRecord ? gold : titleColor}
                    >
                      {record.weightDisplay}
                    </ThemedText>
                  </View>

                  <View style={styles.topSetBarSlot}>
                    <ProgressionBar
                      ratio={record.ratio}
                      isRecord={record.isRecord}
                      index={index}
                      trackColor={barTrack}
                      accentColor={accent}
                      goldFrom={GOLD_BAR_FROM}
                      goldTo={GOLD_BAR_TO}
                    />
                  </View>
                </View>
              ))}
            </View>

            <View style={[styles.divider, { backgroundColor: divider }]} />
          </>
        ) : null}

        {showFooter ? (
          <View style={styles.footerRow}>
            <TouchableOpacity
              style={styles.footerAction}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={
                post.isLiked ? t("home.summary.unlikePost") : t("home.summary.likePost")
              }
              disabled={isLikeBusy}
              onPress={() => onToggleLike?.(post)}
            >
              <Feather name="heart" size={19} color={likeColor} />
              <ThemedText style={styles.footerText} setColor={likeColor}>
                {post.likeCount ?? 0}
              </ThemedText>
            </TouchableOpacity>

            {onOpenComments ? (
              <TouchableOpacity
                style={styles.footerAction}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t("home.summary.comments")}
                onPress={() => onOpenComments(post)}
              >
                <Feather name="message-circle" size={19} color={quietText} />
                <ThemedText style={styles.footerText} setColor={quietText}>
                  {post.commentCount ?? 0}
                </ThemedText>
              </TouchableOpacity>
            ) : null}

            <View style={styles.footerSpacer} />

            {onShare ? (
              <TouchableOpacity
                style={styles.footerAction}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel={t("home.summary.sharePost")}
                onPress={() => onShare(post)}
              >
                <Feather name="share-2" size={19} color={quietText} />
              </TouchableOpacity>
            ) : null}
          </View>
        ) : null}
      </View>

      {showPostedState ? (
        <View
          style={[
            styles.postedStrip,
            {
              backgroundColor: theme.uiBackground ?? surface,
              borderColor: cardBorder,
            },
          ]}
        >
          <View
            pointerEvents="none"
            style={[
              styles.postedStripBridge,
              { backgroundColor: withAlpha(quietText, 0.45) },
            ]}
          />

          <View
            style={[
              styles.postedBadge,
              {
                backgroundColor: withAlpha(
                  post.isPosted ? theme.secondary : quietText,
                  0.14,
                ),
                borderColor: withAlpha(
                  post.isPosted ? theme.secondary : quietText,
                  0.4,
                ),
              },
            ]}
          >
            {post.isPosted ? (
              <Checkmark
                width={11}
                height={11}
                color={theme.secondary}
                thickness={3}
              />
            ) : null}
            <ThemedText
              style={styles.postedBadgeText}
              setColor={post.isPosted ? theme.secondary : quietText}
            >
              {post.isPosted == null
                ? t("home.summary.statusUnavailable")
                : post.isPosted
                  ? t("home.summary.posted")
                  : t("home.summary.notPosted")}
            </ThemedText>
          </View>

          <View style={styles.footerSpacer} />

          {post.isPosted === false && onPost ? (
            <TouchableOpacity
              activeOpacity={0.84}
              accessibilityRole="button"
              accessibilityLabel={t("home.summary.postThisWorkout")}
              disabled={isPostBusy}
              onPress={() => onPost(post)}
              style={[
                styles.postAction,
                {
                  backgroundColor: withAlpha(accent, 0.12),
                  borderColor: withAlpha(accent, 0.5),
                  opacity: isPostBusy ? 0.6 : 1,
                },
              ]}
            >
              <ThemedText style={styles.postActionText} setColor={accent}>
                {isPostBusy ? t("home.summary.posting") : t("home.summary.post")}
              </ThemedText>
            </TouchableOpacity>
          ) : null}

          {onManage ? (
            <TouchableOpacity
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={t("home.summary.postOptions")}
              hitSlop={10}
              onPress={() => onManage(post)}
              style={[styles.manageButton, { borderColor: cardBorder }]}
            >
              <ThreeDots width={17} height={17} color={quietText} />
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
