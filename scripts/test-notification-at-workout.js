// The phone's question about notifications at the first strength workout, and that the
// workout never notices it.
//
// The rest-is-over sound, and on Android the lock-screen card, need the permission. The
// question used to come at login; now the running workout brings it, from
// liveWorkoutService, which reads the database and so does not care which screen started
// it. The real services run here on the real tables, against a phone that answers as the
// installed expo-notifications does (lib/notificationPhone.js) and a native card that, on
// Android, is only shown with the permission.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");
const { createPhone, notificationsOn } = require("./lib/notificationPhone");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const now = () => Math.trunc(Date.now() / 1000);
// The card is drawn 300 ms after the last change.
const settle = (ms = 420) => new Promise((resolve) => setTimeout(resolve, ms));

function createDatabase(schemas) {
  const sqlite = new DatabaseSync(":memory:");
  const bind = (params = []) =>
    (Array.isArray(params) ? params : [params]).map((value) =>
      value === undefined ? null : typeof value === "boolean" ? Number(value) : value
    );

  schemas.forEach((sql) => sqlite.exec(sql));
  return {
    databasePath: "test-notification-at-workout",
    sqlite,
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, params) => {
      const result = sqlite.prepare(sql).run(...bind(params));

      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getAllAsync: async (sql, params) => sqlite.prepare(sql).all(...bind(params)),
    getFirstAsync: async (sql, params) => sqlite.prepare(sql).get(...bind(params)) ?? null,
    isInTransactionAsync: async () => Boolean(sqlite.isTransaction),
  };
}

