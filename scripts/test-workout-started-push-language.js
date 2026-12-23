// The "workout started" push in each follower's own language: what the push
// says in all seven, how the phones are split by language, that the push and
// the history page say the same words, that the push function's copy of the
// workout types is the app's, and that the app sends its language with the
// push token and sends it again when it changes.
//
// The push function's decisions
// (supabase/functions/send-workout-started-notification/message.ts, through
// Node's own TypeScript stripping) and the app side (src/Utils/notificationHistory.js,
// and registerPushTokenForUser against a fake Supabase) are run for real. The
// two functions' wiring and the migration are read as text: nothing here talks
// to a database, so those checks are a floor, not a proof.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { pathToFileURL } = require("url");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
// Line endings differ between files and checkouts; the checks read \n.
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

const i18n = loadAppModule("src/Localization/i18n.js");
const typeLabels = loadAppModule("src/Utils/workoutTypeLabel.js");
const classification = loadAppModule("src/Utils/workoutClassification.js");
const history = loadAppModule("src/Utils/notificationHistory.js");
const LANGUAGES = i18n.SUPPORTED_LANGUAGES;
const tIn = (language) => (key, params) => i18n.translate(key, params, language);
const locale = (language, area) => loadAppModule(`src/Localization/locales/${language}/${area}.js`).default;
const sorted = (values) => [...values].sort();

