// Et løbebåndsløbs opslag: kortet i feedet (TreadmillSummaryBody) og
// tilbuddet om at dele det fra slutskærmen (TreadmillDone). Samme nøgler som
// ../en/treadmillPost.js.
export default {
  distance: "Ca. distance",
  time: "Tid",
  kmUnit: "km",
  minutesUnit: "min",
  hoursUnit: "t",
  intervals: "Intervaller",
  avgSpeed: "Snit km/t",
  pace: "Tempo /km",
  topSpeed: "Top km/t",
  a11yDistance: "{name} løb ca. {km} kilometer på løbebånd på {time}",
  a11yTime: "{name} løb på løbebånd i {time}",
  a11yIntervals: {
    one: "{count} interval",
    other: "{count} intervaller",
  },
  a11yIntervalsOf: "{count} af {planned} intervaller",
  // At dele et færdigt løb i feedet.
  offer: {
    share: "Del i feedet",
    posting: "Deler...",
    title: "Del dit løb?",
    message: "{summary}. Vil du dele det i dit feed, så dem der følger dig kan se det?",
    confirm: "Del det",
    keepPrivate: "Hold det privat",
    notePlaceholder: "Tilføj en note (valgfrit)",
  },
};
