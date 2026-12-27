// De fem små kortene på Hjem. Samme nøkler som ../en/smallCards.js.
export default {
  title: {
    pr: "Min rekord",
    orm: "Estimert 1RM",
    streak: "Uker på rad",
    total: "Økter totalt",
    followers: "Følgere",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Velg en øvelse",
  noRecord: "Ingen rekord ennå",
  afterFirstSet: "Kommer etter første sett",
  oneRepMaxAfterFirstSet: "1RM etter første sett",
  noRecentSet: "Ingen sett på 30 dager",
  followersOffline: "Vises når du er på nett",
  // {set} is "90×6".
  fromSet: "1RM i kg · fra {set}",
  toGo: "{left} til {goal}",
  firstGoal: "Første mål: {goal}",

  a11y: {
    pr: "Min rekord, {name}, {weight} kilo",
    prEmpty: "Min rekord, {name}, ingen rekord ennå",
    orm: "Estimert 1RM, {name}, {value} kilo, ut fra {weight} kilo ganger {reps}",
    ormEmpty: "Estimert 1RM, {name}, kommer etter første sett",
    ormNoRecentSet: "Estimert 1RM, {name}, ingen sett på 30 dager",
    streak: {
      one: "{weeks} uke på rad, {done} av {goal} økter denne uken",
      other: "{weeks} uker på rad, {done} av {goal} økter denne uken",
    },
    total: { one: "{total} økt totalt", other: "{total} økter totalt" },
    followers: { one: "{total} følger", other: "{total} følgere" },
    followersFresh: { one: ", {fresh} ny", other: ", {fresh} nye" },
    choose: "{title}, velg en øvelse",
    offline: "{title}, vises når du er på nett",
  },
};
