// A treadmill run's post: the card in the feed (TreadmillSummaryBody) and the
// offer to share it from the finish screen (TreadmillDone). Keep in step with
// ../da/treadmillPost.js.
export default {
  distance: "Approx. distance",
  time: "Time",
  kmUnit: "km",
  minutesUnit: "min",
  hoursUnit: "h",
  intervals: "Intervals",
  avgSpeed: "Avg km/h",
  pace: "Pace /km",
  topSpeed: "Top km/h",
  a11yDistance: "{name} ran about {km} kilometres on the treadmill in {time}",
  a11yTime: "{name} ran on the treadmill for {time}",
  a11yIntervals: {
    one: "{count} interval",
    other: "{count} intervals",
  },
  a11yIntervalsOf: "{count} of {planned} intervals",
  // Sharing a finished run to the feed.
  offer: {
    share: "Share in the feed",
    posting: "Posting...",
    title: "Share your run?",
    message: "{summary}. Post it to your feed so the people who follow you can see it?",
    confirm: "Post it",
    keepPrivate: "Keep it private",
    notePlaceholder: "Add a note (optional)",
  },
};
