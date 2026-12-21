import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  TouchableOpacity,
  View,
  useColorScheme,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import styles from './FeedPageStyle';
import WorkoutSummaryCard from './Components/WorkoutSummaryCard/WorkoutSummaryCard';
import FeedSkeleton from './Components/FeedSkeleton/FeedSkeleton';
import EditPostNoteSheet from "../../Resources/Components/EditPostNoteSheet";
import { Colors, withAlpha } from "../../Resources/GlobalStyling/colors";
import Delete from "../../Resources/Icons/UI-icons/Delete";
import EditSocialPost from "../../Resources/Icons/UI-icons/EditSocialPost";
import Flag from "../../Resources/Icons/UI-icons/Flag";
import { socialPostService, socialService } from "../../Services";
import { requestOpenQuickWorkoutMenu } from "../../Utils/quickWorkoutMenuEvents";
import { getWorkoutPostStatus, subscribeWorkoutPost } from "@utils/workoutPostEvents";
import { workoutDisplayName } from "@utils/workoutTypeLabel";
import { recallFeed, rememberFeed } from "@utils/feedMemory";

import {
  ThemedBottomSheet,
  ThemedConfirmModal,
  ThemedText,
  ThemedTextInput,
  ThemedView,
} from "../../Resources/ThemedComponents";
import { useAuth } from '../../Contexts/AuthContext';

const WORKOUT_SUMMARY_FEED_PAGE_SIZE = 6;

function getWorkoutSummaryDisplayTitle(post, t) {
  const title = String(post?.title ?? "").trim();
  const workoutType = String(post?.workoutType ?? "").trim();

  if (!title || title.toLowerCase() === workoutType.toLowerCase()) {
    return t("home.summary.workoutSummary");
  }

  // An auto-named workout's title can be another type id ("Upperbody").
  return workoutDisplayName(title, t, workoutType) ?? title;
}