(async () => {
  const message = await import(
    pathToFileURL(
      path.join(root, "supabase", "functions", "send-workout-started-notification", "message.ts")
    ).href
  );

  /* ------------------------------------- the seven languages, everywhere -- */

  assert.deepStrictEqual([...message.LANGUAGES], LANGUAGES, "the push knows the app's seven languages");
  assert.strictEqual(message.DEFAULT_LANGUAGE, i18n.DEFAULT_LANGUAGE);

  const managePushToken = read("supabase/functions/manage-push-token/index.ts");
  const functionLanguages = managePushToken.match(/const VALID_LANGUAGES = new Set\(\[([^\]]*)\]\)/);
  assert.ok(functionLanguages, "manage-push-token lists the languages it stores");
  assert.deepStrictEqual(
    functionLanguages[1].match(/"([a-z]+)"/g).map((code) => code.replace(/"/g, "")),
    LANGUAGES,
    "manage-push-token stores the app's seven languages"
  );

  const migration = read("supabase/migrations/20261220110000_push-token-language.sql");
  const sql = migration.replace(/--[^\n]*/g, "");
  const checkedLanguages = sql.match(/language is null or language in \(([^)]*)\)/);
  assert.ok(checkedLanguages, "the column is checked: null, or one of the codes");
  assert.deepStrictEqual(
    checkedLanguages[1].match(/'([a-z]+)'/g).map((code) => code.replace(/'/g, "")),
    LANGUAGES,
    "the database accepts the app's seven languages"
  );

  /* ---------------------------------------------------- the migration -- */

  assert.ok(/^\s*begin;/m.test(sql) && /^\s*commit;\s*$/m.test(sql), "the migration runs in one transaction");
  assert.ok(migration.includes("Run after 20261220090000_a-treadmill-workout-type.sql"), "the header says what it runs after");
  assert.ok(/Not run yet\./.test(migration));
  assert.ok(/BEFORE deploying the two functions/.test(migration), "the header says it goes before the functions");
  assert.ok(/alter table public\.push_tokens\s+add column if not exists language text;/.test(sql), "a nullable text column, added once");
  assert.ok(!/language text not null/.test(sql), "null is a phone that has not said");
  assert.ok(
    /if not exists \(\s*select 1\s+from pg_constraint\s+where conname = 'push_tokens_language_valid'/.test(sql),
    "the check is added only if it is not there yet"
  );

  /* ------------------------------ the workout types are the app's own -- */

  assert.deepStrictEqual(
    Object.fromEntries(
      Object.entries(message.WORKOUT_TYPE_KEYS).map(([id, key]) => [id, `workoutTypes.${key}`])
    ),
    typeLabels.WORKOUT_TYPE_KEYS,
    "the push knows the same type ids, with the same names, as src/Utils/workoutTypeLabel.js"
  );
  assert.deepStrictEqual(sorted(message.STORED_SPELLINGS), sorted(typeLabels.STORED_SPELLINGS));
  assert.deepStrictEqual(sorted(message.AUTO_NAMED_WORKOUT_TYPES), sorted(typeLabels.AUTO_NAMED_WORKOUT_TYPES));
  assert.deepStrictEqual(sorted(message.AUTO_NAMES), sorted(classification.WORKOUT_CLASSIFICATION_LABELS));

  const typeKeys = Object.keys(locale("en", "workoutTypes"));
  assert.deepStrictEqual(sorted(Object.keys(message.WORKOUT_TYPE_NAMES)), sorted(typeKeys), "a name for every type the app has");

  for (const language of LANGUAGES) {
    const names = locale(language, "workoutTypes");

    for (const key of typeKeys) {
      assert.strictEqual(
        message.WORKOUT_TYPE_NAMES[key][language],
        names[key],
        `${language}: the push calls ${key} what the app calls it`
      );
    }

    const notifications = locale(language, "notifications");
    const sentences = message.SENTENCES[language];
    assert.ok(notifications.workoutStarted, `${language}: the history page has the words`);
    assert.strictEqual(sentences.title, notifications.workoutStarted.title, `${language}: the title, word for word`);
    assert.strictEqual(sentences.titleNoName, notifications.workoutStarted.titleNoName);
    assert.strictEqual(sentences.body, notifications.workoutStarted.body);
    assert.strictEqual(sentences.someone, notifications.postLiked.someone, `${language}: "someone" is the app's word`);
  }

  /* ------------------------------------------- what the push says -- */

  const say = (language, label, type, actorName = "Bo") =>
    message.workoutStartedText(language, { label, type, actorName });

  // A treadmill workout nobody named, in all seven.
  const treadmill = {
    en: ["Workout started: Treadmill", "Bo has started a workout!"],
    da: ["Træning startet: Løbebånd", "Bo har startet en træning!"],
    sv: ["Pass startat: Löpband", "Bo har startat ett pass!"],
    nb: ["Økt startet: Tredemølle", "Bo har startet en økt!"],
    de: ["Workout gestartet: Laufband", "Bo hat ein Workout gestartet!"],
    fr: ["Séance démarrée : Tapis de course", "Bo a démarré une séance !"],
    es: ["Entrenamiento iniciado: Cinta de correr", "¡Bo ha empezado un entrenamiento!"],
  };

  for (const language of LANGUAGES) {
    const [title, body] = treadmill[language];
    assert.deepStrictEqual(say(language, "Treadmill", "Treadmill"), { title, body }, `${language}: the type, translated`);
    assert.deepStrictEqual(say(language, null, "Treadmill"), { title, body }, `${language}: no label is the type`);

    // A name somebody typed is theirs, exactly as typed - case and all.
    for (const typed of ["Morgenløb 5K", "leg day", "Run", "Push"]) {
      assert.strictEqual(
        say(language, typed, "Walk").title,
        message.SENTENCES[language].title.replace("{name}", typed),
        `${language}: "${typed}" typed on a walk stays as typed`
      );
    }

    // A type the push has no words for says only that a workout started.
    const generic = { title: message.SENTENCES[language].titleNoName, body: treadmill[language][1] };
    assert.deepStrictEqual(say(language, "Swim", "Swim"), generic, `${language}: an unknown type is no name`);
    assert.deepStrictEqual(say(language, null, "Swim"), generic);
    assert.deepStrictEqual(say(language, "Workout", null), generic, `${language}: the server's fallback is no name`);
    assert.deepStrictEqual(say(language, "workout", "Workout"), generic);
    assert.deepStrictEqual(say(language, null, null), generic);

    // No name for the athlete: the language's own "someone".
    assert.strictEqual(
      say(language, "Run", "Run", null).body,
      message.SENTENCES[language].body.replace("{name}", message.SENTENCES[language].someone)
    );
    assert.strictEqual(say(language, "Run", "Run", "  ").body, say(language, "Run", "Run", null).body);
  }

  // What the app names a strength workout after its exercises is the app's
  // too; the same word typed on a run is not.
  assert.strictEqual(say("da", "Legs", "Resistance").title, "Træning startet: Ben");
  assert.strictEqual(say("es", "Push", "StrengthTraining").title, "Entrenamiento iniciado: Empuje");
  assert.strictEqual(say("da", "Legs", "Run").title, "Træning startet: Legs");
  assert.strictEqual(say("de", "run", "Run").title, "Workout gestartet: Lauf", "the type itself, in any case");
  assert.strictEqual(say("sv", "Resistance", "Resistance").title, "Pass startat: Styrketräning");
  assert.strictEqual(say("nb", "StrengthTraining", "StrengthTraining").title, "Økt startet: Styrketrening");
  assert.strictEqual(say("fr", "Upperbody", "Upperbody").title, "Séance démarrée : Haut du corps");
  // Without a type only an id spelled as the app stores it counts.
  assert.strictEqual(say("es", "Push", null).title, "Entrenamiento iniciado: Empuje");
  assert.strictEqual(say("es", "push", null).title, "Entrenamiento iniciado: push");

  // A language the push does not have, or none: English.
  assert.deepStrictEqual(say("xx", "Run", "Run"), say("en", "Run", "Run"));
  assert.deepStrictEqual(say(null, "Run", "Run"), say("en", "Run", "Run"));
  assert.deepStrictEqual(say(" DA ", "Run", "Run"), say("da", "Run", "Run"));

  // A name is put in as it is, never read as a pattern.
  assert.strictEqual(say("en", "Run", "Run", "$& {name}").body, "$& {name} has started a workout!");

  assert.strictEqual(message.readLanguage("nb"), "nb");
  assert.strictEqual(message.readLanguage("no"), null, "only the seven codes the app sends");
  assert.strictEqual(message.readLanguage(42), null);

  /* ------------------------------------------- the phones, by language -- */

  const token = (id, userId, language, lastSeenAt = null) => ({
    id,
    user_id: userId,
    expo_push_token: `ExponentPushToken[${id}]`,
    language,
    last_seen_at: lastSeenAt,
  });
  const groups = message.groupTokensByLanguage([
    token("1", "a", "da"),
    token("2", "b", null),
    token("3", "c", "fr"),
    token("4", "d", "da"),
    token("5", "e", "xx"),
    token("6", "f", undefined),
  ]);
  assert.deepStrictEqual([...groups.keys()], ["da", "en", "fr"], "one send per language, in the order they first appear");
  assert.deepStrictEqual(groups.get("da").map((row) => row.id), ["1", "4"]);
  assert.deepStrictEqual(
    groups.get("en").map((row) => row.id),
    ["2", "5", "6"],
    "no language, or one the app does not have, is English"
  );
  assert.deepStrictEqual(groups.get("fr").map((row) => row.id), ["3"]);
  assert.strictEqual(message.groupTokensByLanguage([]).size, 0);

  // A follower's history row is one row however many phones they have: the
  // language of the phone they used last.
  const recipients = message.languageByRecipient([
    token("1", "a", "sv", "2026-12-01T10:00:00Z"),
    token("2", "a", "de", "2026-12-19T10:00:00Z"),
    token("3", "a", "es", "2026-11-01T10:00:00Z"),
    token("4", "b", "fr", null),
    token("5", "c", null, "2026-12-19T10:00:00Z"),
    token("6", "d", "nb", null),
    token("7", "d", "da", "2026-01-01T00:00:00Z"),
  ]);
  assert.strictEqual(recipients.get("a"), "de", "the phone seen last");
  assert.strictEqual(recipients.get("b"), "fr", "a phone with no time is still a phone");
  assert.strictEqual(recipients.get("c"), "en");
  assert.strictEqual(recipients.get("d"), "da", "a phone with a time beats one without");
  assert.strictEqual(recipients.has("e"), false, "nobody without a phone: English, by the caller's default");

  // The column is missing before the migration: that answer, and only that.
  assert.strictEqual(
    message.isMissingColumnError({ code: "42703", message: "column push_tokens.language does not exist" }, "language"),
    true
  );
  assert.strictEqual(
    message.isMissingColumnError(
      { code: "PGRST204", message: "Could not find the 'language' column of 'push_tokens' in the schema cache" },
      "language"
    ),
    true
  );
  assert.strictEqual(
    message.isMissingColumnError({ code: "42703", message: "column push_tokens.languages does not exist" }, "language"),
    false,
    "another missing column is a real fault"
  );
  assert.strictEqual(message.isMissingColumnError({ code: "42501", message: "permission denied: language" }, "language"), false);
  assert.strictEqual(message.isMissingColumnError(null, "language"), false);

  /* ------------------ the history page says what the push said -- */

  const startedRow = (data, actor = null) => ({
    id: "row-1",
    eventId: "event-1",
    eventType: "workout_started",
    title: "Push workout started",
    body: "Bo has started a push workout!",
    actor,
    data,
  });
  const describe = (language, data, actor) => history.describeNotification(startedRow(data, actor), tIn(language));

  assert.strictEqual(history.WORKOUT_STARTED, "workout_started");

  // Every label the server can send, with every type, in every language.
  // The server's label is never empty: no label is the type, and neither is
  // "Workout" (getWorkoutLabel in the function).
  const labels = [
    ...typeLabels.STORED_SPELLINGS,
    "run",
    "UPPERBODY",
    "Workout",
    "Swim",
    "Morgenløb 5K",
    "leg day",
    "Push workout",
  ];
  const types = [null, ...typeLabels.STORED_SPELLINGS, "Swim"];

  for (const language of LANGUAGES) {
    for (const label of labels) {
      for (const type of types) {
        assert.deepStrictEqual(
          describe(language, { workoutLabel: label, workoutType: type, actorName: "Bo" }),
          say(language, label, type, "Bo"),
          `${language}: "${label}" on ${type}: the history row and the push agree`
        );
      }
    }

    for (const type of typeLabels.STORED_SPELLINGS) {
      assert.deepStrictEqual(
        describe(language, { workoutLabel: null, workoutType: type, actorName: "Bo" }),
        say(language, null, type, "Bo"),
        `${language}: no label on ${type}`
      );
    }
  }

  // A row from before this change: the type and label were always in data;
  // the athlete is the profile as it is now.
  assert.deepStrictEqual(
    describe("da", { workoutType: "Resistance", workoutLabel: "Resistance" }, { displayName: "Bo B." }),
    { title: "Træning startet: Styrketræning", body: "Bo B. har startet en træning!" }
  );
  assert.strictEqual(
    describe("en", { workoutType: "Run", workoutLabel: "Run", actorName: "Bo" }, { displayName: "Bo B." }).body,
    "Bo B. has started a workout!",
    "the profile as it is now wins over the name written down"
  );
  assert.deepStrictEqual(
    describe("fr", { workoutType: null, workoutLabel: "Workout" }, { displayName: "Bo" }),
    { title: "Séance démarrée", body: "Bo a démarré une séance !" },
    "the server's generic label is no name"
  );

  // Without what it takes to say it, the row is shown as the server wrote it.
  const stored = { title: "Push workout started", body: "Bo has started a push workout!" };
  assert.deepStrictEqual(describe("da", {}, { displayName: "Bo" }), stored, "no workout in data");
  assert.deepStrictEqual(describe("da", { cheers: true }, { displayName: "Bo" }), stored);
  assert.deepStrictEqual(describe("da", { workoutType: "Run", workoutLabel: "Run" }, null), stored, "nobody to name");
  assert.deepStrictEqual(describe("da", undefined, null), stored);

  /* ------------------------------------------------ the push function -- */

  const workoutFunction = read("supabase/functions/send-workout-started-notification/index.ts");
  assert.ok(/from "\.\/message\.ts"/.test(workoutFunction), "the words come from message.ts");
  assert.ok(!/getIndefiniteArticle|has started \$\{/.test(workoutFunction), "no English sentence is built in index.ts any more");

  const selectTokens = workoutFunction.match(/async function selectRecipientPushTokens[\s\S]*?\n}\n/);
  assert.ok(selectTokens, "the followers' phones are read in one place");
  assert.ok(/"id, user_id, expo_push_token, language, last_seen_at"/.test(selectTokens[0]), "with their language");
  assert.ok(
    /isMissingColumnError\(withLanguage\.error, "language"\)[\s\S]*select\("id, user_id, expo_push_token, last_seen_at"\)/.test(selectTokens[0]),
    "before the migration, asked again without the column: the push still goes, in English"
  );
  assert.ok(/selectRecipientPushTokens\(supabase, filteredRecipientIds\)/.test(workoutFunction));
  assert.ok(
    /languageByRecipient\(registeredTokens\)[\s\S]*\.from\("notification_inbox"\)[\s\S]*recipientLanguages\.get\(recipientId\) \?\? DEFAULT_LANGUAGE/.test(workoutFunction),
    "each history row in its reader's language"
  );
  assert.ok(
    /\.from\("notification_inbox"\)[\s\S]*if \(inboxError\)[\s\S]*if \(tokensError\)/.test(workoutFunction),
    "the history row is written even when the phones could not be read"
  );
  assert.ok(
    /for \(const \[language, languageTokens\] of groupTokensByLanguage\(tokens\)\)[\s\S]{0,120}sendExpoPushes\(languageTokens, \{\s*\.\.\.message,\s*\.\.\.textFor\(language\),/.test(workoutFunction),
    "one send per language, after the athlete's own phones are taken out"
  );
  assert.ok(
    /addedRecipientTokens\.add\(token\.expo_push_token\)[\s\S]*groupTokensByLanguage\(tokens\)/.test(workoutFunction),
    "grouped after the filter"
  );
  for (const field of ["workoutType: workout.workout_type ?? null", "workoutLabel,", "actorName,"]) {
    assert.ok(workoutFunction.includes(field), `data carries ${field.split(":")[0].replace(",", "")} for the history page`);
  }
  assert.ok(
    /label: workoutLabel,\s*type: workout\.workout_type \?\? null,/.test(workoutFunction),
    "the push is worded from exactly what data carries, so the page can say the same"
  );

  /* ------------------------------------------------ manage-push-token -- */

  assert.ok(/const language = normalizeLanguage\(payload\.language\);/.test(managePushToken));
  assert.ok(
    /language \? \{ \.\.\.row, language \} : row/.test(managePushToken),
    "an app that sends no language never clears the stored one"
  );
  assert.ok(
    /upsertError && language && isMissingLanguageColumn\(upsertError\)[\s\S]{0,120}upsertToken\(row\)/.test(managePushToken),
    "before the migration, the phone is still registered"
  );
  assert.ok(/onConflict: "user_id,expo_push_token"/.test(managePushToken));

  /* ------------------------------ the app sends its language -- */

  const registrationSync = read("src/Sync/PushNotificationRegistrationSync.js");
  assert.ok(
    /subscribeToLanguage\(\(\) => \{\s*runRegistration\(\);\s*\}\)/.test(registrationSync),
    "a change of language registers the phone again"
  );

  const invoked = [];
  const fakeSupabase = {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "t" } }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from() {
      throw new Error("registration reached for a table");
    },
    rpc: async () => ({ data: null, error: null }),
    functions: {
      invoke: async (name, options) => {
        invoked.push({ name, body: options?.body });
        return { data: { tokenId: "row-1", enabled: true, expoPushToken: "ExponentPushToken[phone]" }, error: null };
      },
    },
  };

  loadAppModule.stubModule("@supabase/supabase-js", { createClient: () => fakeSupabase, processLock: () => {} });
  loadAppModule.stubModule("react-native", {
    Platform: { OS: "android" },
    AppState: { addEventListener: () => ({ remove() {} }) },
    I18nManager: {},
    NativeModules: {},
  });
  loadAppModule.stubModule("@react-native-async-storage/async-storage", {
    __esModule: true,
    default: {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
      getAllKeys: async () => [],
      multiRemove: async () => {},
    },
  });
  loadAppModule.stubModule("expo-notifications", {
    setNotificationHandler() {},
    getPermissionsAsync: async () => ({ status: "granted" }),
    requestPermissionsAsync: async () => ({ status: "granted" }),
    setNotificationChannelAsync: async () => {},
    getExpoPushTokenAsync: async () => ({ data: "ExponentPushToken[phone]" }),
    AndroidImportance: { HIGH: 4 },
  });
  loadAppModule.stubModule("expo-constants", {
    __esModule: true,
    default: { expoConfig: { extra: { eas: { projectId: "project" } } } },
  });
  loadAppModule.stubModule("react-native-url-polyfill/auto", {});
  loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
  loadAppModule.stubModule("expo-secure-store", {});

  const warn = console.warn;
  console.warn = () => {};
  const notifications = loadAppModule("src/Services/notificationService.js");
  // The same instance the service reads: loading the stubs cleared the cache.
  const liveI18n = loadAppModule("src/Localization/i18n.js");

  try {
    for (const language of ["da", "fr", "en"]) {
      liveI18n.setLanguage(language);
      const result = await notifications.registerPushTokenForUser({ user: { id: "user-1" } });

      assert.strictEqual(result.skipped, false);
      assert.deepStrictEqual(
        invoked.at(-1),
        {
          name: "manage-push-token",
          body: { action: "register", expoPushToken: "ExponentPushToken[phone]", platform: "android", language },
        },
        `the registration says ${language}`
      );
    }
  } finally {
    console.warn = warn;
    liveI18n.setLanguage("en");
  }

  console.log("Workout-started push language checks passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
