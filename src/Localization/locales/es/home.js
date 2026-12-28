// Pantalla de inicio: saludo, franja de la semana, la tarjeta principal de hoy, el
// feed de resúmenes de entrenamiento y el editor de notas que abre.
export default {
  couldNotLoad: "No se pudo cargar tu entrenamiento.",
  retry: "Reintentar",
  // Mayúsculas literales: el estilo de la franja de la semana no cambia la capitalización.
  weekdays: {
    mon: "LUN",
    tue: "MAR",
    wed: "MIÉ",
    thu: "JUE",
    fri: "VIE",
    sat: "SÁB",
    sun: "DOM",
  },
  snapshotLoadFailed:
    "No se pudo cargar el entrenamiento de hoy. Comprueba tu conexión e inténtalo de nuevo.",
  circleLoadFailed: "No se pudo cargar tu círculo.",
  backgroundPost: {
    posting: "Publicando tu entrenamiento en segundo plano…",
    posted: "Tu entrenamiento está publicado",
    failed: "No se pudo publicar tu entrenamiento.",
    interrupted: "La publicación se interrumpió al cerrarse la app.",
    tookTooLong: "La subida tardó demasiado.",
    retry: "Reintentar",
    dismiss: "Descartar",
  },
  greeting: {
    morning: "Buenos días",
    afternoon: "Buenas tardes",
    evening: "Buenas tardes",
    night: "Buenas noches",
    withName: "{greeting}, {name}",
    openActiveProgram: "Abrir el programa activo {name}",
    noActiveProgram: "Ningún programa activo. Abrir el calendario de entrenamientos",
    openNotifications: "Abrir notificaciones",
    openProfile: "Abrir tu perfil",
  },
  daysSince: {
    days: "Días desde\nel último",
    today: "Entrenado\nhoy",
    // Mientras corre un entrenamiento: sin número, lo sustituye un fuego.
    live: "Entrenando\nahora",
    never: "Sin entrenos\naún",
    neverValue: "—",
  },
  quickStart: {
    continueNamed: "Continuar {name}",
    todaysWorkout: "Entrenamiento de hoy",
    eyebrow: "Inicio rápido",
    emptyWorkout: "Entrenamiento vacío",
    startNamed: "Empezar {name}",
    startEmpty: "Empezar un entrenamiento vacío",
    // El entrenamiento vacío cuando es lo único que se puede empezar: nada abierto
    // hoy, nada pendiente en la rutina.
    firstWorkout: "Primer entrenamiento",
    firstWorkoutSub: "Vacío · añade ejercicios sobre la marcha",
    startFirst: "Empieza tu primer entrenamiento",
    emptyWorkoutSub: "Añade ejercicios sobre la marcha",
    // El entrenamiento planificado que es todo el bloque cuando hay uno hoy.
    plannedEyebrow: "Planificado para hoy",
    continueEyebrow: "Continuar",
    fromCalendar: "De tu calendario",
    fromProgram: "De {program}",
    noExercises: "Aún no hay ejercicios",
    // {exercises} es common.exercises, así que 1 ejercicio y 2 ejercicios se leen bien.
    moreToday: "{exercises} · +{count} más",
    // Un entrenamiento empezado y en pausa: cuánto lleva en marcha.
    elapsed: "{minutes} min en curso",
    startPlanned: "Empezar el entrenamiento planificado {name}, {exercises}",
    startFailedTitle: "No se pudo empezar el entrenamiento",
    startFailedBody: "Inténtalo de nuevo.",
    // El panel en que se convierte el bloque mientras corre un entrenamiento.
    live: {
      inProgress: "En curso",
      next: "Siguiente",
      rest: "Descanso",
      ready: "Listo",
      restOver: "Descanso terminado",
      newRecord: "Récord nuevo",
      strong: "¡Fuerte!",
      allSetsDone: "Todas las series hechas",
      setsOfTotal: "{done} de {total} series",
      wellDone: "Bien hecho",
      finish: "Terminar",
      // Después del número en una serie sin peso: "8 reps".
      repsUnit: { one: "rep", other: "reps" },
      continueResting: "Continuar {name}, descanso {time}",
    },
  },
  split: {
    eyebrow: "Tu rutina",
    unnamed: "Sesión {number}",
    // La primera semana, antes de mostrar la rutina: siete puntos, uno al día.
    // Justo después de los siete puntos; la línea de debajo dice por qué.
    calculating: "Calculando…",
    forming: "Toma forma tras tu primera semana",
    formingA11y: "Tu rutina va tomando forma, día {count} de 7",
    waiting: "Aparece a medida que repites tus entrenamientos",
    // {exercises} y {sets} son common.exercises y common.sets.
    meta: "{exercises} · {sets}",
    allCount: "Todos ({count})",
    openAll: "Abrir todos tus entrenamientos",
    upNext: "{name}, el siguiente de tu rutina",
  },
  workoutType: {
    workout: "Entrenamiento",
  },
  hero: {
    todaysWorkout: "Entrenamiento de hoy",
    startWorkout: "Empezar entrenamiento",
    resumeWorkout: "Reanudar entrenamiento",
    continueWorkout: "Continuar",
    nothingScheduled: "Nada programado para hoy",
    restOrStart: "Descansa o empieza un entrenamiento.",
    quickStart: "Inicio rápido",
    quickStartWorkout: "Entrenamiento de inicio rápido",
    completed: "Completado",
    finished: "Terminado",
    finishedAt: "Terminado a las {time}",
    openCompletedWorkout: "Abrir el entrenamiento completado {title}",
    openPlannedWorkout: "Abrir el entrenamiento planificado {title}",
    upNext: "A CONTINUACIÓN",
    estimatedMinutes: "~{count} min",
    minutesShort: "{count} min",
  },
  feed: {
    title: "Feed",
    emptyTitleNoFollows: "Aún no hay entrenamientos que mostrar",
    emptyTitle: "Aún no se ha compartido nada",
    emptyBodyNoFollows:
      "Sigue a alguien para ver aquí sus entrenamientos, o termina un entrenamiento para compartir el tuyo.",
    emptyBody: "Termina un entrenamiento y aparecerá aquí para quienes te siguen.",
    findPeople: "Buscar gente a quien seguir",
    startWorkout: "Empezar un entrenamiento",
  },
  summary: {
    workoutSummary: "Resumen del entrenamiento",
    defaultAuthor: "Atleta de FitVen",
    postOptions: "Opciones de la publicación",
    prCount: "{count} PR",
    minutesUnit: "min",
    hoursUnit: { one: "hora", other: "horas" },
    setsAcross: "series en",
    exercisesUnit: { one: "ejercicio", other: "ejercicios" },
    topSets: "Mejores series",
    vsPersonalBest: "vs. mejor marca personal",
    likePost: "Dar me gusta",
    unlikePost: "Quitar me gusta",
    comments: "Comentarios",
    sharePost: "Compartir publicación",
    statusUnavailable: "Estado no disponible",
    posted: "Publicado",
    notPosted: "Sin publicar",
    postThisWorkout: "Publicar este entrenamiento",
    post: "Publicar",
    posting: "Publicando...",
    editPost: "Editar publicación",
    reportPost: "Denunciar publicación",
    deletePost: "Eliminar publicación",
    deleting: "Eliminando...",
    deleteConfirmTitle: "¿Eliminar publicación?",
    deleteConfirmMessage: "Esto solo elimina la publicación social. El entrenamiento sigue guardado.",
    deleteFailedTitle: "No se pudo eliminar la publicación",
    deleteFailedMessage: "No se pudo eliminar la publicación.",
  },
  editNote: {
    eyebrow: "Editando la nota de",
    placeholder: "Escribe una nota...",
    signInRequired: "Inicia sesión para editar esta publicación.",
    loadFailed: "No se pudo cargar esta publicación.",
    saveFailedTitle: "No se pudo guardar la publicación",
    saveFailedMessage: "No se pudo actualizar la nota de la publicación.",
    saving: "Guardando...",
  },
  // The Home sections (design/screens/flow-home.html, H1): who is training
  // now, the friends row, your centre and the split as a fan of cards.
  sections: {
    // The friends training right now; {count} is how many.
    trainingNow: "Entrenando ahora · {count}",
    friends: "Amigos",
    // Under a face in the friends row: when they last trained.
    days: { one: "{count} día", other: "{count} días" },
    followFriendsSub: "Mira cuándo entrenan.",
    followMore: "Seguir a más",
    followMoreFriends: "Sigue a más amigos",
    findFriends: "Buscar amigos",
    // Under the face of a friend who is training; as short as the others there.
    now: "Entrenando",
    // Under four empty places, with nobody followed yet.
    nobodyYet: "Sigue a tus amigos y mira cuándo entrenan.",
    find: "Buscar",
    openFriend: "Abrir el perfil de {name}, {when}",
    // Under the numbers on your centre's card. The first counts only the
    // people you follow - the app cannot see anybody else's workouts.
    friendsTrainingNow: { one: "amigo entrenando ahora", other: "amigos entrenando ahora" },
    fitvenUsers: { one: "usa FitVen", other: "usan FitVen" },
    centreA11y: "Tu gimnasio, {name}, {stats}",
    // The split cards at the bottom.
    splitCardA11y: "Empezar {name}, {exercises}, {sets}",
    showCard: "Mostrar {name}",
    // Without a split: the last few workouts, each with Repeat.
    recentWorkouts: "Tus últimos entrenamientos",
    freeWorkout: "Entrenamiento libre",
    repeat: "Repetir",
    repeatA11y: "Repetir {name}",
    recentMeta: "{exercises} · {when}",
    // Nothing trained yet.
    firstWorkout: "Tu primer entrenamiento",
    noWorkoutsYet: "Aún no hay entrenamientos",
    noWorkoutsYetSub: "Empieza un entrenamiento vacío y añade ejercicios sobre la marcha.",
    cheerFailed: "No se pudo enviar tu ánimo.",
  },
  // The cards on Home (docs/HOME-WIDGETS.md).
  widgets: {
    centre: "Tu gimnasio",
    emptyTitle: "Aquí no hay nada",
    emptyBody: "Elige los widgets que quieres ver en Inicio.",
    add: "Añadir widget",
    // On a Home with only the friends on it.
    restTitle: "Crea el resto a tu gusto",
    restBody: "Elige los widgets que quieres ver en Inicio.",
    start: {
      title: "Empezar a entrenar",
      first: "Empieza tu primer entreno",
      ways: "Fuerza o caminata",
      waysTreadmill: "Fuerza, caminata, cinta",
      running: "Entreno en curso",
      paused: "En pausa",
      open: "Abre tu entreno",
    },
    // The number is beside it, larger.
    days: {
      name: "Días desde el último",
      since: { one: "día desde el último", other: "días desde el último" },
      never: "Cuenta desde tu primer entreno",
    },
    // For a screen reader, on the picture of Home in the first start.
    preview: "Una imagen de Inicio con: {cards}",
    // What each card is called where it is added, moved and removed.
    names: {
      friends: "Amigos",
      now: "Entrenando ahora",
      start: "Empezar a entrenar",
      quick: "Tu split",
      center: "Tu gimnasio",
      explore: "Explorar",
      days: "Días desde el último",
      steps: "Pasos",
      tip: "Consejos",
    },
    tips: {
      // While Home is edited and there is no tip to show.
      none: "Un consejo corto cada vez",
      close: "Cerrar consejo",
      edit: {
        title: "Edita tu Inicio",
        body: "Mantén pulsado un widget para editar",
      },
      record: {
        title: "Muestra aquí tu récord",
        body: "Añade una tarjeta con tu mejor marca",
      },
      look: {
        title: "Cambia el aspecto de una tarjeta",
        body: "Mantenla pulsada y toca el engranaje",
      },
      split: {
        title: "Muestra aquí tu split",
        body: "Tus próximos entrenos en abanico",
      },
    },
    // Editing Home, and the page that adds widgets.
    edit: {
      title: "Editar inicio",
      hint: "Mantén pulsada una tarjeta y muévela",
      done: "Listo",
      remove: "Quitar {name}",
      removed: "Se ha quitado: {name}",
      undo: "Deshacer",
      snapping: "Ajuste",
      on: "Sí",
      off: "No",
      snapOn: "El ajuste está activado",
      snapOnSub: "Tus widgets están alineados",
      up: "Subir",
      down: "Bajar",
      movedUp: "Movido hacia arriba",
      movedDown: "Movido hacia abajo",
      size: "Cambiar tamaño",
      look: "Cambiar aspecto",
      add: "+ Añadir",
      addA11y: "Añadir {name}",
      sizes: { S: "Mini", W: "Ancho", L: "Grande" },
    },
    groups: { social: "Social", training: "Entreno", explore: "Explorar", you: "Tú" },
    // Beside a small card on that page.
    about: {
      pr: "Tu mejor marca en un ejercicio",
      orm: "Tu mejor serie de los últimos 30 días, calculada a una repetición",
      streak: "Cuánto tiempo llevas cumpliendo tu objetivo",
      total: "Todos tus entrenos",
      followers: "Quienes te siguen",
    },
    now: {
      // While Home is edited and nobody is training.
      when: "Aparece cuando un amigo entrena",
      // On the button, after a cheer that could not be sent.
      again: "Reintentar",
      // On the button when it has been sent.
      sent: "Has animado",
    },
    noCentre: {
      title: "¿Dónde entrenas?",
      body: "Mira cuántos usan FitVen en tu gimnasio.",
      choose: "Elegir gimnasio",
    },
    // In place of a card that failed; the rest of Home is still there.
    cardFailed: "Esta tarjeta no se puede mostrar ahora.",
  },
};
