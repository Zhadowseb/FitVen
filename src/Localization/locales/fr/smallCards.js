// Les cinq petites cartes de l'accueil. Mêmes clés que ../en/smallCards.js.
export default {
  title: {
    pr: "Mon record",
    orm: "1RM estimé",
    streak: "Semaines de suite",
    total: "Séances au total",
    followers: "Abonnés",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Choisis un exercice",
  noRecord: "Pas encore de record",
  afterFirstSet: "Arrive après ta première série",
  oneRepMaxAfterFirstSet: "1RM après ta première série",
  noRecentSet: "Aucune série en 30 jours",
  followersOffline: "Visible une fois en ligne",
  // {set} is "90×6".
  fromSet: "1RM en kg · de {set}",
  toGo: "{left} avant {goal}",
  firstGoal: "Premier but : {goal}",

  a11y: {
    pr: "Mon record, {name}, {weight} kilos",
    prEmpty: "Mon record, {name}, pas encore de record",
    orm: "1RM estimé, {name}, {value} kilos, d'après {weight} kilos fois {reps}",
    ormEmpty: "1RM estimé, {name}, arrive après ta première série",
    ormNoRecentSet: "1RM estimé, {name}, aucune série en 30 jours",
    streak: {
      one: "{weeks} semaine de suite, {done} séances sur {goal} cette semaine",
      other: "{weeks} semaines de suite, {done} séances sur {goal} cette semaine",
    },
    total: { one: "{total} séance au total", other: "{total} séances au total" },
    followers: { one: "{total} abonné", other: "{total} abonnés" },
    followersFresh: { one: ", {fresh} nouveau", other: ", {fresh} nouveaux" },
    choose: "{title}, choisis un exercice",
    offline: "{title}, visible une fois en ligne",
  },
};
