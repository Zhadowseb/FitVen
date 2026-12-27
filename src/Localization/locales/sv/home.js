// Home screen: greeting, week strip, today's hero card, the workout summary
// feed and the post-note editor it opens.
export default {
  couldNotLoad: "Din träning kunde inte laddas.",
  retry: "Försök igen",
  // Literal uppercase: the week strip style does not transform case.
  weekdays: {
    mon: "MÅN",
    tue: "TIS",
    wed: "ONS",
    thu: "TOR",
    fri: "FRE",
    sat: "LÖR",
    sun: "SÖN",
  },
  snapshotLoadFailed:
    "Dagens pass kunde inte laddas. Kontrollera din anslutning och försök igen.",
  circleLoadFailed: "Din krets kunde inte laddas.",
  backgroundPost: {
    posting: "Lägger upp ditt pass i bakgrunden…",
    posted: "Ditt pass är upplagt",
    failed: "Ditt pass kunde inte läggas upp.",
    interrupted: "Inlägget avbröts när appen stängdes.",
    tookTooLong: "Uppladdningen tog för lång tid.",
    retry: "Försök igen",
    dismiss: "Avfärda",
  },
  greeting: {
    morning: "God morgon",
    afternoon: "God eftermiddag",
    evening: "God kväll",
    night: "God natt",
    withName: "{greeting}, {name}",
    openActiveProgram: "Öppna aktivt program {name}",
    noActiveProgram: "Inget aktivt program. Öppna passkalendern",
    openNotifications: "Öppna aviseringar",
    openProfile: "Öppna din profil",
  },
  daysSince: {
    days: "Dagar\nsedan senast",
    today: "Tränat\nidag",
    // While a workout is running: no number, a fire takes its place.
    live: "Tränar\nnu",
    never: "Inga pass\nännu",
    neverValue: "—",
  },
  quickStart: {
    continueNamed: "Fortsätt {name}",
    todaysWorkout: "Dagens pass",
    eyebrow: "Snabbstart",
    emptyWorkout: "Tomt pass",
    startNamed: "Starta {name}",
    startEmpty: "Starta ett tomt pass",
    // The empty workout when it is the only thing to start: nothing open
    // today, nothing due in the split.
    firstWorkout: "Första passet",
    firstWorkoutSub: "Tomt · lägg till övningar medan du kör",
    startFirst: "Starta ditt första pass",
    emptyWorkoutSub: "Lägg till övningar medan du kör",
    // The planned workout that is the whole block when one is on today.
    plannedEyebrow: "Planerat idag",
    continueEyebrow: "Fortsätt",
    fromCalendar: "Från din kalender",
    fromProgram: "Från {program}",
    noExercises: "Inga övningar än",
    // {exercises} is common.exercises, so 1 exercise and 2 exercises read right.
    moreToday: "{exercises} · +{count} till",
    // A started, paused workout: how long it has run.
    elapsed: "{minutes} min in",
    startPlanned: "Starta planerat pass {name}, {exercises}",
    startFailedTitle: "Passet kunde inte startas",
    startFailedBody: "Försök igen.",
    // The panel the block becomes while a workout is running.
    live: {
      inProgress: "Pågår",
      next: "Nästa",
      rest: "Vila",
      ready: "Redo",
      restOver: "Vilan är slut",
      newRecord: "Nytt rekord",
      strong: "Starkt!",
      allSetsDone: "Alla set klara",
      setsOfTotal: "{done} av {total} set",
      wellDone: "Bra jobbat",
      finish: "Avsluta",
      // After the number on a set with no weight: "8 reps".
      repsUnit: { one: "rep", other: "reps" },
      continueResting: "Fortsätt {name}, vila {time}",
    },
  },
  split: {
    eyebrow: "Din split",
    unnamed: "Pass {number}",
    // The first week, before the split is shown: seven dots, one a day.
    // Right after the seven dots; the line under them says why.
    calculating: "Räknar…",
    forming: "Tar form efter din första vecka",
    formingA11y: "Din split tar form, dag {count} av 7",
    waiting: "Dyker upp när du upprepar dina pass",
    // {exercises} and {sets} are common.exercises and common.sets.
    meta: "{exercises} · {sets}",
    allCount: "Alla {count}",
    openAll: "Öppna alla dina pass",
    upNext: "{name}, nästa i din split",
  },
  workoutType: {
    workout: "Pass",
  },
  hero: {
    todaysWorkout: "Dagens pass",
    startWorkout: "Starta pass",
    resumeWorkout: "Återuppta pass",
    continueWorkout: "Fortsätt",
    nothingScheduled: "Inget planerat idag",
    restOrStart: "Vila, eller starta ett pass.",
    quickStart: "Snabbstart",
    quickStartWorkout: "Snabbstarta pass",
    completed: "Genomfört",
    finished: "Avslutat",
    finishedAt: "Avslutat {time}",
    openCompletedWorkout: "Öppna genomfört pass {title}",
    openPlannedWorkout: "Öppna planerat pass {title}",
    upNext: "NÄSTA",
    estimatedMinutes: "~{count} min",
    minutesShort: "{count} min",
  },
  feed: {
    title: "Flöde",
    emptyTitleNoFollows: "Inga pass att visa än",
    emptyTitle: "Inget delat än",
    emptyBodyNoFollows:
      "Följ någon för att se deras pass här, eller avsluta ett pass för att dela ditt eget.",
    emptyBody: "Avsluta ett pass så visas det här för dem som följer dig.",
    findPeople: "Hitta personer att följa",
    startWorkout: "Starta ett pass",
  },
  summary: {
    workoutSummary: "Passsammanfattning",
    defaultAuthor: "FitVen-atlet",
    postOptions: "Inläggsalternativ",
    prCount: "{count} PR",
    minutesUnit: "min",
    hoursUnit: { one: "timme", other: "timmar" },
    setsAcross: "set fördelade på",
    exercisesUnit: { one: "övning", other: "övningar" },
    topSets: "Toppset",
    vsPersonalBest: "mot personbästa",
    likePost: "Gilla inlägget",
    unlikePost: "Sluta gilla inlägget",
    comments: "Kommentarer",
    sharePost: "Dela inlägget",
    statusUnavailable: "Status saknas",
    posted: "Upplagt",
    notPosted: "Inte upplagt",
    postThisWorkout: "Lägg upp det här passet",
    post: "Lägg upp",
    posting: "Lägger upp...",
    editPost: "Redigera inlägg",
    reportPost: "Rapportera inlägg",
    deletePost: "Ta bort inlägg",
    deleting: "Tar bort...",
    deleteConfirmTitle: "Ta bort inlägget?",
    deleteConfirmMessage: "Det här tar bara bort det sociala inlägget. Passet finns kvar.",
    deleteFailedTitle: "Inlägget kunde inte tas bort",
    deleteFailedMessage: "Inlägget kunde inte tas bort.",
  },
  editNote: {
    eyebrow: "Redigerar anteckning för",
    placeholder: "Skriv en anteckning...",
    signInRequired: "Logga in för att redigera det här inlägget.",
    loadFailed: "Inlägget kunde inte laddas.",
    saveFailedTitle: "Inlägget kunde inte sparas",
    saveFailedMessage: "Inläggets anteckning kunde inte uppdateras.",
    saving: "Sparar...",
  },
  // The Home sections (design/screens/flow-home.html, H1): who is training
  // now, the friends row, your centre and the split as a fan of cards.
  sections: {
    // The friends training right now; {count} is how many.
    trainingNow: "Tränar nu · {count}",
    friends: "Vänner",
    // Under a face in the friends row: when they last trained.
    days: { one: "{count} dag", other: "{count} dagar" },
    followFriends: "Följ dina vänner",
    followFriendsSub: "Se när de tränar.",
    followMore: "Följ fler",
    followMoreFriends: "Följ fler vänner",
    findFriends: "Hitta vänner",
    find: "Hitta",
    openFriend: "Öppna {name}s profil, {when}",
    // Under the numbers on your centre's card. The first counts only the
    // people you follow - the app cannot see anybody else's workouts.
    friendsTrainingNow: { one: "vän tränar nu", other: "vänner tränar nu" },
    fitvenUsers: { one: "använder FitVen", other: "använder FitVen" },
    centreA11y: "Ditt gym, {name}, {stats}",
    // The split cards at the bottom.
    splitCardA11y: "Starta {name}, {exercises}, {sets}",
    showCard: "Visa {name}",
    // Without a split: the last few workouts, each with Repeat.
    recentWorkouts: "Dina senaste pass",
    freeWorkout: "Fri träning",
    repeat: "Upprepa",
    repeatA11y: "Upprepa {name}",
    recentMeta: "{exercises} · {when}",
    // Nothing trained yet.
    firstWorkout: "Ditt första pass",
    noWorkoutsYet: "Inga pass än",
    noWorkoutsYetSub: "Starta ett tomt pass och lägg till övningar under tiden.",
    cheerFailed: "Ditt hejarop kunde inte skickas.",
  },
  // The cards on Home (docs/HOME-WIDGETS.md).
  widgets: {
    // In place of a card that failed; the rest of Home is still there.
    cardFailed: "Kortet kan inte visas just nu.",
  },
};
