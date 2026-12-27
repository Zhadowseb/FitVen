// Ein Laufbandlauf als Beitrag: die Karte im Feed (TreadmillSummaryBody) und
// das Angebot, ihn vom Abschlussbildschirm aus zu teilen (TreadmillDone).
// Dieselben Schlüssel wie ../en/treadmillPost.js.
export default {
  distance: "Ca. Distanz",
  time: "Zeit",
  kmUnit: "km",
  minutesUnit: "Min.",
  hoursUnit: "Std.",
  intervals: "Intervalle",
  avgSpeed: "Ø km/h",
  pace: "Pace /km",
  topSpeed: "Max. km/h",
  a11yDistance: "{name} ist ca. {km} Kilometer in {time} auf dem Laufband gelaufen",
  a11yTime: "{name} ist {time} auf dem Laufband gelaufen",
  a11yIntervals: {
    one: "{count} Intervall",
    other: "{count} Intervalle",
  },
  a11yIntervalsOf: "{count} von {planned} Intervallen",
  // Einen beendeten Lauf im Feed teilen.
  offer: {
    share: "Im Feed teilen",
    posting: "Wird gepostet...",
    title: "Deinen Lauf teilen?",
    message: "{summary}. In deinem Feed posten, damit alle, die dir folgen, ihn sehen können?",
    confirm: "Posten",
    keepPrivate: "Privat lassen",
    notePlaceholder: "Notiz hinzufügen (optional)",
  },
};