/** The app opened on this phone, with `type` as today's workout: two sets, 120 s of rest. */
function open(phone, { type = "Resistance", db = null, hasCard = true, storage = new Map() } = {}) {
  const card = { shown: null };
  const reminders = new Map();
  const appState = { currentState: "active", listeners: new Set() };
  const show = (json) => {
    const isSeen = phone.os === "ios" || phone.granted;

    card.shown = isSeen ? JSON.parse(json) : null;
    return isSeen;
  };

  phone.onActive = () => appState.listeners.forEach((listener) => listener("active"));
  loadAppModule.stubModule("expo", {
    requireOptionalNativeModule: () =>
      hasCard
        ? {
            isSupported: () => true,
            start: async (json) => show(json),
            update: async (json) => show(json),
            end: async () => void (card.shown = null),
            drainActions: async () => "[]",
            addListener: () => ({ remove() {} }),
          }
        : null,
  });
  loadAppModule.stubModule("react-native", {
    Platform: { OS: phone.os },
    AppState: {
      get currentState() {
        return appState.currentState;
      },
      addEventListener: (_, listener) => {
        appState.listeners.add(listener);
        return { remove: () => appState.listeners.delete(listener) };
      },
    },
    I18nManager: {},
    NativeModules: {},
  });
  loadAppModule.stubModule("@react-native-async-storage/async-storage", {
    __esModule: true,
    default: {
      getItem: async (key) => storage.get(key) ?? null,
      setItem: async (key, value) => void storage.set(key, String(value)),
      removeItem: async (key) => void storage.delete(key),
      getAllKeys: async () => [...storage.keys()],
      multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
    },
  });
  loadAppModule.stubModule(
    "expo-notifications",
    notificationsOn(phone, {
      scheduleNotificationAsync: async ({ trigger }) => {
        const id = `n${reminders.size + 1}`;

        reminders.set(id, trigger.date.getTime() / 1000);
        return id;
      },
      cancelScheduledNotificationAsync: async (id) => void reminders.delete(id),
      SchedulableTriggerInputTypes: { DATE: "date" },
    })
  );
  loadAppModule.stubModule("expo-constants", { __esModule: true, default: {} });
  loadAppModule.stubModule("@supabase/supabase-js", {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        startAutoRefresh() {},
        stopAutoRefresh() {},
      },
    }),
    processLock: () => {},
  });
  loadAppModule.stubModule("expo-location", {
    getForegroundPermissionsAsync: async () => ({ granted: false, canAskAgain: false }),
    Accuracy: {},
  });
  for (const name of [
    "react-native-url-polyfill/auto",
    "expo-sqlite/localStorage/install",
    "expo-secure-store",
  ]) {
    loadAppModule.stubModule(name, {});
  }

  const live = loadAppModule("src/Services/liveWorkoutService.js");
  const notifications = loadAppModule("src/Services/notificationService.js");
  const workouts = loadAppModule("src/Services/workoutService.js");
  const lifting = loadAppModule("src/Services/weightliftingService.js");
  const rest = loadAppModule("src/Utils/restTimerEvents.js");

  if (db === null) {
    db = createDatabase([
      loadAppModule("src/Database/schema/program.js").programSchemaSql,
      loadAppModule("src/Database/schema/weightlifting.js").weightliftingSchemaSql,
    ]);
    db.sqlite
      .prepare(
        `INSERT INTO Workout_Type_Instance (workout_id, day_id, date, workout_type, label, done, is_active)
         VALUES (7, 1, '2026-12-27', ?, 'Push', 0, 0)`
      )
      .run(type);
    db.sqlite.exec(`
      INSERT INTO Exercise_Instance (exercise_instance_id, workout_type_instance_id, exercise_name, exercise_order, sets)
      VALUES (1, 7, 'Bench Press', 1, 2);
      INSERT INTO "Set" (sets_id, exercise_instance_id, set_number, weight, reps, pause, done, sync_version)
      VALUES (71, 1, 1, 100, 5, 120, 0, 0), (72, 1, 2, 100, 5, 120, 0, 0);
    `);
  }

  const stop = live.startLiveWorkoutController(db);

  return {
    db,
    card,
    reminders,
    storage,
    appState,
    rest,
    live,
    notifications,
    // The two writes every start is (Resistance.js, and the button in the middle of the menu).
    async start() {
      const startTime = now();

      await workouts.setWorkoutOriginalStartTime(db, { workoutId: 7, startTime });
      await workouts.persistWorkoutTimerState(db, { workoutId: 7, timerStart: startTime, elapsedTime: 0 });
    },
    pause: () => workouts.persistWorkoutTimerState(db, { workoutId: 7, timerStart: null, elapsedTime: 60 }),
    resume: () => workouts.persistWorkoutTimerState(db, { workoutId: 7, timerStart: now(), elapsedTime: 60 }),
    async tickFirstSet() {
      await lifting.updateStrengthSetDone(db, { workoutId: 7, setId: 71, done: 1 });
      return rest.startActiveRestTimer({ workoutId: 7, setId: 71, durationSeconds: 120, startedAt: now() });
    },
    row: () => db.sqlite.prepare("SELECT * FROM Workout_Type_Instance WHERE workout_id = 7").get(),
    set: () => db.sqlite.prepare('SELECT * FROM "Set" WHERE sets_id = 71').get(),
    close() {
      stop();
      rest.clearActiveRestTimer();
      appState.listeners.clear();
    },
  };
}

/** Fails when what it is given has not finished by itself in a second. */
const inTime = (promise, what) =>
  Promise.race([promise, settle(1000).then(() => assert.fail(`${what} waits for the answer`))]);

const tests = [];
const test = (name, run) => tests.push([name, run]);

const unanswered = {
  "stands open": (phone) => (phone.answers = ["never"]),
  "is closed without an answer": (phone) => (phone.answers = ["no"]),
  "fails": (phone) => (phone.request = async () => { throw new Error("no activity"); }),
  "cannot even be looked up": (phone) => (phone.read = () => { throw new Error("no answer"); }),
};

