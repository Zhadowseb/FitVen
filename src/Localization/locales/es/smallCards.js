// Las cinco tarjetas pequeñas de Inicio. Mismas claves que ../en/smallCards.js.
export default {
  title: {
    pr: "Mi récord",
    orm: "1RM estimado",
    streak: "Semanas seguidas",
    total: "Entrenos en total",
    followers: "Seguidores",
  },
  kg: "kg",
  oneRepMax: "1RM",
  kgOneRepMax: "kg 1RM",
  chooseExercise: "Elige un ejercicio",
  noRecord: "Aún sin récord",
  afterFirstSet: "Llega tras tu primera serie",
  oneRepMaxAfterFirstSet: "1RM tras tu primera serie",
  noRecentSet: "Sin series en 30 días",
  followersOffline: "Se muestra con conexión",
  // {set} is "90×6".
  fromSet: "1RM en kg · de {set}",
  toGo: "{left} para {goal}",
  firstGoal: "Primera meta: {goal}",

  a11y: {
    pr: "Mi récord, {name}, {weight} kilos",
    prEmpty: "Mi récord, {name}, aún sin récord",
    orm: "1RM estimado, {name}, {value} kilos, a partir de {weight} kilos por {reps}",
    ormEmpty: "1RM estimado, {name}, llega tras tu primera serie",
    ormNoRecentSet: "1RM estimado, {name}, sin series en 30 días",
    streak: {
      one: "{weeks} semana seguida, {done} de {goal} entrenamientos esta semana",
      other: "{weeks} semanas seguidas, {done} de {goal} entrenamientos esta semana",
    },
    total: {
      one: "{total} entrenamiento en total",
      other: "{total} entrenamientos en total",
    },
    followers: { one: "{total} seguidor", other: "{total} seguidores" },
    followersFresh: { one: ", {fresh} nuevo", other: ", {fresh} nuevos" },
    choose: "{title}, elige un ejercicio",
    offline: "{title}, se muestra con conexión",
  },

  // The gear on a card and the sheet it opens.
  settings: {
    open: "Ajustes de {title}",
    onlyThisCard: "Solo para esta tarjeta",
    exercise: "Ejercicio",
    look: "Aspecto",
    lookA11y: "{name}, {position} de {count}",
  },
  looks: {
    pr: { A: "Disco", B: "Medalla", C: "Regla", D: "Levantador", E: "Rayos" },
    orm: { A: "Bloque", B: "Puntos", C: "Arco", D: "Montaña", E: "Número relleno" },
    streak: { A: "Cadena", B: "Ola", C: "Planta", D: "Hoguera", E: "Carretera" },
    total: { A: "Contador", B: "Próxima meta", C: "Tarjeta perforada", D: "Dorsal", E: "Panel de luces" },
    followers: { A: "Caras", B: "Anillos", C: "Público", D: "Fotos", E: "Muro" },
  },
  exercises: {
    title: "Elegir ejercicio",
    search: "Busca un ejercicio",
    withRecord: "Con récord",
    withoutRecord: "Aún sin récord",
    afterFirstRecord: "Podrás elegirlo tras tu primer récord",
    choose: "Elegir",
    add: "+ Añadir",
    chosen: "Elegido",
    onHome: "En Inicio",
    none: "Ningún ejercicio coincide con tu búsqueda",
    chooseA11y: "Elegir {name}",
    addA11y: "Añadir {name}",
  },
};
