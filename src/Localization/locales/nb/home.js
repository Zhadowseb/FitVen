// Hjem-skjermen: hilsen, ukestripen, dagens heltekort, feeden med øktsammendrag
// og notatredigereren den åpner.
export default {
  couldNotLoad: "Kunne ikke laste treningen din.",
  retry: "Prøv igjen",
  // Store bokstaver direkte: ukestripen endrer ikke skrift.
  weekdays: {
    mon: "MAN",
    tue: "TIR",
    wed: "ONS",
    thu: "TOR",
    fri: "FRE",
    sat: "LØR",
    sun: "SØN",
  },
  snapshotLoadFailed:
    "Dagens økt kunne ikke lastes. Sjekk tilkoblingen din og prøv igjen.",
  circleLoadFailed: "Kunne ikke laste vennekretsen din.",
  backgroundPost: {
    posting: "Legger ut økten din i bakgrunnen…",
    posted: "Økten din er lagt ut",
    failed: "Økten din kunne ikke legges ut.",
    interrupted: "Innlegget ble avbrutt da appen ble lukket.",
    tookTooLong: "Opplastingen tok for lang tid.",
    retry: "Prøv igjen",
    dismiss: "Lukk",
  },
  greeting: {
    morning: "God morgen",
    afternoon: "God ettermiddag",
    evening: "God kveld",
    night: "God natt",
    withName: "{greeting}, {name}",
    openActiveProgram: "Åpne det aktive programmet {name}",
    noActiveProgram: "Ikke noe aktivt program. Åpne treningskalenderen",
    openNotifications: "Åpne varsler",
    openProfile: "Åpne profilen din",
  },
  daysSince: {
    days: "Dager\nsiden sist",
    today: "Trent\ni dag",
    // Mens en økt pågår: ikke noe tall, en flamme tar plassen.
    live: "Trener\nnå",
    never: "Ingen økter\nennå",
    neverValue: "—",
  },
  quickStart: {
    continueNamed: "Fortsett {name}",
    todaysWorkout: "Dagens økt",
    eyebrow: "Hurtigstart",
    emptyWorkout: "Tom økt",
    startNamed: "Start {name}",
    startEmpty: "Start en tom økt",
    // Den tomme økten når den er det eneste å starte: ingenting åpent
    // i dag, ingenting som står for tur i splitten.
    firstWorkout: "Første økt",
    firstWorkoutSub: "Tom · legg til øvelser underveis",
    startFirst: "Start din første økt",
    emptyWorkoutSub: "Legg til øvelser underveis",
    // Den planlagte økten som er hele blokken når en er på programmet i dag.
    plannedEyebrow: "Planlagt i dag",
    continueEyebrow: "Fortsett",
    fromCalendar: "Fra kalenderen din",
    fromProgram: "Fra {program}",
    noExercises: "Ingen øvelser ennå",
    // {exercises} er common.exercises, så 1 øvelse og 2 øvelser leses riktig.
    moreToday: "{exercises} · +{count} til",
    // En påbegynt økt på pause: hvor lenge den har pågått.
    elapsed: "{minutes} min i gang",
    startPlanned: "Start den planlagte økten {name}, {exercises}",
    startFailedTitle: "Kunne ikke starte økten",
    startFailedBody: "Prøv igjen.",
    // Panelet blokken blir mens en økt pågår.
    live: {
      inProgress: "Pågår",
      next: "Neste",
      rest: "Hvile",
      ready: "Klar",
      restOver: "Hvilen er over",
      newRecord: "Ny rekord",
      strong: "Sterkt!",
      allSetsDone: "Alle sett er ferdige",
      setsOfTotal: "{done} av {total} sett",
      wellDone: "Godt jobbet",
      finish: "Fullfør",
      // Etter tallet på et sett uten vekt: "8 reps".
      repsUnit: { one: "rep", other: "reps" },
      continueResting: "Fortsett {name}, hvile {time}",
    },
  },
  split: {
    eyebrow: "Splitten din",
    unnamed: "Økt {number}",
    // Første uke, før splitten vises: sju prikker, én per dag.
    // Rett etter de sju prikkene; linjen under sier hvorfor.
    calculating: "Beregner…",
    forming: "Tar form etter den første uken din",
    formingA11y: "Splitten din tar form, dag {count} av 7",
    waiting: "Dukker opp når du gjentar øktene dine",
    // {exercises} og {sets} er common.exercises og common.sets.
    meta: "{exercises} · {sets}",
    allCount: "Alle {count}",
    openAll: "Åpne alle øktene dine",
    upNext: "{name}, neste i splitten din",
  },
  workoutType: {
    workout: "Økt",
  },
  hero: {
    todaysWorkout: "Dagens økt",
    startWorkout: "Start økt",
    resumeWorkout: "Gjenoppta økt",
    continueWorkout: "Fortsett",
    nothingScheduled: "Ingenting planlagt i dag",
    restOrStart: "Hvil ut, eller start en økt.",
    quickStart: "Hurtigstart",
    quickStartWorkout: "Hurtigstart økt",
    completed: "Fullført",
    finished: "Ferdig",
    finishedAt: "Ferdig {time}",
    openCompletedWorkout: "Åpne den fullførte økten {title}",
    openPlannedWorkout: "Åpne den planlagte økten {title}",
    upNext: "NESTE",
    estimatedMinutes: "~{count} min",
    minutesShort: "{count} min",
  },
  feed: {
    title: "Feed",
    emptyTitleNoFollows: "Ingen økter å vise ennå",
    emptyTitle: "Ingenting delt ennå",
    emptyBodyNoFollows:
      "Følg noen for å se øktene deres her, eller fullfør en økt for å dele din egen.",
    emptyBody: "Fullfør en økt, så dukker den opp her for de som følger deg.",
    findPeople: "Finn folk å følge",
    startWorkout: "Start en økt",
  },
  summary: {
    workoutSummary: "Øktsammendrag",
    defaultAuthor: "FitVen-utøver",
    postOptions: "Valg for innlegg",
    prCount: "{count} PR",
    minutesUnit: "min",
    hoursUnit: { one: "time", other: "timer" },
    setsAcross: "sett fordelt på",
    exercisesUnit: { one: "øvelse", other: "øvelser" },
    topSets: "Toppsett",
    vsPersonalBest: "mot personlig rekord",
    likePost: "Lik innlegg",
    unlikePost: "Fjern liker",
    comments: "Kommentarer",
    sharePost: "Del innlegg",
    statusUnavailable: "Status utilgjengelig",
    posted: "Lagt ut",
    notPosted: "Ikke lagt ut",
    postThisWorkout: "Legg ut denne økten",
    post: "Legg ut",
    posting: "Legger ut...",
    editPost: "Rediger innlegg",
    reportPost: "Rapporter innlegg",
    deletePost: "Slett innlegg",
    deleting: "Sletter...",
    deleteConfirmTitle: "Slette innlegget?",
    deleteConfirmMessage: "Dette sletter bare det sosiale innlegget. Økten forblir lagret.",
    deleteFailedTitle: "Kunne ikke slette innlegget",
    deleteFailedMessage: "Innlegget kunne ikke slettes.",
  },
  editNote: {
    eyebrow: "Redigerer notat på",
    placeholder: "Skriv et notat...",
    signInRequired: "Logg inn for å redigere dette innlegget.",
    loadFailed: "Kunne ikke laste dette innlegget.",
    saveFailedTitle: "Kunne ikke lagre innlegget",
    saveFailedMessage: "Notatet på innlegget kunne ikke oppdateres.",
    saving: "Lagrer...",
  },
  // The Home sections (design/screens/flow-home.html, H1): who is training
  // now, the friends row, your centre and the split as a fan of cards.
  sections: {
    // The friends training right now; {count} is how many.
    trainingNow: "Trener nå · {count}",
    friends: "Venner",
    // Under a face in the friends row: when they last trained.
    days: { one: "{count} dag", other: "{count} dager" },
    followFriendsSub: "Se når de trener.",
    followMore: "Følg flere",
    followMoreFriends: "Følg flere venner",
    findFriends: "Finn venner",
    // Under the face of a friend who is training; as short as the others there.
    now: "Trener nå",
    // Under four empty places, with nobody followed yet.
    nobodyYet: "Følg vennene dine, og se når de trener.",
    find: "Finn",
    openFriend: "Åpne profilen til {name}, {when}",
    // Under the numbers on your centre's card. The first counts only the
    // people you follow - the app cannot see anybody else's workouts.
    friendsTrainingNow: { one: "venn trener nå", other: "venner trener nå" },
    fitvenUsers: { one: "bruker FitVen", other: "bruker FitVen" },
    centreA11y: "Senteret ditt, {name}, {stats}",
    // The split cards at the bottom.
    splitCardA11y: "Start {name}, {exercises}, {sets}",
    showCard: "Vis {name}",
    // Without a split: the last few workouts, each with Repeat.
    recentWorkouts: "Dine siste økter",
    freeWorkout: "Fri trening",
    repeat: "Gjenta",
    repeatA11y: "Gjenta {name}",
    recentMeta: "{exercises} · {when}",
    // Nothing trained yet.
    firstWorkout: "Din første økt",
    noWorkoutsYet: "Ingen økter ennå",
    noWorkoutsYetSub: "Start en tom økt, og legg til øvelser underveis.",
    cheerFailed: "Heiaropet ditt kunne ikke sendes.",
  },
  // The cards on Home (docs/HOME-WIDGETS.md).
  widgets: {
    centre: "Senteret ditt",
    emptyTitle: "Her er det tomt",
    emptyBody: "Velg widgetene du vil se på Hjem.",
    add: "Legg til widget",
    // On a Home with only the friends on it.
    restTitle: "Bygg resten selv",
    restBody: "Velg widgetene du vil se på Hjem.",
    start: {
      title: "Start trening",
      first: "Start din første trening",
      ways: "Styrke eller gåtur",
      waysTreadmill: "Styrke, gåtur, tredemølle",
      running: "Du er i gang",
      paused: "På pause",
      open: "Åpne treningen din",
    },
    // The number is beside it, larger.
    days: {
      name: "Dager siden sist",
      since: { one: "dag siden sist", other: "dager siden sist" },
      never: "Teller fra din første trening",
    },
    // For a screen reader, on the picture of Home in the first start.
    preview: "Et bilde av Hjem med: {cards}",
    // What each card is called where it is added, moved and removed.
    names: {
      friends: "Venner",
      now: "Trener nå",
      start: "Start trening",
      quick: "Splitten din",
      center: "Senteret ditt",
      explore: "Utforsk",
      days: "Dager siden sist",
      steps: "Skritt",
      tip: "Tips",
    },
    tips: {
      // While Home is edited and there is no tip to show.
      none: "Ett kort tips om gangen",
      close: "Lukk tips",
      edit: {
        title: "Rediger Hjem",
        body: "Hold på en widget for å redigere",
      },
      record: {
        title: "Vis rekorden din her",
        body: "Legg til et kort med ditt beste løft",
      },
      look: {
        title: "Endre utseendet på et kort",
        body: "Hold på det, og trykk på tannhjulet",
      },
      split: {
        title: "Vis splitten din her",
        body: "De neste øktene dine som en vifte",
      },
    },
    // Editing Home, and the page that adds widgets.
    edit: {
      title: "Rediger forsiden",
      hint: "Hold på et kort for å flytte det",
      done: "Ferdig",
      remove: "Fjern {name}",
      removed: "{name} er fjernet",
      undo: "Angre",
      snapping: "Snapping",
      on: "På",
      off: "Av",
      snapOn: "Snapping er slått på",
      snapOnSub: "Widgetene dine er rettet inn",
      up: "Flytt opp",
      down: "Flytt ned",
      movedUp: "Flyttet opp",
      movedDown: "Flyttet ned",
      size: "Endre størrelse",
      look: "Endre utseende",
      add: "+ Legg til",
      addA11y: "Legg til {name}",
      sizes: { S: "Liten", W: "Bred", L: "Stor" },
    },
    groups: { social: "Sosialt", training: "Trening", explore: "Utforsk", you: "Deg" },
    // Beside a small card on that page.
    about: {
      pr: "Ditt beste løft i en øvelse",
      orm: "Ditt beste sett de siste 30 dagene, regnet om til én repetisjon",
      streak: "Hvor lenge du har holdt målet ditt",
      total: "Alle treningene dine",
      followers: "De som følger deg",
    },
    now: {
      // While Home is edited and nobody is training.
      when: "Vises når en venn trener",
      // On the button, after a cheer that could not be sent.
      again: "Prøv igjen",
      // On the button when it has been sent.
      sent: "Du heiet",
    },
    noCentre: {
      title: "Hvor trener du?",
      body: "Se hvor mange som bruker FitVen på senteret ditt.",
      choose: "Velg senter",
    },
    // In place of a card that failed; the rest of Home is still there.
    cardFailed: "Kortet kan ikke vises akkurat nå.",
  },
};
