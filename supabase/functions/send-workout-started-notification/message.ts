// What the workout-started push says, in the language each follower chose in
// the app - everything here that decides the words, and nothing that talks to
// the network or the database, so
// scripts/test-workout-started-push-language.js runs this file in Node.
// ./index.ts connects it to the request.
//
// A follower's language is the one their phone registered its push token with
// (manage-push-token writes push_tokens.language, added by
// supabase/migrations/20261220110000_push-token-language.sql). A token from
// before that, or from an app version that does not send one, reads English -
// which is what every push said until then.
//
// The words are the app's own, kept twice. The workout type names are
// src/Localization/locales/<language>/workoutTypes.js, and the sentences are
// notifications.workoutStarted in .../<language>/notifications.js, which the
// history page draws the same row with. Which names the app wrote, and so
// may be translated, is the rule of isAppWorkoutName in
// src/Utils/workoutTypeLabel.js. The test holds all three copies to the app's.
//
// The sentences keep the workout's name apart from the grammar - "Træning
// startet: Løbebånd" - because the names are nouns of every gender and
// number, and a name somebody typed is shown exactly as they typed it.

export const LANGUAGES = ["en", "da", "sv", "nb", "de", "fr", "es"] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = "en";

// The word a workout with no name of its own is stored under: the fallback
// index.ts gives a workout with neither a label nor a type.
const GENERIC_WORKOUT_LABEL = "workout";

// Lower-case id -> key in locales/<language>/workoutTypes.js. The same table as
// WORKOUT_TYPE_KEYS in src/Utils/workoutTypeLabel.js. StrengthTraining is an
// older id for the same thing as Resistance, and gets the same name.
export const WORKOUT_TYPE_KEYS: Record<string, string> = {
  resistance: "resistance",
  strengthtraining: "resistance",
  upperbody: "upperbody",
  lowerbody: "lowerbody",
  legs: "legs",
  push: "push",
  pull: "pull",
  core: "core",
  mobility: "mobility",
  run: "run",
  walk: "walk",
  treadmill: "treadmill",
};

// The types the app names after their exercises, and what it names them,
// spelled exactly as it writes them (AUTO_NAMED_WORKOUT_TYPES and AUTO_NAMES
// in src/Utils/workoutTypeLabel.js).
export const AUTO_NAMED_WORKOUT_TYPES = ["resistance", "strengthtraining", "upperbody", "legs"];
export const AUTO_NAMES = ["Push", "Pull", "Legs", "Core", "Mobility", "Upperbody", "Lowerbody"];

// Every id spelled as the app stores it, for a workout with no type to
// compare its label with (STORED_SPELLINGS in src/Utils/workoutTypeLabel.js).
export const STORED_SPELLINGS = [
  "Resistance",
  "StrengthTraining",
  "Upperbody",
  "Lowerbody",
  "Legs",
  "Push",
  "Pull",
  "Core",
  "Mobility",
  "Run",
  "Walk",
  "Treadmill",
];