for (const os of ["android", "ios"]) {
  for (const [how, arrange] of Object.entries(unanswered)) {
    test(`${os}: the workout, its clock, the first set and the rest run while the question ${how}`, async () => {
      const phone = createPhone({ os });
      arrange(phone);
      const app = open(phone);

      await settle();
      await inTime(app.start(), "the start");
      assert.ok(app.row().original_start_time && app.row().timer_start, "started, and the clock runs");
      await settle();
      const timer = await inTime(app.tickFirstSet(), "the first set");
      assert.equal(app.set().done, 1);
      assert.equal(app.rest.getActiveRestTimer().endsAt, timer.endsAt);
      await settle();
      // The iPhone's card needs no permission, so it must have gone on all along.
      assert.equal(app.card.shown?.totals.done ?? null, os === "ios" ? 1 : null);
      await inTime(app.pause(), "a pause");
      await settle();
      await inTime(app.resume(), "going on");
      assert.ok(app.row().timer_start);
      app.close();
    });
  }

  test(`${os}: after a yes the sound and the card come on by themselves in the same workout`, async () => {
    const phone = createPhone({ os });
    const app = open(phone);
    let answer;

    phone.request = () => {
      phone.requests += 1;
      return new Promise((resolve) => (answer = resolve));
    };
    await settle();
    await app.start();
    await settle();
    assert.equal(phone.requests, 1);
    const timer = await app.tickFirstSet();
    await settle();
    assert.equal(app.reminders.size, 0);
    assert.equal(app.card.shown === null, os === "android");

    // The answer, without the app being told that it is active again.
    phone.granted = true;
    answer(phone.read());
    await settle();
    assert.deepEqual([...app.reminders.values()], [timer.endsAt], "the rest that is running gets its sound");
    assert.equal(app.card.shown.workoutId, "7");
    assert.ok(app.card.shown.rest);
    app.close();
  });
}

test("allowed by a follow, or in the phone's settings, in the middle of a workout: the same", async () => {
  const phone = createPhone({ answers: ["no"] });
  const app = open(phone);

  await app.start();
  await settle();
  const timer = await app.tickFirstSet();
  await settle();
  assert.equal(app.reminders.size, 0);
  phone.granted = true;
  phone.onActive();
  await settle();
  assert.deepEqual([...app.reminders.values()], [timer.endsAt]);
  assert.equal(app.card.shown.workoutId, "7");
  phone.onActive();
  await settle();
  assert.equal(app.reminders.size, 1, "and coming back again does not double it");
  app.close();
});

test("one question for the whole workout, and none for the next", async () => {
  const phone = createPhone({ answers: ["no", "no"] });
  let app = open(phone);

  await app.start();
  await settle();
  await app.tickFirstSet();
  await app.pause();
  await settle();
  await app.resume();
  phone.onActive();
  await settle();
  app.close();
  app = open(phone);
  await app.start();
  await settle();
  assert.equal(phone.requests, 1);
  app.close();
});

test("a follow and a workout at the same time are one question", async () => {
  for (const os of ["android", "ios"]) {
    const phone = createPhone({ os, answers: ["yes", "yes"] });
    const app = open(phone);

    await app.start();
    await settle(290);
    await Promise.all([app.notifications.askForNotificationsOnce(), settle()]);
    assert.equal(phone.requests, 1, os);
    app.close();
  }
});

test("a workout that was running when the app was closed asks when it is opened", async () => {
  const phone = createPhone({ answers: ["yes"] });
  const before = open(phone);

  before.appState.currentState = "background";
  await before.start();
  await settle();
  assert.equal(phone.requests, 0, "never from the background");
  before.close();

  const app = open(phone, { db: before.db, storage: before.storage });
  await settle();
  assert.equal(phone.dialogs, 1);
  assert.equal(app.card.shown.workoutId, "7");
  app.close();
});

test("while another question is in front, it waits until the app is active again", async () => {
  // The first start may ask for the location: on Android the app is paused under it.
  const phone = createPhone({ answers: ["yes"] });
  const app = open(phone);

  app.appState.currentState = "background";
  await app.start();
  await settle();
  assert.equal(phone.requests, 0);
  app.appState.currentState = "active";
  phone.onActive();
  await settle();
  assert.equal(phone.dialogs, 1);
  app.close();
});

