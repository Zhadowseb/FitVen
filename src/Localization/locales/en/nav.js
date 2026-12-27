// The bottom navigation bar: tab labels, the centre button, and the alerts
// the quick-workout flow behind it can raise. Keep in step with ../da/nav.js.
export default {
  tabs: {
    home: "HOME",
    train: "TRAIN",
    feed: "Feed",
    explore: "EXPLORE",
    profile: "PROFILE",
  },
  centerButton: {
    startWorkout: "Start workout {workout}",
    createWorkout: "Create workout",
  },
  // The bar above the tabs while a workout is in progress: where in it you
  // are, and its buttons. Like the bar under a song that is playing.
  player: {
    setPlace: "set {number} of {count}",
    setPlaceShort: "set {number}",
    allDone: "All sets done",
    rest: "Rest",
    paused: "Paused",
    ready: "Planned today",
    open: "Open {workout}",
    pause: "Pause {workout}",
    resume: "Resume {workout}",
  },
  quickWorkout: {
    createFailedTitle: "Could not create workout",
    copyFailedTitle: "Could not copy workout",
    pleaseTryAgain: "Please try again.",
    programDayNotFound: "The selected program day could not be found.",
    recentCopyFailed: "The recent workout could not be copied.",
  },
};
