// De fem små kort på Hjem. Holdes i trit med ../en/smallCards.js.
export default {
  title: {
    pr: "Min rekord",
    orm: "Estimeret 1RM",
    streak: "Uger i træk",
    total: "Træninger i alt",
    followers: "Følgere",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Vælg en øvelse",
  noRecord: "Ingen rekord endnu",
  afterFirstSet: "Kommer efter første sæt",
  oneRepMaxAfterFirstSet: "1RM efter første sæt",
  noRecentSet: "Intet sæt i 30 dage",
  followersOffline: "Vises, når du er på nettet",
  // {set} is "90×6".
  fromSet: "1RM i kg · fra {set}",
  toGo: "{left} til {goal}",
  firstGoal: "Første mål: {goal}",

  a11y: {
    pr: "Min rekord, {name}, {weight} kilo",
    prEmpty: "Min rekord, {name}, ingen rekord endnu",
    orm: "Estimeret 1RM, {name}, {value} kilo, ud fra {weight} kilo gange {reps}",
    ormEmpty: "Estimeret 1RM, {name}, kommer efter første sæt",
    ormNoRecentSet: "Estimeret 1RM, {name}, intet sæt i 30 dage",
    streak: {
      one: "{weeks} uge i træk, {done} af {goal} træninger i denne uge",
      other: "{weeks} uger i træk, {done} af {goal} træninger i denne uge",
    },
    total: { one: "{total} træning i alt", other: "{total} træninger i alt" },
    followers: { one: "{total} følger", other: "{total} følgere" },
    followersFresh: { one: ", {fresh} ny", other: ", {fresh} nye" },
    choose: "{title}, vælg en øvelse",
    offline: "{title}, vises, når du er på nettet",
  },
};