test("a phone without the card still has the sound to ask for", async () => {
  const phone = createPhone({ os: "ios", answers: ["yes"] });
  const app = open(phone, { hasCard: false });

  await app.start();
  await settle();
  assert.equal(phone.dialogs, 1);
  const timer = await app.tickFirstSet();
  await settle();
  assert.deepEqual([...app.reminders.values()], [timer.endsAt]);
  app.close();
});

test("not for a walk or a run, a workout that is only made or paused, or with the switch off", async () => {
  for (const type of ["Walk", "Run", "Treadmill"]) {
    const phone = createPhone({ answers: ["yes"] });
    const app = open(phone, { type });

    await app.start();
    await settle();
    assert.equal(phone.requests, 0, type);
    app.close();
  }

  const phone = createPhone({ answers: ["yes"] });
  const app = open(phone);
  await settle();
  assert.equal(phone.requests, 0, "nothing is started");
  await app.live.setLockScreenCardEnabled(false);
  await app.start();
  await settle();
  assert.equal(phone.requests, 0, "the switch is for the card and the sound");
  await app.pause();
  await app.live.setLockScreenCardEnabled(true);
  await settle();
  assert.equal(phone.requests, 0, "paused");
  await app.resume();
  await settle();
  assert.equal(phone.requests, 1);
  app.close();
});

test("the switch for the card is on only where the card is seen", async () => {
  for (const [os, granted, hasCard, seen] of [
    ["android", false, true, false],
    ["android", true, true, true],
    ["android", true, false, false],
    ["ios", false, true, true],
    ["ios", true, false, false],
  ]) {
    const phone = createPhone({ os });

    phone.granted = granted;
    const app = open(phone, { hasCard });
    assert.equal(await app.live.canShowLockScreenCard(), seen, `${os} ${granted} ${hasCard}`);
    app.close();
  }
});

test("every place that starts a strength workout goes through those two writes, and none asks", () => {
  const starters = [];
  const walk = (folder) =>
    fs.readdirSync(path.join(root, folder), { withFileTypes: true }).forEach((entry) => {
      const file = `${folder}/${entry.name}`;

      if (entry.isDirectory()) {
        walk(file);
      } else if (file.endsWith(".js") && /workoutService\.setWorkoutOriginalStartTime\(/.test(read(file))) {
        starters.push(file);
      }
    });

  walk("src");
  // The screen of a strength workout, whether it was opened from a program, the calendar,
  // the split or an empty one, and the button in the middle of the menu. Another one is
  // fine, but look at whether it writes the clock too, and never waits for the question.
  assert.deepEqual(starters.sort(), [
    "src/Pages/WorkoutPage/WorkoutTypes/Resistance/Resistance.js",
    "src/Pages/WorkoutPage/WorkoutTypes/Run/Run.js",
    "src/Resources/ThemedComponents/ThemedBottomNavigation.js",
    "src/Services/walkTrackerService.js",
  ]);

  for (const file of [...starters, "src/Services/workoutService.js"]) {
    assert.ok(!/askForNotifications/.test(read(file)), `${file} asks about notifications itself`);
  }
  for (const file of [starters[0], starters[2]]) {
    assert.match(read(file), /setWorkoutOriginalStartTime\([\s\S]{0,900}persistWorkoutTimerState\(/);
  }
});

(async () => {
  const say = console.log;
  let failed = 0;

  console.info = () => {};
  console.warn = () => {};
  console.error = () => {};
  for (const [name, run] of tests) {
    try {
      await run();
    } catch (error) {
      failed += 1;
      say(`FAILED: ${name}\n  ${error.stack}`);
    }
  }

  say(
    failed
      ? `${failed} of ${tests.length} failed.`
      : `Notification question at a workout: ${tests.length} checks passed.`
  );
  process.exit(failed ? 1 : 0);
})();
