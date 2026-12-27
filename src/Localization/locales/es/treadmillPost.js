// Una carrera en cinta como publicación: la tarjeta del feed
// (TreadmillSummaryBody) y la oferta de compartirla desde la pantalla final
// (TreadmillDone). Las mismas claves que ../en/treadmillPost.js.
export default {
  distance: "Distancia aprox.",
  time: "Tiempo",
  kmUnit: "km",
  minutesUnit: "min",
  hoursUnit: "h",
  intervals: "Intervalos",
  avgSpeed: "Media km/h",
  pace: "Ritmo /km",
  topSpeed: "Máx. km/h",
  a11yDistance: "{name} corrió unos {km} kilómetros en cinta en {time}",
  a11yTime: "{name} corrió en cinta durante {time}",
  a11yIntervals: {
    one: "{count} intervalo",
    other: "{count} intervalos",
  },
  a11yIntervalsOf: "{count} de {planned} intervalos",
  // Compartir una carrera terminada en el feed.
  offer: {
    share: "Compartir en el feed",
    posting: "Publicando...",
    title: "¿Compartir tu carrera?",
    message: "{summary}. ¿Publicarla en tu feed para que la vean quienes te siguen?",
    confirm: "Publicar",
    keepPrivate: "Mantener privada",
    notePlaceholder: "Añade una nota (opcional)",
  },
};
