// The notification inbox and its settings. Keep in step with
// ../da/notifications.js.
export default {
  title: "Notifications",
  loading: "Loading notifications...",
  unavailable: "Notifications unavailable",
  signInToView: "Sign in to view notifications.",
  loadFailed: "Could not load notifications.",
  unread: "Unread",
  itemLabel: "{title}. {body}",
  hints: {
    openActivity: "Opens today's activity",
    openExercise: "Opens your exercise",
    openPost: "Opens your post",
  },
  // The inbox row the server writes when three people have reported one of
  // your shared exercises. The server's title and body are English; these are
  // what the page shows instead.
  customExerciseHidden: {
    title: "Your exercise was hidden",
    body: "{name} was reported by several people and no longer shows in the library. Copies people already added stay.",
  },
  // The inbox row the server writes when somebody likes one of your posts.
  // {name} is the person who liked it; the body is the post's workout.
  postLiked: {
    title: "{name} liked your post",
    bodyFallback: "Your workout post",
    someone: "Someone",
  },
  // The inbox row the server writes when somebody you follow starts a
  // workout. {name} in the title is the workout, in the body the person.
  // The push says the same words, from
  // supabase/functions/send-workout-started-notification/message.ts, so a
  // change here is a change there too (scripts/test-workout-started-push-language.js).
  workoutStarted: {
    title: "Workout started: {name}",
    titleNoName: "Workout started",
    body: "{name} has started a workout!",
  },
  emptyTitle: "You're all caught up",
  emptyBody: "When somebody starts a workout or likes one of your posts, you will see it here.",
  openSettings: "Open notification settings",

  settings: {
    eyebrow: "Settings",
    lockScreenTitle: "Show the workout on the lock screen",
    lockScreenBody:
      "While you train strength, the set, the rest and the time are on the lock screen and in the Dynamic Island, with buttons to tick the set off and skip the rest. A sound tells you when the rest is over.",
    lockScreenUnavailable:
      "Your phone is not showing the card right now. On iPhone it needs iOS 16.2 or later, with Live Activities switched on for FitVen in Settings.",
    signInToManage: "Sign in to manage notification settings.",
    loadFailed: "Could not load notification settings.",
    saveFailed: "Could not save notification settings.",
    updateSourcesFailed: "Could not update custom notification list.",
    // The preference is stored either way; these say why the device itself
    // may still not receive anything.
    savedPermissionDenied:
      "Saved. Notification permission was not granted on this device.",
    savedBlockedByOwner:
      "Saved. Another account is still signed in to notifications on this device, so this one will not receive them yet. Sign out of the other account, or wait a week for it to be released.",
    savedRegistrationFailed:
      "Saved. This device could not register for push notifications, so it may not receive them yet.",
    postLikesTitle: "When someone likes your post",
    postLikesBody:
      "Get a notification when somebody likes one of your workout posts. Once per person per post.",
    postLikesUnavailable:
      "This setting is not available yet. Likes are not announced until it is.",
    postLikesSaveFailed: "Could not save the setting for likes.",
    workoutStartTitle: "When a workout starts",
    workoutStartBody:
      "Choose who triggers a notification when they start training.",
    modes: {
      none: {
        title: "No notifications",
        body: "No notifications when someone starts a workout.",
      },
      following: {
        title: "Everyone I follow",
        body: "Get notified when any followed user starts a workout.",
      },
      custom: {
        title: "Pick specific people",
        body: "Only the people you choose below.",
      },
    },
    selectedCount: "SELECTED ({count})",
    removeNamed: "Remove {name}",
    personFallback: "person",
    nobodySelected: "Nobody selected yet. Pick people from the list below.",
    searchPlaceholder: "Search people you follow",
    noMatches: "No followed people matched.",
  },

  // Thrown by Services/notificationService.js and shown as error.message.
  errors: {
    signInToLoadSettings:
      "You need to be signed in to load notification settings.",
    signInToUpdateSettings:
      "You need to be signed in to update notification settings.",
    signInToLoad: "You need to be signed in to load notifications.",
  },
};