// locales/<language>/workoutTypes.js, word for word.
export const WORKOUT_TYPE_NAMES: Record<string, Record<Language, string>> = {
  resistance: {
    en: "Strength training",
    da: "Styrketræning",
    sv: "Styrketräning",
    nb: "Styrketrening",
    de: "Krafttraining",
    fr: "Musculation",
    es: "Entrenamiento de fuerza",
  },
  upperbody: {
    en: "Upper body",
    da: "Overkrop",
    sv: "Överkropp",
    nb: "Overkropp",
    de: "Oberkörper",
    fr: "Haut du corps",
    es: "Tren superior",
  },
  lowerbody: {
    en: "Lower body",
    da: "Underkrop",
    sv: "Underkropp",
    nb: "Underkropp",
    de: "Unterkörper",
    fr: "Bas du corps",
    es: "Tren inferior",
  },
  legs: {
    en: "Legs",
    da: "Ben",
    sv: "Ben",
    nb: "Ben",
    de: "Beine",
    fr: "Jambes",
    es: "Piernas",
  },
  push: {
    en: "Push",
    da: "Push",
    sv: "Push",
    nb: "Push",
    de: "Push",
    fr: "Push",
    es: "Empuje",
  },
  pull: {
    en: "Pull",
    da: "Pull",
    sv: "Pull",
    nb: "Pull",
    de: "Pull",
    fr: "Pull",
    es: "Tirón",
  },
  core: {
    en: "Core",
    da: "Core",
    sv: "Core",
    nb: "Core",
    de: "Core",
    fr: "Core",
    es: "Core",
  },
  mobility: {
    en: "Mobility",
    da: "Mobilitet",
    sv: "Rörlighet",
    nb: "Mobilitet",
    de: "Mobilität",
    fr: "Mobilité",
    es: "Movilidad",
  },
  run: {
    en: "Run",
    da: "Løb",
    sv: "Löpning",
    nb: "Løping",
    de: "Lauf",
    fr: "Course",
    es: "Carrera",
  },
  walk: {
    en: "Walk",
    da: "Gåtur",
    sv: "Promenad",
    nb: "Gåtur",
    de: "Spaziergang",
    fr: "Marche",
    es: "Caminata",
  },
  treadmill: {
    en: "Treadmill",
    da: "Løbebånd",
    sv: "Löpband",
    nb: "Tredemølle",
    de: "Laufband",
    fr: "Tapis de course",
    es: "Cinta de correr",
  },
};

// notifications.workoutStarted in locales/<language>/notifications.js, word
// for word: {name} in a title is the workout, in a body the person. `someone`
// is notifications.postLiked.someone, for an athlete with no name to show.
export const SENTENCES: Record<
  Language,
  { title: string; titleNoName: string; body: string; someone: string }
> = {
  en: {
    title: "Workout started: {name}",
    titleNoName: "Workout started",
    body: "{name} has started a workout!",
    someone: "Someone",
  },
  da: {
    title: "Træning startet: {name}",
    titleNoName: "Træning startet",
    body: "{name} har startet en træning!",
    someone: "Nogen",
  },
  sv: {
    title: "Pass startat: {name}",
    titleNoName: "Pass startat",
    body: "{name} har startat ett pass!",
    someone: "Någon",
  },
  nb: {
    title: "Økt startet: {name}",
    titleNoName: "Økt startet",
    body: "{name} har startet en økt!",
    someone: "Noen",
  },
  de: {
    title: "Workout gestartet: {name}",
    titleNoName: "Workout gestartet",
    body: "{name} hat ein Workout gestartet!",
    someone: "Jemand",
  },
  fr: {
    title: "Séance démarrée : {name}",
    titleNoName: "Séance démarrée",
    body: "{name} a démarré une séance !",
    someone: "Quelqu'un",
  },
  es: {
    title: "Entrenamiento iniciado: {name}",
    titleNoName: "Entrenamiento iniciado",
    body: "¡{name} ha empezado un entrenamiento!",
    someone: "Alguien",
  },
};

// A column a query names that the database does not have yet: 42703 from
// Postgres for a read, PGRST204 from PostgREST for a write. That column and
// only that one - another missing column is a real fault. The same reading as
// isMissingNotificationColumn in src/Services/notificationService.js.
const MISSING_COLUMN_CODES = new Set(["42703", "PGRST204"]);

type JsonRecord = Record<string, unknown>;

export type LanguageTokenRow = {
  user_id: string;
  language?: string | null;
  last_seen_at?: string | null;
};

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function fill(template: string, name: string) {
  return template.replace(/\{name\}/g, () => name);
}

/** One of the seven codes, or null for anything else. */
export function readLanguage(value: unknown): Language | null {
  const code = clean(value).toLowerCase();

  return (LANGUAGES as readonly string[]).includes(code) ? (code as Language) : null;
}

function languageOf(token: { language?: string | null }) {
  return readLanguage(token.language) ?? DEFAULT_LANGUAGE;
}

