// Ett löpbandspass som inlägg: kortet i flödet (TreadmillSummaryBody) och
// erbjudandet att dela det från slutskärmen (TreadmillDone). Samma nycklar som
// ../en/treadmillPost.js.
export default {
  distance: "Ca distans",
  time: "Tid",
  kmUnit: "km",
  minutesUnit: "min",
  hoursUnit: "h",
  intervals: "Intervaller",
  avgSpeed: "Snitt km/h",
  pace: "Tempo /km",
  topSpeed: "Topp km/h",
  a11yDistance: "{name} sprang ca {km} kilometer på löpband på {time}",
  a11yTime: "{name} sprang på löpband i {time}",
  a11yIntervals: {
    one: "{count} intervall",
    other: "{count} intervaller",
  },
  a11yIntervalsOf: "{count} av {planned} intervaller",
  // Att dela ett avslutat pass i flödet.
  offer: {
    share: "Lägg upp i flödet",
    posting: "Lägger upp...",
    title: "Lägga upp löpningen?",
    message: "{summary}. Lägga upp den i ditt flöde så att de som följer dig kan se den?",
    confirm: "Lägg upp",
    keepPrivate: "Behåll privat",
    notePlaceholder: "Lägg till en anteckning (valfritt)",
  },
};
