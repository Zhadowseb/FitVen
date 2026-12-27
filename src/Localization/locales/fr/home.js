// Écran d'accueil : salutation, bande de la semaine, carte héros du jour, fil des résumés
// de séance et l'éditeur de note de publication qu'il ouvre.
export default {
  couldNotLoad: "Impossible de charger ton entraînement.",
  retry: "Réessayer",
  // Majuscules littérales : le style de la bande de la semaine ne transforme pas la casse.
  weekdays: {
    mon: "LUN",
    tue: "MAR",
    wed: "MER",
    thu: "JEU",
    fri: "VEN",
    sat: "SAM",
    sun: "DIM",
  },
  snapshotLoadFailed:
    "La séance du jour n'a pas pu être chargée. Vérifie ta connexion et réessaie.",
  circleLoadFailed: "Impossible de charger ton cercle.",
  backgroundPost: {
    posting: "Publication de ta séance en arrière-plan…",
    posted: "Ta séance est publiée",
    failed: "Ta séance n'a pas pu être publiée.",
    interrupted: "La publication a été interrompue à la fermeture de l'appli.",
    tookTooLong: "L'envoi a pris trop de temps.",
    retry: "Réessayer",
    dismiss: "Ignorer",
  },
  greeting: {
    morning: "Bonjour",
    afternoon: "Bon après-midi",
    evening: "Bonsoir",
    night: "Bonne nuit",
    withName: "{greeting}, {name}",
    openActiveProgram: "Ouvrir le programme actif {name}",
    noActiveProgram: "Aucun programme actif. Ouvrir le calendrier des séances",
    openNotifications: "Ouvrir les notifications",
    openProfile: "Ouvrir ton profil",
  },
  daysSince: {
    days: "Jours depuis\nla dernière",
    today: "Fait\naujourd'hui",
    // Pendant qu'une séance est en cours : pas de nombre, une flamme prend sa place.
    live: "Séance\nen cours",
    never: "Aucune séance\npour l'instant",
    neverValue: "—",
  },
  quickStart: {
    continueNamed: "Reprendre {name}",
    todaysWorkout: "Séance du jour",
    eyebrow: "Démarrage rapide",
    emptyWorkout: "Séance vide",
    startNamed: "Démarrer {name}",
    startEmpty: "Démarrer une séance vide",
    // La séance vide quand c'est la seule chose à démarrer : rien d'ouvert
    // aujourd'hui, rien de prévu dans le split.
    firstWorkout: "Première séance",
    firstWorkoutSub: "Vide · ajoute des exercices au fur et à mesure",
    startFirst: "Démarre ta première séance",
    emptyWorkoutSub: "Ajoute des exercices au fur et à mesure",
    // La séance prévue qui constitue tout le bloc quand il y en a une aujourd'hui.
    plannedEyebrow: "Prévue aujourd'hui",
    continueEyebrow: "Reprendre",
    fromCalendar: "Depuis ton calendrier",
    fromProgram: "Depuis {program}",
    noExercises: "Pas encore d'exercice",
    // {exercises} est common.exercises, pour que 1 exercice et 2 exercices se lisent bien.
    moreToday: "{exercises} · +{count} en plus",
    // Une séance démarrée puis mise en pause : depuis combien de temps elle dure.
    elapsed: "{minutes} min écoulées",
    startPlanned: "Démarrer la séance prévue {name}, {exercises}",
    startFailedTitle: "Impossible de démarrer la séance",
    startFailedBody: "Réessaie.",
    // Le panneau que devient le bloc pendant qu'une séance est en cours.
    live: {
      inProgress: "En cours",
      next: "Suivant",
      rest: "Repos",
      ready: "Prêt",
      restOver: "Repos terminé",
      newRecord: "Nouveau record",
      strong: "Costaud !",
      allSetsDone: "Toutes les séries faites",
      setsOfTotal: "{done} sur {total} séries",
      wellDone: "Bien joué",
      finish: "Terminer",
      // Après le nombre sur une série sans poids : « 8 rép. ».
      repsUnit: { one: "rép.", other: "rép." },
      continueResting: "Reprendre {name}, repos {time}",
    },
  },
  split: {
    eyebrow: "Ton split",
    unnamed: "Séance {number}",
    // La première semaine, avant l'affichage du split : sept points, un par jour.
    // Juste après les sept points ; la ligne en dessous dit pourquoi.
    calculating: "Calcul…",
    forming: "Prend forme après ta première semaine",
    formingA11y: "Ton split prend forme, jour {count} sur 7",
    waiting: "Apparaît au fil de tes séances répétées",
    // {exercises} et {sets} sont common.exercises et common.sets.
    meta: "{exercises} · {sets}",
    allCount: "Tout ({count})",
    openAll: "Ouvrir toutes tes séances",
    upNext: "{name}, prochaine de ton split",
  },
  workoutType: {
    workout: "Séance",
  },
  hero: {
    todaysWorkout: "Séance du jour",
    startWorkout: "Démarrer la séance",
    resumeWorkout: "Reprendre la séance",
    continueWorkout: "Continuer",
    nothingScheduled: "Rien de prévu aujourd'hui",
    restOrStart: "Repose-toi, ou lance une séance.",
    quickStart: "Démarrage rapide",
    quickStartWorkout: "Séance à démarrage rapide",
    completed: "Terminée",
    finished: "Terminée",
    finishedAt: "Terminée à {time}",
    openCompletedWorkout: "Ouvrir la séance terminée {title}",
    openPlannedWorkout: "Ouvrir la séance prévue {title}",
    upNext: "À SUIVRE",
    estimatedMinutes: "~{count} min",
    minutesShort: "{count} min",
  },
  feed: {
    title: "Fil",
    emptyTitleNoFollows: "Aucune séance à afficher pour l'instant",
    emptyTitle: "Rien de partagé pour l'instant",
    emptyBodyNoFollows:
      "Suis quelqu'un pour voir ses séances ici, ou termine une séance pour partager la tienne.",
    emptyBody: "Termine une séance et elle apparaît ici pour les personnes qui te suivent.",
    findPeople: "Trouver des personnes à suivre",
    startWorkout: "Démarrer une séance",
  },
  summary: {
    workoutSummary: "Résumé de séance",
    defaultAuthor: "Athlète FitVen",
    postOptions: "Options de la publication",
    prCount: "{count} PR",
    minutesUnit: "min",
    hoursUnit: { one: "heure", other: "heures" },
    setsAcross: "séries sur",
    exercisesUnit: { one: "exercice", other: "exercices" },
    topSets: "Meilleures séries",
    vsPersonalBest: "vs record perso",
    likePost: "Aimer la publication",
    unlikePost: "Ne plus aimer la publication",
    comments: "Commentaires",
    sharePost: "Partager la publication",
    statusUnavailable: "Statut indisponible",
    posted: "Publiée",
    notPosted: "Non publiée",
    postThisWorkout: "Publier cette séance",
    post: "Publier",
    posting: "Publication…",
    editPost: "Modifier la publication",
    reportPost: "Signaler la publication",
    deletePost: "Supprimer la publication",
    deleting: "Suppression…",
    deleteConfirmTitle: "Supprimer la publication ?",
    deleteConfirmMessage: "Seule la publication sociale est supprimée. La séance reste enregistrée.",
    deleteFailedTitle: "Impossible de supprimer la publication",
    deleteFailedMessage: "La publication n'a pas pu être supprimée.",
  },
  editNote: {
    eyebrow: "Modification de la note sur",
    placeholder: "Écris une note…",
    signInRequired: "Connecte-toi pour modifier cette publication.",
    loadFailed: "Impossible de charger cette publication.",
    saveFailedTitle: "Impossible d'enregistrer la publication",
    saveFailedMessage: "La note de la publication n'a pas pu être mise à jour.",
    saving: "Enregistrement…",
  },
  // The Home sections (design/screens/flow-home.html, H1): who is training
  // now, the friends row, your centre and the split as a fan of cards.
  sections: {
    // The friends training right now; {count} is how many.
    trainingNow: "S'entraîne en ce moment · {count}",
    friends: "Amis",
    // Under a face in the friends row: when they last trained.
    days: { one: "{count} jour", other: "{count} jours" },
    followFriendsSub: "Vois quand ils s'entraînent.",
    followMore: "Suivre plus",
    followMoreFriends: "Suis plus d'amis",
    findFriends: "Trouver des amis",
    // Under the face of a friend who is training; as short as the others there.
    now: "S'entraîne",
    // Under four empty places, with nobody followed yet.
    nobodyYet: "Suis tes amis et vois quand ils s'entraînent.",
    find: "Trouver",
    openFriend: "Ouvrir le profil de {name}, {when}",
    // Under the numbers on your centre's card. The first counts only the
    // people you follow - the app cannot see anybody else's workouts.
    friendsTrainingNow: { one: "ami s'entraîne", other: "amis s'entraînent" },
    fitvenUsers: { one: "utilise FitVen", other: "utilisent FitVen" },
    centreA11y: "Ta salle, {name}, {stats}",
    // The split cards at the bottom.
    splitCardA11y: "Commencer {name}, {exercises}, {sets}",
    showCard: "Afficher {name}",
    // Without a split: the last few workouts, each with Repeat.
    recentWorkouts: "Tes dernières séances",
    freeWorkout: "Séance libre",
    repeat: "Refaire",
    repeatA11y: "Refaire {name}",
    recentMeta: "{exercises} · {when}",
    // Nothing trained yet.
    firstWorkout: "Ta première séance",
    noWorkoutsYet: "Pas encore de séance",
    noWorkoutsYetSub: "Commence une séance vide et ajoute des exercices au fur et à mesure.",
    cheerFailed: "Ton encouragement n'a pas pu être envoyé.",
  },
  // The cards on Home (docs/HOME-WIDGETS.md).
  widgets: {
    centre: "Ta salle",
    emptyTitle: "C'est vide ici",
    emptyBody: "Choisis les widgets que tu veux voir sur l'accueil.",
    add: "Ajouter un widget",
    // On a Home with only the friends on it.
    restTitle: "Compose le reste",
    restBody: "Choisis les widgets que tu veux voir sur l'accueil.",
    start: {
      title: "Commencer une séance",
      first: "Ta première séance",
      ways: "Musculation ou marche",
      waysTreadmill: "Muscu, marche, tapis",
      running: "Séance en cours",
      paused: "En pause",
      open: "Ouvrir ta séance",
    },
    // The number is beside it, larger.
    days: {
      name: "Jours depuis la dernière",
      since: { one: "jour depuis la dernière", other: "jours depuis la dernière" },
      never: "Compte dès ta première séance",
    },
    // For a screen reader, on the picture of Home in the first start.
    preview: "Une image de l'accueil avec : {cards}",
    // What each card is called where it is added, moved and removed.
    names: {
      friends: "Amis",
      now: "S'entraîne en ce moment",
      start: "Commencer une séance",
      quick: "Ton split",
      center: "Ta salle",
      explore: "Explorer",
      days: "Jours depuis la dernière",
      steps: "Pas",
      tip: "Astuces",
    },
    tips: {
      // While Home is edited and there is no tip to show.
      none: "Une courte astuce à la fois",
      close: "Fermer l'astuce",
      edit: {
        title: "Modifie ton accueil",
        body: "Appuie longuement sur un widget",
      },
      record: {
        title: "Affiche ton record ici",
        body: "Ajoute une carte avec ta meilleure charge",
      },
      look: {
        title: "Change le style d'une carte",
        body: "Appuie longuement, puis touche l'engrenage",
      },
      split: {
        title: "Affiche ton split ici",
        body: "Tes prochaines séances en éventail",
      },
    },
    // Editing Home, and the page that adds widgets.
    edit: {
      title: "Modifier l’accueil",
      hint: "Fais glisser une carte pour la déplacer",
      done: "Terminé",
      remove: "Retirer {name}",
      removed: "Widget retiré : {name}",
      undo: "Annuler",
      snapping: "Aimanter",
      on: "Oui",
      off: "Non",
      snapOn: "L’aimantation est activée",
      snapOnSub: "Tes widgets sont alignés",
      up: "Monter",
      down: "Descendre",
      movedUp: "Déplacé vers le haut",
      movedDown: "Déplacé vers le bas",
      size: "Changer la taille",
      look: "Changer le style",
      add: "+ Ajouter",
      addA11y: "Ajouter {name}",
      sizes: { S: "Petit", W: "Large", L: "Grand" },
    },
    groups: { social: "Social", training: "Entraînement", explore: "Explorer", you: "Toi" },
    // Beside a small card on that page.
    about: {
      pr: "Ta meilleure charge sur un exercice",
      orm: "Ta meilleure série des 30 derniers jours, ramenée à une répétition",
      streak: "Depuis quand tu tiens ton objectif",
      total: "Toutes tes séances",
      followers: "Les gens qui te suivent",
    },
    now: {
      // While Home is edited and nobody is training.
      when: "S'affiche quand un ami s'entraîne",
      // On the button, after a cheer that could not be sent.
      again: "Réessayer",
      // On the button when it has been sent.
      sent: "Encouragé",
    },
    noCentre: {
      title: "Où t'entraînes-tu ?",
      body: "Vois combien utilisent FitVen dans ta salle.",
      choose: "Choisir une salle",
    },
    // In place of a card that failed; the rest of Home is still there.
    cardFailed: "Impossible d’afficher cette carte pour le moment.",
  },
};
