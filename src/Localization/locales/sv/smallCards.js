// De fem små korten på Hem. Samma nycklar som ../en/smallCards.js.
export default {
  title: {
    pr: "Mitt rekord",
    orm: "Beräknat 1RM",
    streak: "Veckor i rad",
    total: "Pass totalt",
    followers: "Följare",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Välj en övning",
  noRecord: "Inget rekord än",
  afterFirstSet: "Kommer efter första setet",
  oneRepMaxAfterFirstSet: "1RM efter första setet",
  noRecentSet: "Inget set på 30 dagar",
  followersOffline: "Visas när du är online",
  // {set} is "90×6".
  fromSet: "1RM i kg · från {set}",
  toGo: "{left} till {goal}",
  firstGoal: "Första målet: {goal}",

  a11y: {
    pr: "Mitt rekord, {name}, {weight} kilo",
    prEmpty: "Mitt rekord, {name}, inget rekord än",
    orm: "Beräknat 1RM, {name}, {value} kilo, från {weight} kilo gånger {reps}",
    ormEmpty: "Beräknat 1RM, {name}, kommer efter första setet",
    ormNoRecentSet: "Beräknat 1RM, {name}, inget set på 30 dagar",
    streak: {
      one: "{weeks} vecka i rad, {done} av {goal} pass den här veckan",
      other: "{weeks} veckor i rad, {done} av {goal} pass den här veckan",
    },
    total: { one: "{total} pass totalt", other: "{total} pass totalt" },
    followers: { one: "{total} följare", other: "{total} följare" },
    followersFresh: { one: ", {fresh} ny", other: ", {fresh} nya" },
    choose: "{title}, välj en övning",
    offline: "{title}, visas när du är online",
  },
};
