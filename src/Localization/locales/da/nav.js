// Bundnavigationen: tab-labels, midterknappen og de beskeder, hurtig-træning
// bag den kan vise. Holdes i trit med ../en/nav.js.
export default {
  tabs: {
    home: "HJEM",
    train: "TRÆN",
    feed: "Feed",
    explore: "UDFORSK",
    profile: "PROFIL",
  },
  centerButton: {
    startWorkout: "Start træning {workout}",
    createWorkout: "Opret træning",
  },
  // Bjælken over menuen, mens en træning er i gang.
  player: {
    setPlace: "sæt {number} af {count}",
    setPlaceShort: "sæt {number}",
    allDone: "Alle sæt er taget",
    rest: "Pause",
    paused: "På pause",
    ready: "Planlagt i dag",
    open: "Åbn {workout}",
    pause: "Sæt {workout} på pause",
    resume: "Fortsæt {workout}",
  },
  quickWorkout: {
    createFailedTitle: "Kunne ikke oprette træning",
    copyFailedTitle: "Kunne ikke kopiere træning",
    pleaseTryAgain: "Prøv igen.",
    programDayNotFound: "Den valgte programdag blev ikke fundet.",
    recentCopyFailed: "Den seneste træning kunne ikke kopieres.",
  },
};