function keyFor(value: string) {
  return value ? WORKOUT_TYPE_KEYS[value.toLowerCase()] ?? null : null;
}

/**
 * Whether a workout's label is a name the app wrote rather than one somebody
 * typed: its type, for a workout nobody named, or the name a strength workout
 * is given after its exercises. Without a type, only a label spelled exactly
 * as the app stores an id counts. Ported from isAppWorkoutName in
 * src/Utils/workoutTypeLabel.js, which explains the one case it cannot tell.
 */
export function isAppWorkoutName(label: unknown, workoutType: unknown = null) {
  const text = clean(label);
  const type = clean(workoutType);

  if (!text) {
    return false;
  }

  if (!type) {
    return STORED_SPELLINGS.includes(text);
  }

  if (text.toLowerCase() === type.toLowerCase()) {
    return true;
  }

  return AUTO_NAMED_WORKOUT_TYPES.includes(type.toLowerCase()) && AUTO_NAMES.includes(text);
}

/**
 * The workout's name in `language`, or null when it has none to show: the
 * label as typed, unless the app wrote it - then its name in that language. A
 * name the app wrote for a type this list does not know, and the generic
 * "Workout", are no name: the sentence then says only that a workout started.
 * The same steps as workoutStartedName in src/Utils/notificationHistory.js.
 */
export function workoutName(label: unknown, workoutType: unknown, language: Language) {
  const type = clean(workoutType);
  const text = clean(label) || type;

  if (!text || text.toLowerCase() === GENERIC_WORKOUT_LABEL) {
    return null;
  }

  if (isAppWorkoutName(text, type)) {
    const key = keyFor(text);

    return key ? WORKOUT_TYPE_NAMES[key]?.[language] ?? null : null;
  }

  return text;
}

/** The push's title and body for one language. */
export function workoutStartedText(
  language: unknown,
  workout: { label?: unknown; type?: unknown; actorName?: unknown }
) {
  const code = readLanguage(language) ?? DEFAULT_LANGUAGE;
  const sentences = SENTENCES[code];
  const name = workoutName(workout.label, workout.type, code);
  const actorName = clean(workout.actorName) || sentences.someone;

  return {
    title: name ? fill(sentences.title, name) : sentences.titleNoName,
    body: fill(sentences.body, actorName),
  };
}

/**
 * The devices to push to, one group per language, in the order each language
 * first appears. A device without a language, or with one this list does not
 * have, is in the English group.
 */
export function groupTokensByLanguage<T extends { language?: string | null }>(tokens: T[]) {
  const groups = new Map<Language, T[]>();

  for (const token of tokens) {
    const language = languageOf(token);
    const group = groups.get(language);

    if (group) {
      group.push(token);
    } else {
      groups.set(language, [token]);
    }
  }

  return groups;
}

/**
 * Each follower's language for their history row, which is one row per
 * person however many phones they have: the language of the phone they used
 * last. Somebody with no registered phone is not in the map, and reads
 * English.
 */
export function languageByRecipient(tokens: LanguageTokenRow[]) {
  const latest = new Map<string, { seenAt: number; language: Language }>();

  for (const token of tokens) {
    if (!token?.user_id) {
      continue;
    }

    const parsed = Date.parse(String(token.last_seen_at ?? ""));
    const seenAt = Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
    const current = latest.get(token.user_id);

    if (!current || seenAt > current.seenAt) {
      latest.set(token.user_id, { seenAt, language: languageOf(token) });
    }
  }

  return new Map([...latest].map(([userId, entry]) => [userId, entry.language]));
}

export function isMissingColumnError(error: unknown, column: string) {
  const detail = (error ?? {}) as JsonRecord;
  const message = `${detail.message ?? ""} ${detail.details ?? ""} ${detail.hint ?? ""}`;

  return (
    MISSING_COLUMN_CODES.has(String(detail.code ?? "")) &&
    new RegExp(`\\b${column}\\b`).test(message)
  );
}
