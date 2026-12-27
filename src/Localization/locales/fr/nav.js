// La barre de navigation du bas : libellés des onglets, bouton central, et les alertes
// que peut lever le flux de séance rapide qui se trouve derrière.
export default {
  tabs: {
    home: "ACCUEIL",
    train: "SÉANCES",
    feed: "Fil",
    explore: "EXPLORER",
    profile: "PROFIL",
  },
  centerButton: {
    startWorkout: "Démarrer la séance {workout}",
    createWorkout: "Créer une séance",
  },
  player: {
    setPlace: "série {number} sur {count}",
    setPlaceShort: "série {number}",
    allDone: "Toutes les séries faites",
    rest: "Repos",
    paused: "En pause",
    ready: "Prévu aujourd'hui",
    open: "Ouvrir {workout}",
    pause: "Mettre {workout} en pause",
    resume: "Reprendre {workout}",
  },
  quickWorkout: {
    createFailedTitle: "Impossible de créer la séance",
    copyFailedTitle: "Impossible de copier la séance",
    pleaseTryAgain: "Réessaie.",
    programDayNotFound: "Le jour de programme sélectionné est introuvable.",
    recentCopyFailed: "La séance récente n'a pas pu être copiée.",
  },
};
