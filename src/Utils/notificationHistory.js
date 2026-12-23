// What a notification says and where tapping it goes - for a row on the
// notification page and for a push the phone was opened from.
//
// The server writes most titles and bodies in English; a workout start is
// written in the language of the reader's phone, but a row from before that,
// or one read after the language changed, is not. The kinds this file has
// words for are shown in the reader's language instead; the rest are shown
// as the server wrote them. Pure, with `t` passed in, so
// scripts/test-post-like-notification.js runs it in Node.

import { describeCheer } from "./cheers";
import {
  isAppWorkoutName,
  isWorkoutTypeId,
  workoutDisplayName,
  workoutTypeLabel,
} from "./workoutTypeLabel";

// Written by the server when three people have reported one of your shared
// exercises (supabase/migrations/20260928090000_custom-exercises-can-be-shared.sql).
export const CUSTOM_EXERCISE_HIDDEN = "custom_exercise_hidden";
// Written by the server when somebody likes one of your posts
// (supabase/migrations/20261009090000_a-like-notifies-the-poster.sql). The
// push from send-post-liked-notification carries the same fields as `data`,
// with this as its `type`.
export const SOCIAL_POST_LIKED = "social_post_liked";
// Written by send-workout-started-notification when somebody you follow
// starts a workout. Its data carries the workout's type and label as they
// were stored, and the athlete's name.
export const WORKOUT_STARTED = "workout_started";

// What the server stores as the label of a workout with neither a label nor a
// type: no name to show.
const GENERIC_WORKOUT_LABEL = "workout";

function textOf(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function dataOf(item) {
  const data = item?.data;

  return data && typeof data === "object" && !Array.isArray(data) ? data : {};
}

function hiddenExerciseName(item) {
  return item?.eventType === CUSTOM_EXERCISE_HIDDEN ? textOf(dataOf(item).exercise_name) : null;
}

// The post a like is about, and whose it is: the reader's own.
function likedPost(item) {
  if (item?.eventType !== SOCIAL_POST_LIKED) {
    return null;
  }

  const data = dataOf(item);
  const postId = Number(data.post_id);
  const authorId = textOf(data.author_id);

  return Number.isFinite(postId) && postId > 0 && authorId ? { postId, authorId } : null;
}

// The liker's name as the profile has it now, or as the server wrote it down
// when the author cannot read the liker's profile - somebody they do not
// follow, whose actor join comes back empty.
function likerName(item, t) {
  return (
    textOf(item?.actor?.displayName) ??
    textOf(dataOf(item).liker_name) ??
    t("notifications.postLiked.someone")
  );
}

// The started workout's name in the reader's language, or null when it has
// none: the label as typed, unless the app wrote it - then its name in this
// language. A name the app wrote for a type it has no words for, and the
// server's generic "Workout", are no name. workoutName in
// supabase/functions/send-workout-started-notification/message.ts takes the
// same steps for the push, so the two say the same thing.
function workoutStartedName(data, t) {
  const workoutType = textOf(data.workoutType);
  const text = textOf(data.workoutLabel) ?? workoutType;

  if (!text || text.toLowerCase() === GENERIC_WORKOUT_LABEL) {
    return null;
  }

  if (isAppWorkoutName(text, workoutType)) {
    return isWorkoutTypeId(text) ? workoutTypeLabel(text, t) : null;
  }

  return text;
}

// Null - shown as the server wrote it - for a row without the workout in its
// data, or whose athlete has no name to put in the sentence.
function describeWorkoutStarted(item, t) {
  if (item?.eventType !== WORKOUT_STARTED) {
    return null;
  }

  const data = dataOf(item);
  const athleteName = textOf(item?.actor?.displayName) ?? textOf(data.actorName);

  if (!athleteName || (!textOf(data.workoutLabel) && !textOf(data.workoutType))) {
    return null;
  }

  const workoutName = workoutStartedName(data, t);

  return {
    title: workoutName
      ? t("notifications.workoutStarted.title", { name: workoutName })
      : t("notifications.workoutStarted.titleNoName"),
    body: t("notifications.workoutStarted.body", { name: athleteName }),
  };
}

export function describeNotification(item, t) {
  const exerciseName = hiddenExerciseName(item);

  if (exerciseName) {
    return {
      title: t("notifications.customExerciseHidden.title"),
      body: t("notifications.customExerciseHidden.body", { name: exerciseName }),
    };
  }

  if (item?.eventType === SOCIAL_POST_LIKED) {
    const data = dataOf(item);
    const postTitle = textOf(data.post_title);

    return {
      title: t("notifications.postLiked.title", { name: likerName(item, t) }),
      body: postTitle
        ? workoutDisplayName(postTitle, t, textOf(data.workout_type)) ?? postTitle
        : t("notifications.postLiked.bodyFallback"),
    };
  }

  // Somebody cheered you on (supabase/migrations/20261012090000_cheers-from-a-notification.sql).
  // The preset is stored as an id, so the words are the reader's own.
  const cheer = describeCheer(item, t);

  if (cheer) {
    return cheer;
  }

  const workoutStarted = describeWorkoutStarted(item, t);

  if (workoutStarted) {
    return workoutStarted;
  }

  return { title: item?.title ?? "", body: item?.body ?? "" };
}

// There is no screen for one post. A like opens your own posts with the liked
// one first - UserPostsPage, the list behind "See all" on a profile. One of
// your exercises being hidden goes to that exercise, and the rest -
// mostly somebody starting a workout - to Social, which shows that.
export function notificationTarget(item) {
  const exerciseName = hiddenExerciseName(item);

  if (exerciseName) {
    return { route: "MyExercisePage", params: { exerciseName } };
  }

  const post = likedPost(item);

  if (post) {
    return { route: "UserPostsPage", params: { userId: post.authorId, postId: post.postId } };
  }

  return { route: "SocialPage", params: undefined };
}

export function notificationHintKey(item) {
  if (hiddenExerciseName(item)) {
    return "notifications.hints.openExercise";
  }

  return likedPost(item) ? "notifications.hints.openPost" : "notifications.hints.openActivity";
}

// Where a tapped push goes beyond the notification page, which it always
// opens first. Only a like has a place of its own; every other push stops at
// the page, as before.
export function pushNotificationTarget(pushData) {
  const data = pushData && typeof pushData === "object" ? pushData : {};

  if (data.type !== SOCIAL_POST_LIKED) {
    return null;
  }

  const target = notificationTarget({ eventType: SOCIAL_POST_LIKED, data });

  return target.route === "UserPostsPage" ? target : null;
}
