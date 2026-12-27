// Die fünf kleinen Karten auf Home. Gleiche Schlüssel wie ../en/smallCards.js.
export default {
  title: {
    pr: "Mein Rekord",
    orm: "Geschätztes 1RM",
    streak: "Wochen in Folge",
    total: "Workouts gesamt",
    followers: "Follower",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Wähle eine Übung",
  noRecord: "Noch kein Rekord",
  afterFirstSet: "Kommt nach dem ersten Satz",
  oneRepMaxAfterFirstSet: "1RM nach dem ersten Satz",
  noRecentSet: "Kein Satz in 30 Tagen",
  followersOffline: "Sichtbar, sobald du online bist",
  // {set} is "90×6".
  fromSet: "1RM in kg · aus {set}",
  toGo: "{left} bis {goal}",
  firstGoal: "Erstes Ziel: {goal}",

  a11y: {
    pr: "Mein Rekord, {name}, {weight} Kilo",
    prEmpty: "Mein Rekord, {name}, noch kein Rekord",
    orm: "Geschätztes 1RM, {name}, {value} Kilo, aus {weight} Kilo mal {reps}",
    ormEmpty: "Geschätztes 1RM, {name}, kommt nach dem ersten Satz",
    ormNoRecentSet: "Geschätztes 1RM, {name}, kein Satz in 30 Tagen",
    streak: {
      one: "{weeks} Woche in Folge, {done} von {goal} Workouts diese Woche",
      other: "{weeks} Wochen in Folge, {done} von {goal} Workouts diese Woche",
    },
    total: { one: "{total} Workout insgesamt", other: "{total} Workouts insgesamt" },
    followers: { one: "{total} Follower", other: "{total} Follower" },
    followersFresh: { one: ", {fresh} neu", other: ", {fresh} neu" },
    choose: "{title}, wähle eine Übung",
    offline: "{title}, sichtbar, sobald du online bist",
  },
};
