// Home screen: greeting, week strip, today's hero card, the workout summary
// feed and the post-note editor it opens. Keep in step with ../da/home.js.
export default {
  couldNotLoad: "Could not load your training.",
  retry: "Try again",
  // Literal uppercase: the week strip style does not transform case.
  weekdays: {
    mon: "MON",
    tue: "TUE",
    wed: "WED",
    thu: "THU",
    fri: "FRI",
    sat: "SAT",
    sun: "SUN",
  },
  snapshotLoadFailed:
    "Today's workout could not be loaded. Check your connection and try again.",
  circleLoadFailed: "Could not load your circle.",
  backgroundPost: {
    posting: "Posting your workout in the background…",
    posted: "Your workout is posted",
    failed: "Your workout could not be posted.",
    interrupted: "The post was interrupted when the app closed.",
    tookTooLong: "The upload took too long.",
    retry: "Try again",
    dismiss: "Dismiss",
  },
  greeting: {
    morning: "Good morning",
    afternoon: "Good afternoon",
    evening: "Good evening",
    night: "Good night",
    withName: "{greeting}, {name}",
    openActiveProgram: "Open active program {name}",
    noActiveProgram: "No active program. Open workout calendar",
    openNotifications: "Open notifications",
    openProfile: "Open your profile",
  },
  daysSince: {
    days: "Days\nsince last",
    today: "Trained\ntoday",
    // While a workout is running: no number, a fire takes its place.
    live: "Training\nnow",
    never: "No workouts\nyet",
    neverValue: "—",
  },
  quickStart: {
    continueNamed: "Continue {name}",
    todaysWorkout: "Today's workout",
    eyebrow: "Quick start",
    emptyWorkout: "Empty workout",
    startNamed: "Start {name}",
    startEmpty: "Start an empty workout",
    // The empty workout when it is the only thing to start: nothing open
    // today, nothing due in the split.
    firstWorkout: "First workout",
    firstWorkoutSub: "Empty · add exercises as you go",
    startFirst: "Start your first workout",
    emptyWorkoutSub: "Add exercises as you go",
    // The planned workout that is the whole block when one is on today.
    plannedEyebrow: "Planned today",
    continueEyebrow: "Continue",
    fromCalendar: "From your calendar",
    fromProgram: "From {program}",
    noExercises: "No exercises yet",
    // {exercises} is common.exercises, so 1 exercise and 2 exercises read right.
    moreToday: "{exercises} · +{count} more",
    // A started, paused workout: how long it has run.
    elapsed: "{minutes} min in",
    startPlanned: "Start planned workout {name}, {exercises}",
    startFailedTitle: "Could not start the workout",
    startFailedBody: "Please try again.",
    // The panel the block becomes while a workout is running.
    live: {
      inProgress: "In progress",
      next: "Next",
      rest: "Rest",
      ready: "Ready",
      restOver: "Rest over",
      newRecord: "New record",
      strong: "Strong!",
      allSetsDone: "All sets done",
      setsOfTotal: "{done} of {total} sets",
      wellDone: "Well done",
      finish: "Finish",
      // After the number on a set with no weight: "8 reps".
      repsUnit: { one: "rep", other: "reps" },
      continueResting: "Continue {name}, rest {time}",
    },
  },
  split: {
    eyebrow: "Your split",
    unnamed: "Session {number}",
    // The first week, before the split is shown: seven dots, one a day.
    // Right after the seven dots; the line under them says why.
    calculating: "Calculating…",
    forming: "Takes shape after your first week",
    formingA11y: "Your split is taking shape, day {count} of 7",
    waiting: "Shows up as you repeat your workouts",
    // {exercises} and {sets} are common.exercises and common.sets.
    meta: "{exercises} · {sets}",
    allCount: "All {count}",
    openAll: "Open all your workouts",
    upNext: "{name}, next in your split",
  },
  workoutType: {
    workout: "Workout",
  },
  hero: {
    todaysWorkout: "Today's workout",
    startWorkout: "Start workout",
    resumeWorkout: "Resume workout",
    continueWorkout: "Continue",
    nothingScheduled: "Nothing scheduled today",
    restOrStart: "Rest up, or start a workout.",
    quickStart: "Quick start",
    quickStartWorkout: "Quick start workout",
    completed: "Completed",
    finished: "Finished",
    finishedAt: "Finished {time}",
    openCompletedWorkout: "Open completed workout {title}",
    openPlannedWorkout: "Open planned workout {title}",
    upNext: "UP NEXT",
    estimatedMinutes: "~{count} min",
    minutesShort: "{count} min",
  },
  feed: {
    title: "Feed",
    emptyTitleNoFollows: "No workouts to show yet",
    emptyTitle: "Nothing shared yet",
    emptyBodyNoFollows:
      "Follow someone to see their workouts here, or finish a workout to share your own.",
    emptyBody: "Finish a workout and it shows up here for the people who follow you.",
    findPeople: "Find people to follow",
    startWorkout: "Start a workout",
  },
  summary: {
    workoutSummary: "Workout summary",
    defaultAuthor: "FitVen athlete",
    postOptions: "Post options",
    prCount: "{count} PR",
    minutesUnit: "min",
    hoursUnit: { one: "hour", other: "hours" },
    setsAcross: "sets across",
    exercisesUnit: { one: "exercise", other: "exercises" },
    topSets: "Top sets",
    vsPersonalBest: "vs. personal best",
    likePost: "Like post",
    unlikePost: "Unlike post",
    comments: "Comments",
    sharePost: "Share post",
    statusUnavailable: "Status unavailable",
    posted: "Posted",
    notPosted: "Not posted",
    postThisWorkout: "Post this workout",
    post: "Post",
    posting: "Posting...",
    editPost: "Edit post",
    reportPost: "Report post",
    deletePost: "Delete post",
    deleting: "Deleting...",
    deleteConfirmTitle: "Delete post?",
    deleteConfirmMessage: "This only deletes the social post. The workout stays saved.",
    deleteFailedTitle: "Could not delete post",
    deleteFailedMessage: "The post could not be deleted.",
  },
  editNote: {
    eyebrow: "Editing note on",
    placeholder: "Write a note...",
    signInRequired: "Sign in to edit this post.",
    loadFailed: "Could not load this post.",
    saveFailedTitle: "Could not save post",
    saveFailedMessage: "The post note could not be updated.",
    saving: "Saving...",
  },
  // The Home sections (design/screens/flow-home.html, H1): who is training
  // now, the friends row, your centre and the split as a fan of cards.
  sections: {
    // The friends training right now; {count} is how many.
    trainingNow: "Training now · {count}",
    friends: "Friends",
    // Under a face in the friends row: when they last trained.
    days: { one: "{count} day", other: "{count} days" },
    followFriendsSub: "See when they train.",
    followMore: "Follow more",
    followMoreFriends: "Follow more friends",
    findFriends: "Find friends",
    // Under the face of a friend who is training; as short as the others there.
    now: "Training now",
    // Under four empty places, with nobody followed yet.
    nobodyYet: "Follow your friends and see when they train.",
    find: "Find",
    openFriend: "Open {name}'s profile, {when}",
    // Under the numbers on your centre's card. The first counts only the
    // people you follow - the app cannot see anybody else's workouts.
    friendsTrainingNow: { one: "friend training now", other: "friends training now" },
    fitvenUsers: { one: "uses FitVen", other: "use FitVen" },
    centreA11y: "Your centre, {name}, {stats}",
    // The split cards at the bottom.
    splitCardA11y: "Start {name}, {exercises}, {sets}",
    showCard: "Show {name}",
    // Without a split: the last few workouts, each with Repeat.
    recentWorkouts: "Your recent workouts",
    freeWorkout: "Free workout",
    repeat: "Repeat",
    repeatA11y: "Repeat {name}",
    recentMeta: "{exercises} · {when}",
    // Nothing trained yet.
    firstWorkout: "Your first workout",
    noWorkoutsYet: "No workouts yet",
    noWorkoutsYetSub: "Start an empty workout and add exercises as you go.",
    cheerFailed: "Your cheer could not be sent.",
  },
  // The cards on Home (docs/HOME-WIDGETS.md).
  widgets: {
    centre: "Your centre",
    emptyTitle: "It's empty here",
    emptyBody: "Choose the widgets you want to see on Home.",
    add: "Add widget",
    // On a Home with only the friends on it.
    restTitle: "Build the rest yourself",
    restBody: "Choose the widgets you want to see on Home.",
    start: {
      title: "Start a workout",
      first: "Start your first workout",
      ways: "Strength or a walk",
      waysTreadmill: "Strength, walk, treadmill",
      running: "Workout in progress",
      paused: "Paused",
      open: "Open your workout",
    },
    // The number is beside it, larger.
    days: {
      name: "Days since last",
      since: { one: "day since last", other: "days since last" },
      never: "Counts from your first workout",
    },
    // For a screen reader, on the picture of Home in the first start.
    preview: "A picture of Home with: {cards}",
    // What each card is called where it is added, moved and removed.
    names: {
      friends: "Friends",
      now: "Training now",
      start: "Start a workout",
      quick: "Your split",
      center: "Your centre",
      explore: "Explore",
      days: "Days since last",
      steps: "Steps",
      tip: "Tips",
    },
    tips: {
      // While Home is edited and there is no tip to show.
      none: "One short tip at a time",
      close: "Close tip",
      edit: {
        title: "Edit your Home",
        body: "Hold a widget to edit it",
      },
      record: {
        title: "Show your record here",
        body: "Add a card with your best lift",
      },
      look: {
        title: "Change how a card looks",
        body: "Hold it, then tap the gear",
      },
      split: {
        title: "Show your split here",
        body: "Your next workouts as a fan",
      },
    },
    // Editing Home, and the page that adds widgets.
    edit: {
      title: "Edit Home",
      hint: "Drag a card to move it",
      done: "Done",
      remove: "Remove {name}",
      removed: "{name} removed",
      undo: "Undo",
      snapping: "Snapping",
      on: "On",
      off: "Off",
      snapOn: "Snapping is on",
      snapOnSub: "Your widgets have been lined up",
      up: "Move up",
      down: "Move down",
      movedUp: "Moved up",
      movedDown: "Moved down",
      size: "Change size",
      look: "Change look",
      add: "+ Add",
      addA11y: "Add {name}",
      sizes: { S: "Small", W: "Wide", L: "Large" },
    },
    groups: { social: "Social", training: "Training", explore: "Explore", you: "You" },
    // Beside a small card on that page.
    about: {
      pr: "Your best lift in an exercise",
      orm: "Your best set of the last 30 days, worked out for one rep",
      streak: "How long you have kept your goal",
      total: "All your workouts",
      followers: "The people who follow you",
    },
    now: {
      // While Home is edited and nobody is training.
      when: "Shows when a friend is training",
      // On the button, after a cheer that could not be sent.
      again: "Try again",
      // On the button when it has been sent.
      sent: "You cheered",
    },
    noCentre: {
      title: "Where do you train?",
      body: "See how many use FitVen at your centre.",
      choose: "Choose centre",
    },
    // In place of a card that failed; the rest of Home is still there.
    cardFailed: "This card can't be shown right now.",
  },
};
