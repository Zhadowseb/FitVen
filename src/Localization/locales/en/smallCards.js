// The five small cards on Home. Keep in step with ../da/smallCards.js.
export default {
  title: {
    pr: "My record",
    orm: "Estimated 1RM",
    streak: "Weeks in a row",
    total: "Workouts in all",
    followers: "Followers",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Choose an exercise",
  noRecord: "No record yet",
  afterFirstSet: "Comes after your first set",
  oneRepMaxAfterFirstSet: "1RM after your first set",
  noRecentSet: "No set in 30 days",
  followersOffline: "Shown when you are online",
  // {set} is "90×6".
  fromSet: "1RM in kg · from {set}",
  toGo: "{left} to {goal}",
  firstGoal: "First goal: {goal}",

  a11y: {
    pr: "My record, {name}, {weight} kilos",
    prEmpty: "My record, {name}, no record yet",
    orm: "Estimated 1RM, {name}, {value} kilos, from {weight} kilos times {reps}",
    ormEmpty: "Estimated 1RM, {name}, comes after your first set",
    ormNoRecentSet: "Estimated 1RM, {name}, no set in 30 days",
    streak: {
      one: "{weeks} week in a row, {done} of {goal} workouts this week",
      other: "{weeks} weeks in a row, {done} of {goal} workouts this week",
    },
    total: { one: "{total} workout in all", other: "{total} workouts in all" },
    followers: { one: "{total} follower", other: "{total} followers" },
    followersFresh: { one: ", {fresh} new", other: ", {fresh} new" },
    choose: "{title}, choose an exercise",
    offline: "{title}, shown when you are online",
  },
};
