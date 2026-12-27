// Une course sur tapis en publication : la carte dans le fil
// (TreadmillSummaryBody) et la proposition de la partager depuis l'écran de
// fin (TreadmillDone). Mêmes clés que ../en/treadmillPost.js.
export default {
  distance: "Distance env.",
  time: "Durée",
  kmUnit: "km",
  minutesUnit: "min",
  hoursUnit: "h",
  intervals: "Fractions",
  avgSpeed: "Moy. km/h",
  pace: "Allure /km",
  topSpeed: "Max km/h",
  a11yDistance: "{name} a couru environ {km} kilomètres sur tapis en {time}",
  a11yTime: "{name} a couru sur tapis pendant {time}",
  a11yIntervals: {
    one: "{count} fraction",
    other: "{count} fractions",
  },
  a11yIntervalsOf: "{count} fractions sur {planned}",
  // Partager une course terminée dans le fil.
  offer: {
    share: "Partager dans le fil",
    posting: "Publication...",
    title: "Partager ta course ?",
    message: "{summary}. La publier dans ton fil pour que les personnes qui te suivent la voient ?",
    confirm: "Publier",
    keepPrivate: "Garder privée",
    notePlaceholder: "Ajouter une note (facultatif)",
  },
};