export default function FeedPage() {
  const { t } = useTranslation();
  const db = useSQLiteContext();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const primaryTextColor = theme.primaryText ?? theme.primary;
  const navigation = useNavigation();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  // A token refresh hands the screen a new user object for the same person,
  // about once an hour, and the feed used to load again from scratch each
  // time. Read through this, the loader depends on who is signed in instead.
  const userRef = useRef(user);
  userRef.current = user;
  // The tab is mounted from nothing on every visit. It starts from the page it
  // showed last (Utils/feedMemory.js), and the focus load below replaces it.
  const [rememberedPosts] = useState(() => recallFeed(userId));
  const [workoutSummaryPosts, setWorkoutSummaryPosts] = useState(
    () => rememberedPosts ?? []
  );
  const [hasLoadedWorkoutSummaryFeed, setHasLoadedWorkoutSummaryFeed] =
    useState(() => rememberedPosts !== null);
  const [workoutSummaryFeedFailed, setWorkoutSummaryFeedFailed] =
    useState(false);
  // For the empty feed's card: true when the viewer follows nobody. Null until
  // the feed has come back empty and that has been asked.
  const [followsNobody, setFollowsNobody] = useState(null);
  // Counts the refreshes that loaded, so an empty feed asks about follows
  // again after each one - you may have followed somebody since.
  const [feedLoadCount, setFeedLoadCount] = useState(0);
  const [isRefreshingFeed, setIsRefreshingFeed] = useState(false);
  const [workoutSummaryLoadingMore, setWorkoutSummaryLoadingMore] =
    useState(false);
  const [updatingLikePostId, setUpdatingLikePostId] = useState(null);
  const [editingPostNote, setEditingPostNote] = useState(null);
  const [selectedWorkoutSummaryPost, setSelectedWorkoutSummaryPost] =
    useState(null);
  const [deletingPostId, setDeletingPostId] = useState(null);
  const [reportingPost, setReportingPost] = useState(null);
  // Held while the options sheet is on its way out. Opening the dialog in the
  // same render that closes the sheet puts two native modals up at once, and
  // iOS drops the second without an error.
  const [postPendingReport, setPostPendingReport] = useState(null);
  const [reportReason, setReportReason] = useState(null);
  const [reportNote, setReportNote] = useState("");
  const [isReportWorking, setIsReportWorking] = useState(false);
  const workoutSummaryFeedOffsetRef = useRef(0);
  const workoutSummaryFeedHasMoreRef = useRef(true);
  const workoutSummaryFeedLoadingRef = useRef(false);
  const workoutSummaryFeedPendingResetRef = useRef(false);
  // True while the list on screen is a page that loaded (and what was done to
  // it since), so it is worth remembering. False from the start of a refresh
  // until it succeeds: a refresh that fails is not remembered.
  const feedTrustedRef = useRef(false);

  const resetWorkoutSummaryFeed = useCallback(() => {
    workoutSummaryFeedOffsetRef.current = 0;
    workoutSummaryFeedHasMoreRef.current = true;
    workoutSummaryFeedLoadingRef.current = false;
    workoutSummaryFeedPendingResetRef.current = false;
    setWorkoutSummaryPosts([]);
    setWorkoutSummaryLoadingMore(false);
    setWorkoutSummaryFeedFailed(false);
  }, []);

  const loadWorkoutSummaryFeed = useCallback(async ({ reset = false } = {}) => {
    const currentUser = userRef.current;

    if (!currentUser?.id) {
      resetWorkoutSummaryFeed();
      return;
    }

    // A refresh asked for while a page is still loading used to be dropped on
    // the floor. Remember it and run it once the in-flight load lets go.
    if (workoutSummaryFeedLoadingRef.current) {
      if (reset) {
        workoutSummaryFeedPendingResetRef.current = true;
      }

      return;
    }

    if (!reset && !workoutSummaryFeedHasMoreRef.current) {
      return;
    }

    const offset = reset ? 0 : workoutSummaryFeedOffsetRef.current;
    workoutSummaryFeedLoadingRef.current = true;

    if (reset) {
      feedTrustedRef.current = false;
    }

    setWorkoutSummaryLoadingMore(!reset);

    try {
      const fetchedPosts = await socialPostService.getWorkoutSummaryFeed({
        user: currentUser,
        limit: WORKOUT_SUMMARY_FEED_PAGE_SIZE,
        offset,
      });
      // Posts stored without a progression baseline get one from the local
      // history, so their bars draw without waiting for the cloud repair.
      const posts = await socialPostService.attachLocalTopSetBaselines(
        db,
        fetchedPosts
      );

      const hasMore = posts.length === WORKOUT_SUMMARY_FEED_PAGE_SIZE;

      if (reset) {
        feedTrustedRef.current = true;
        setFeedLoadCount((count) => count + 1);
      }

      setWorkoutSummaryPosts((currentPosts) => {
        if (reset) {
          return posts;
        }

        const existingPostIds = new Set(
          currentPosts.map((currentPost) => currentPost.id)
        );
        const nextPosts = posts.filter(
          (post) => !existingPostIds.has(post.id)
        );

        return [...currentPosts, ...nextPosts];
      });

      workoutSummaryFeedOffsetRef.current = offset + posts.length;
      workoutSummaryFeedHasMoreRef.current = hasMore;
      setWorkoutSummaryFeedFailed(false);
    } catch (error) {
      console.error("Could not load workout summary feed:", error);
      // A refresh that fails keeps the posts already on screen and says so.
      // It used to empty the list, and an empty feed reads "Nothing shared
      // yet": a dropped connection looked like a post that never went out.
      // Paging stops until a refresh works, as it did.
      if (reset) {
        workoutSummaryFeedHasMoreRef.current = false;
        setWorkoutSummaryFeedFailed(true);
      }
    } finally {
      workoutSummaryFeedLoadingRef.current = false;
      setWorkoutSummaryLoadingMore(false);
      setHasLoadedWorkoutSummaryFeed(true);
    }

    if (workoutSummaryFeedPendingResetRef.current) {
      workoutSummaryFeedPendingResetRef.current = false;
      await loadWorkoutSummaryFeedRef.current?.({ reset: true });
    }
  }, [db, resetWorkoutSummaryFeed, userId]);

  // The loader reaches its own latest version through this, so the deferred
  // refresh above does not need the callback as a dependency of itself.
  const loadWorkoutSummaryFeedRef = useRef(null);
  loadWorkoutSummaryFeedRef.current = loadWorkoutSummaryFeed;

  // A post from the share sheet goes out in the background (Home's bar shows
  // it) and waits in the sync queue behind the workout's own upload. The feed
  // loaded only when it was opened, so opened while the post was still on its
  // way it never showed it. It loads again the moment the post is out.
  useEffect(() => {
    let previousState = getWorkoutPostStatus()?.state ?? null;

    return subscribeWorkoutPost((status) => {
      const state = status?.state ?? null;

      if (state === "posted" && previousState !== "posted") {
        void loadWorkoutSummaryFeedRef.current?.({ reset: true });
      }

      previousState = state;
    });
  }, []);

  // Repairs own posts written before the progression bar existed. Its own
  // effect on purpose, so it is not tied to a particular feed load.
  useEffect(() => {
    if (!userId) {
      return undefined;
    }

    let cancelled = false;

    socialPostService
      .backfillWorkoutSummaryPostBaselines(db)
      .then((result) => {
        if (!cancelled && (result?.updated ?? 0) > 0) {
          loadWorkoutSummaryFeed({ reset: true });
        }
      })
      .catch((error) => {
        console.warn("Post baseline backfill failed:", error);
      });

    return () => {
      cancelled = true;
    };
  }, [db, loadWorkoutSummaryFeed, userId]);

  // Kept for the next visit once a page has loaded, likes and deletions
  // included. Not the empty list the screen starts from, and not the list a
  // failed refresh leaves (feedTrustedRef).
  useEffect(() => {
    if (feedTrustedRef.current) {
      rememberFeed(userId, workoutSummaryPosts, {
        pageSize: WORKOUT_SUMMARY_FEED_PAGE_SIZE,
      });
    }
  }, [userId, workoutSummaryPosts]);

  // The empty feed's card says "find people" to someone who follows nobody.
  // Asked only when the feed has come back empty, in one row - it used to load
  // Home's whole friends strip on every visit to count it. Asked again after
  // every refresh: "find people" opens the people list on top of this screen,
  // and coming back from following someone there should not still say it.
  const feedCameBackEmpty =
    hasLoadedWorkoutSummaryFeed &&
    !workoutSummaryFeedFailed &&
    workoutSummaryPosts.length === 0;

  useEffect(() => {
    if (!feedCameBackEmpty || !userId) {
      return undefined;
    }

    let cancelled = false;

    socialService
      .followsAnyone({ userId })
      .then((follows) => {
        if (!cancelled) {
          setFollowsNobody(!follows);
        }
      })
      .catch(() => {
        // Not knowing gets the ordinary empty card.
        if (!cancelled) {
          setFollowsNobody(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [feedCameBackEmpty, feedLoadCount, userId]);

  const handleToggleWorkoutPostLike = useCallback(
    async (post) => {
      if (!user?.id || !post?.id || updatingLikePostId) {
        return;
      }

      const shouldLike = !post.isLiked;
      setUpdatingLikePostId(post.id);
      setWorkoutSummaryPosts((currentPosts) =>
        currentPosts.map((currentPost) =>
          currentPost.id === post.id
            ? {
                ...currentPost,
                isLiked: shouldLike,
                likeCount: Math.max(
                  0,
                  Number(currentPost.likeCount) + (shouldLike ? 1 : -1)
                ),
              }
            : currentPost
        )
      );

      try {
        await socialPostService.toggleWorkoutSummaryPostLike({
          user,
          postId: post.id,
          shouldLike,
        });
      } catch (error) {
        console.error("Could not update workout summary like:", error);
        await loadWorkoutSummaryFeed({ reset: true });
      } finally {
        setUpdatingLikePostId(null);
      }
    },
    [loadWorkoutSummaryFeed, updatingLikePostId, user]
  );

  useFocusEffect(
    useCallback(() => {
      loadWorkoutSummaryFeed({ reset: true });
    }, [loadWorkoutSummaryFeed])
  );

  const handleLoadMoreWorkoutSummaryFeed = useCallback(() => {
    loadWorkoutSummaryFeed();
  }, [loadWorkoutSummaryFeed]);

  const handleRefreshFeed = useCallback(async () => {
    setIsRefreshingFeed(true);

    try {
      await loadWorkoutSummaryFeed({ reset: true });
    } finally {
      setIsRefreshingFeed(false);
    }
  }, [loadWorkoutSummaryFeed]);

  const handleOpenWorkoutSummaryOptions = useCallback((post) => {
    setSelectedWorkoutSummaryPost(post);
  }, []);

  const handleEditWorkoutSummaryPost = useCallback(() => {
    if (!selectedWorkoutSummaryPost?.id) {
      return;
    }

    const post = selectedWorkoutSummaryPost;
    setSelectedWorkoutSummaryPost(null);
    setEditingPostNote({
      id: post.id,
      title: getWorkoutSummaryDisplayTitle(post, t),
      note: post.body ?? "",
    });
  }, [selectedWorkoutSummaryPost, t]);

  const deleteWorkoutSummaryPost = useCallback(
    async (post) => {
      if (!user?.id || !post?.id || deletingPostId) {
        return;
      }

      setDeletingPostId(post.id);

      try {
        await socialPostService.deleteWorkoutSummaryPost({
          user,
          postId: post.id,
        });
        setWorkoutSummaryPosts((currentPosts) =>
          currentPosts.filter((currentPost) => currentPost.id !== post.id)
        );
        setSelectedWorkoutSummaryPost(null);
      } catch (error) {
        Alert.alert(
          t("home.summary.deleteFailedTitle"),
          error instanceof Error
            ? error.message
            : t("home.summary.deleteFailedMessage")
        );
      } finally {
        setDeletingPostId(null);
      }
    },
    [deletingPostId, t, user]
  );

  const handleReportWorkoutSummaryPost = useCallback(() => {
    if (!selectedWorkoutSummaryPost?.id) {
      return;
    }

    // Close the sheet and hold the intent. The dialog opens from the sheet's
    // onDismiss, once it has actually left the screen.
    setPostPendingReport(selectedWorkoutSummaryPost);
    setSelectedWorkoutSummaryPost(null);
  }, [selectedWorkoutSummaryPost]);

  const openPendingReport = useCallback(() => {
    if (!postPendingReport) {
      return;
    }

    setReportReason(null);
    setReportNote("");
    setReportingPost(postPendingReport);
    setPostPendingReport(null);
  }, [postPendingReport]);

  const closeReportWorkoutSummaryPost = useCallback(() => {
    setReportingPost(null);
    setReportReason(null);
    setReportNote("");
  }, []);

  const submitWorkoutSummaryPostReport = useCallback(async () => {
    const post = reportingPost;

    if (!post?.id || !post.author?.id || !reportReason || !user?.id) {
      return;
    }

    setIsReportWorking(true);

    try {
      await socialService.reportUser({
        userId: user.id,
        targetUserId: post.author.id,
        postId: post.id,
        reason: reportReason,
        note: reportNote,
      });

      closeReportWorkoutSummaryPost();
      Alert.alert(
        t("social.report.sentTitle"),
        t("calendar.feed.reportSentMessage")
      );
    } catch (error) {
      Alert.alert(
        t("calendar.feed.reportFailedTitle"),
        error instanceof Error ? error.message : t("calendar.feed.reportNotSent")
      );
    } finally {
      setIsReportWorking(false);
    }
  }, [closeReportWorkoutSummaryPost, reportNote, reportReason, reportingPost, t, user]);

  const handleDeleteWorkoutSummaryPost = useCallback(() => {
    if (!selectedWorkoutSummaryPost?.id || deletingPostId) {
      return;
    }

    const post = selectedWorkoutSummaryPost;

    Alert.alert(
      t("home.summary.deleteConfirmTitle"),
      t("home.summary.deleteConfirmMessage"),
      [
        {
          text: t("common.cancel"),
          style: "cancel",
        },
        {
          text: t("home.summary.deletePost"),
          style: "destructive",
          onPress: () => deleteWorkoutSummaryPost(post),
        },
      ]
    );
  }, [
    deleteWorkoutSummaryPost,
    deletingPostId,
    selectedWorkoutSummaryPost,
    t,
  ]);

  // The feed's own header: a title, and under it a line when a refresh failed,
  // above whatever posts were already there, with a way to try again.
  // Everything that used to sit above these posts is Home's, and Home is a
  // different tab now.
  const renderFeedHeader = useCallback(
    () => (
      <View style={styles.feedHeader}>
        <ThemedText style={styles.feedTitle} setColor={theme.title}>
          {t("home.feed.title")}
        </ThemedText>

        {workoutSummaryFeedFailed ? (
          <View style={styles.feedFailed}>
            <ThemedText style={styles.feedFailedText} setColor={theme.danger}>
              {t("home.feed.loadFailed")}
            </ThemedText>

            <TouchableOpacity
              accessibilityRole="button"
              activeOpacity={0.8}
              hitSlop={8}
              onPress={() => loadWorkoutSummaryFeed({ reset: true })}
            >
              <ThemedText style={styles.feedFailedAction} setColor={primaryTextColor}>
                {t("home.feed.tryAgain")}
              </ThemedText>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    ),
    [loadWorkoutSummaryFeed, primaryTextColor, t, theme, workoutSummaryFeedFailed]
  );

  // Your own post goes to the same page, which sends you on to your profile.
  const handleOpenPostAuthor = useCallback(
    (post) => {
      if (post?.author?.id) {
        navigation.navigate("PublicProfilePage", { userId: post.author.id });
      }
    },
    [navigation]
  );

  const renderWorkoutSummaryPost = useCallback(
    ({ item: post }) => (
      <WorkoutSummaryCard
        post={post}
        onToggleLike={handleToggleWorkoutPostLike}
        onOpenOptions={handleOpenWorkoutSummaryOptions}
        onOpenAuthor={handleOpenPostAuthor}
        isLikeBusy={updatingLikePostId === post.id}
      />
    ),
    [handleOpenPostAuthor, handleOpenWorkoutSummaryOptions, handleToggleWorkoutPostLike, updatingLikePostId]
  );

  const renderWorkoutSummaryFooter = useCallback(() => {
    if (!workoutSummaryLoadingMore) {
      return null;
    }

    return (
      <View style={styles.feedFooter}>
        <ActivityIndicator />
      </View>
    );
  }, [workoutSummaryLoadingMore]);

  // Without this the feed just stops after the friends row, with no hint that
  // the area exists or what puts anything in it.
  const renderWorkoutSummaryEmpty = useCallback(() => {
    // Not "Nothing shared yet" when the feed could not be read at all: the
    // header says what happened.
    if (!hasLoadedWorkoutSummaryFeed || workoutSummaryFeedFailed) {
      return null;
    }

    return (
      <View
        style={[
          styles.feedEmptyCard,
          {
            backgroundColor: theme.cardBackground,
            borderColor: theme.cardBorder,
          },
        ]}
      >
        <ThemedText style={styles.feedEmptyTitle} setColor={theme.title}>
          {followsNobody ? t("home.feed.emptyTitleNoFollows") : t("home.feed.emptyTitle")}
        </ThemedText>

        <ThemedText style={styles.feedEmptyBody} setColor={theme.quietText}>
          {followsNobody ? t("home.feed.emptyBodyNoFollows") : t("home.feed.emptyBody")}
        </ThemedText>

        <TouchableOpacity
          activeOpacity={0.86}
          accessibilityRole="button"
          onPress={() =>
            followsNobody
              ? navigation.navigate("SocialUserListPage")
              : requestOpenQuickWorkoutMenu()
          }
          style={[
            styles.feedEmptyAction,
            {
              backgroundColor: withAlpha(theme.primary, 0.14),
              borderColor: withAlpha(theme.primary, 0.45),
            },
          ]}
        >
          <ThemedText
            style={styles.feedEmptyActionText}
            setColor={primaryTextColor}
          >
            {followsNobody ? t("home.feed.findPeople") : t("home.feed.startWorkout")}
          </ThemedText>
        </TouchableOpacity>
      </View>
    );
  }, [
    followsNobody,
    hasLoadedWorkoutSummaryFeed,
    navigation,
    primaryTextColor,
    t,
    theme,
    workoutSummaryFeedFailed,
  ]);

  // Placeholder posts until there is something true to show: the first page,
  // or, for an empty feed, the card that fits the viewer. A failed load is said
  // in the header instead.
  const showFeedSkeleton =
    !hasLoadedWorkoutSummaryFeed ||
    (!workoutSummaryFeedFailed && followsNobody === null);

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <FlatList
        style={styles.content}
        contentContainerStyle={styles.contentContainer}
        data={workoutSummaryPosts}
        keyExtractor={(post) => String(post.id)}
        renderItem={renderWorkoutSummaryPost}
        ListHeaderComponent={renderFeedHeader}
        ListEmptyComponent={
          showFeedSkeleton ? FeedSkeleton : renderWorkoutSummaryEmpty
        }
        ListFooterComponent={renderWorkoutSummaryFooter}
        onEndReached={handleLoadMoreWorkoutSummaryFeed}
        onEndReachedThreshold={0.45}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshingFeed}
            onRefresh={handleRefreshFeed}
            tintColor={theme.primary}
            colors={[theme.primary]}
            progressBackgroundColor={theme.cardBackground}
          />
        }
      />

      <EditPostNoteSheet
        post={editingPostNote}
        onClose={() => setEditingPostNote(null)}
        onSaved={() => loadWorkoutSummaryFeed({ reset: true })}
      />

      <ThemedBottomSheet
        visible={!!selectedWorkoutSummaryPost}
        onClose={() => setSelectedWorkoutSummaryPost(null)}
        onDismiss={openPendingReport}
      >
        <View
          style={[styles.postOptionsTitle, { borderBottomColor: theme.hairline }]}
        >
          <ThemedText style={styles.postOptionsTitleText}>
            {getWorkoutSummaryDisplayTitle(selectedWorkoutSummaryPost, t)}
          </ThemedText>
        </View>

        <View style={styles.postOptionsBody}>
          {selectedWorkoutSummaryPost?.author?.id !== user?.id && (
            <TouchableOpacity
              style={styles.postOption}
              activeOpacity={0.75}
              onPress={handleReportWorkoutSummaryPost}
            >
              <Flag width={22} height={22} color={theme.iconColor} />
              <ThemedText style={styles.postOptionText}>
                {t("home.summary.reportPost")}
              </ThemedText>
            </TouchableOpacity>
          )}

          {selectedWorkoutSummaryPost?.author?.id === user?.id && (
          <TouchableOpacity
            style={styles.postOption}
            activeOpacity={0.75}
            onPress={handleEditWorkoutSummaryPost}
          >
            <EditSocialPost
              width={22}
              height={22}
              color={theme.iconColor}
              stroke={theme.iconColor}
            />
            <ThemedText style={styles.postOptionText}>
              {t("home.summary.editPost")}
            </ThemedText>
          </TouchableOpacity>
          )}

          {selectedWorkoutSummaryPost?.author?.id === user?.id && (
          <TouchableOpacity
            style={styles.postOption}
            activeOpacity={0.75}
            disabled={deletingPostId === selectedWorkoutSummaryPost?.id}
            onPress={handleDeleteWorkoutSummaryPost}
          >
            <Delete
              width={22}
              height={22}
              color={theme.danger ?? theme.iconColor}
            />
            <ThemedText
              style={styles.postOptionText}
              setColor={theme.danger ?? theme.text}
            >
              {deletingPostId === selectedWorkoutSummaryPost?.id
                ? t("home.summary.deleting")
                : t("home.summary.deletePost")}
            </ThemedText>
          </TouchableOpacity>
          )}
        </View>
      </ThemedBottomSheet>

      <ThemedConfirmModal
        visible={Boolean(reportingPost)}
        title={t("calendar.feed.reportPostTitle")}
        message={t("social.report.message")}
        confirmLabel={t("social.report.send")}
        cancelLabel={t("common.cancel")}
        tone="danger"
        isWorking={isReportWorking}
        confirmDisabled={!reportReason}
        onConfirm={submitWorkoutSummaryPostReport}
        onClose={closeReportWorkoutSummaryPost}
      >
        <View style={styles.reportReasonList}>
          {socialService.REPORT_REASONS.map((option) => {
            const selected = reportReason === option.value;

            return (
              <Pressable
                key={option.value}
                onPress={() => setReportReason(option.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={t(option.labelKey)}
                style={[
                  styles.reportReason,
                  {
                    borderColor: selected ? theme.danger : theme.hairline,
                    backgroundColor: theme.chipBackground,
                  },
                ]}
              >
                <ThemedText
                  style={styles.reportReasonText}
                  setColor={selected ? theme.danger : theme.text}
                >
                  {t(option.labelKey)}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>

        <ThemedTextInput
          value={reportNote}
          onChangeText={setReportNote}
          placeholder={t("social.report.notePlaceholder")}
          multiline
          maxLength={socialService.REPORT_NOTE_MAX_LENGTH}
          style={styles.reportNote}
        />
      </ThemedConfirmModal>

      <StatusBar style="auto" />
    </ThemedView>
  );
}
