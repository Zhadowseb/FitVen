// Quick start on a split card goes on from the last time: the card points to
// the copy that was just made, so changed weights and reps, and exercises
// added or removed, are there the next time. A copy that was deleted, or left
// without a completed set, hands the card back to the workout before it.
//
// The real services run against an in-memory SQLite built from the real
// schema: the copy is programService's, the changes are weightliftingService's
// and the pointer is splitService's. Only Supabase and AsyncStorage are fakes.
const assert = require("assert/strict");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

const cloud = { online: true, row: null, holdSelect: null, holdUpsert: null };

const fakeSupabase = {
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    getUser: async () => ({ data: { user: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  from: (table) => {
    assert.equal(table, "profile_private", `reached for ${table} signed out`);

    return {
      async upsert(row) {
        const hold = cloud.holdUpsert;
        cloud.holdUpsert = null;
        await hold;
        if (!cloud.online) return { error: { message: "Network request failed" } };
        // As the jsonb column keeps it.
        cloud.row = JSON.parse(JSON.stringify({ ...(cloud.row ?? {}), ...row }));
        return { error: null };
      },
      select: () => ({
        eq: () => ({
          maybeSingle: async () => {
            // What the cloud had when it was asked, however late it answers.
            const data = cloud.row;
            const online = cloud.online;
            const hold = cloud.holdSelect;
            cloud.holdSelect = null;
            await hold;
            return online ? { data, error: null } : { data: null, error: { message: "Network request failed" } };
          },
        }),
      }),
    };
  },
  rpc: async () => ({ data: null, error: null }),
  functions: { invoke: async () => ({ data: null, error: null }) },
};

const storage = new Map();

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
    getItem: async (key) => storage.get(key) ?? null,
    setItem: async (key, value) => void storage.set(key, value),
    removeItem: async (key) => void storage.delete(key),
    getAllKeys: async () => [...storage.keys()],
    multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
  },
});
loadAppModule.stubModule("expo-location", {
  getForegroundPermissionsAsync: async () => ({ granted: false, canAskAgain: false }),
});
loadAppModule.stubModule("expo-notifications", {
  setNotificationHandler() {},
  getPermissionsAsync: async () => ({ status: "denied" }),
});
loadAppModule.stubModule("expo-constants", { default: {} });
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});
loadAppModule.followDynamicImports();

for (const level of ["error", "warn"]) {
  const write = console[level];
  // Signed out and sometimes offline on purpose.
  console[level] = (...args) => {
    if (!/sync|cloud|split|classification|sent/i.test(String(args[0]))) write(...args);
  };
}

function loadApp() {
  return {
    split: loadAppModule("src/Services/splitService.js"),
    program: loadAppModule("src/Services/programService.js"),
    lifting: loadAppModule("src/Services/weightliftingService.js"),
    workouts: loadAppModule("src/Repository/workoutRepository.js"),
  };
}

let app = loadApp();
const entriesUtil = loadAppModule("src/Utils/splitEntries.js");
const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule("src/Database/schema/weightlifting.js");
const { runningSchemaSql } = loadAppModule("src/Database/schema/running.js");
const { locationSchemaSql } = loadAppModule("src/Database/schema/location.js");

const USER = "user-1";

function database() {
  const sqlite = new DatabaseSync(":memory:");
  const bind = (params) =>
    (Array.isArray(params) ? params : params === undefined ? [] : [params]).map((value) =>
      value === undefined ? null : typeof value === "boolean" ? Number(value) : value
    );

  sqlite.exec(programSchemaSql);
  sqlite.exec(weightliftingSchemaSql);
  sqlite.exec(runningSchemaSql);
  sqlite.exec(locationSchemaSql);

  return {
    databasePath: `quick-start-${Math.random()}`,
    sqlite,
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, params) => {
      const result = sqlite.prepare(sql).run(...bind(params));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getAllAsync: async (sql, params) => sqlite.prepare(sql).all(...bind(params)).map((row) => ({ ...row })),
    getFirstAsync: async (sql, params) => {
      const row = sqlite.prepare(sql).get(...bind(params));
      return row ? { ...row } : null;
    },
    isInTransactionAsync: async () => Boolean(sqlite.isTransaction),
  };
}

const pad = (value) => String(value).padStart(2, "0");
const dayString = (daysAgo) => {
  const date = new Date();
  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
};

/** An old finished workout: two sets of each exercise, with a record, a time and a note of the day. */
function oldWorkout(db, id, { label, days, weight, syncId, exercises = ["Bench press", "Dips"] }) {
  const date = dayString(days);
  const run = (sql, ...params) => Number(db.sqlite.prepare(sql).run(...params).lastInsertRowid);

  run("INSERT INTO Day (day_id, Weekday, date) VALUES (?, 'Monday', ?)", id, date);
  run(
    `INSERT INTO Workout_Type_Instance
       (workout_id, day_id, date, label, workout_type, done, sync_id, sync_version, needs_sync, original_start_time, elapsed_time)
     VALUES (?, ?, ?, ?, 'Resistance', 1, ?, 1, 0, 1700000000000, 3600)`,
    id, id, date, label, syncId
  );
  exercises.forEach((name, index) => {
    const exerciseId = run(
      `INSERT INTO Exercise_Instance (workout_type_instance_id, exercise_name, exercise_order, sets, done) VALUES (?, ?, ?, 2, 1)`,
      id, name, index + 1
    );

    for (const number of [1, 2]) {
      run(
        `INSERT INTO "Set" (set_number, exercise_instance_id, reps, weight, done, personal_record) VALUES (?, ?, 8, ?, 1, 1)`,
        number, exerciseId, weight
      );
    }
  });
}

const setsOf = (db, workoutId) =>
  db.sqlite
    .prepare(
      `SELECT s.*, ei.exercise_name FROM "Set" s
         JOIN Exercise_Instance ei ON ei.exercise_instance_id = s.exercise_instance_id
        WHERE ei.workout_type_instance_id = ? ORDER BY ei.exercise_order, s.set_number`
    )
    .all(workoutId);
const exercisesOf = (db, workoutId) =>
  db.sqlite
    .prepare("SELECT * FROM Exercise_Instance WHERE workout_type_instance_id = ? ORDER BY exercise_order")
    .all(workoutId);
const workoutRow = (db, workoutId) =>
  db.sqlite.prepare("SELECT * FROM Workout_Type_Instance WHERE workout_id = ?").get(workoutId);
const numbersOf = (db, workoutId) => setsOf(db, workoutId).map((set) => [set.exercise_name, set.weight, set.reps]);

/** What a tap on a card does on Home, and on the Train tab. */
async function startFromHome(db, group) {
  const copied = await app.program.copyWorkoutToStandaloneDate(db, { workoutId: group.lastWorkoutId, date: new Date() });

  await app.split.noteSplitSessionStarted(db, {
    userId: USER,
    entry: group.entry,
    workoutId: copied.workout_id,
    sourceWorkoutId: group.lastWorkoutId,
  });
  return copied.workout_id;
}

async function startFromTrain(db, session) {
  const params = await app.program.repeatWorkoutToday(db, {
    workoutId: session.lastWorkoutId,
    label: session.name,
    workoutType: "Resistance",
    date: dayString(0),
  });

  await app.split.noteSplitSessionStarted(db, {
    userId: USER,
    entry: session.entry,
    workoutId: params.workout_id,
    sourceWorkoutId: session.lastWorkoutId,
  });
  return params.workout_id;
}

/** The cards, which Home and Train have to agree on. */
async function cardsOf(db) {
  const home = await app.split.getHomeSplitGroups(db, { userId: USER });
  const train = (await app.split.getSplitCard(db, { userId: USER })).sessions;

  assert.deepEqual(
    home.map((group) => group.lastWorkoutId),
    train.map((session) => session.lastWorkoutId),
    "Home and Train point to different workouts"
  );
  return home;
}

const tick = (db, workoutId, setId) => app.lifting.updateStrengthSetDone(db, { workoutId, setId, done: 1 });
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

async function phone(entries) {
  storage.clear();
  Object.assign(cloud, { online: true, row: null, holdSelect: null, holdUpsert: null });

  const db = database();

  oldWorkout(db, 1, { label: "Push", days: 30, weight: 50, syncId: "push" });
  oldWorkout(db, 2, { label: "Pull", days: 28, weight: 40, syncId: "pull", exercises: ["Row"] });
  await app.split.saveChosenSplit({
    userId: USER,
    entries: entries ?? [
      { name: "Push", workout: "push" },
      { name: "Pull", workout: "pull" },
    ],
  });
  return db;
}

const TESTS = {
  async "the next start has what was done last, from Home and from Train"() {
    const db = await phone();
    const first = await startFromHome(db, (await cardsOf(db))[0]);

    // Clean: nothing done, no times, no records - and the numbers.
    assert.deepEqual(numbersOf(db, first).map((set) => set[1]), [50, 50, 50, 50]);

    const assertClean = (workoutId) => {
      const row = workoutRow(db, workoutId);

      assert.deepEqual([row.done, row.is_active, row.original_start_time, row.timer_start], [0, 0, null, null]);
      assert.ok(!row.elapsed_time, "the old time came along");
      assert.ok(setsOf(db, workoutId).every((set) => !set.done && !set.failed && !set.personal_record), "a set was already done, or a record");
      assert.ok(exercisesOf(db, workoutId).every((exercise) => !exercise.done), "an exercise was already done");
    };

    assertClean(first);

    // 60 kg for 10 instead of 50 for 8, one exercise out and one in.
    const [bench] = setsOf(db, first);
    await app.lifting.updateSetWeight(db, { setId: bench.sets_id, weight: 60 });
    await app.lifting.updateSetField(db, { field: "reps", value: 10, setId: bench.sets_id });
    await tick(db, first, bench.sets_id);
    await app.lifting.deleteExercise(db, exercisesOf(db, first)[1].exercise_instance_id);
    await app.lifting.addExerciseToWorkout(db, { workoutId: first, exerciseName: "Lateral raise" });
    await app.lifting.addSetToExercise(db, exercisesOf(db, first)[0].exercise_instance_id);

    const left = numbersOf(db, first);
    assert.deepEqual(left[0], ["Bench press", 60, 10]);
    assert.deepEqual(exercisesOf(db, first).map((row) => row.exercise_name), ["Bench press", "Lateral raise"]);

    const cards = await cardsOf(db);
    assert.equal(cards[0].lastWorkoutId, first, "the card did not follow the copy");
    assert.deepEqual(cards.map((card) => card.name), ["Push", "Pull"], "the card moved or changed its name");
    assert.equal(cards[1].lastWorkoutId, 2, "the other card changed");

    const second = await startFromTrain(db, cards[0]);
    assert.deepEqual(numbersOf(db, second), left, "the second start is not what was left last time");
    assertClean(second);

    // And a third goes on from the second.
    await app.lifting.updateSetWeight(db, { setId: setsOf(db, second)[0].sets_id, weight: 70 });
    await tick(db, second, setsOf(db, second)[0].sets_id);
    const third = await startFromHome(db, (await cardsOf(db))[0]);
    assert.equal(setsOf(db, third)[0].weight, 70);
    assert.equal(setsOf(db, 1)[0].weight, 50, "the workout first chosen was changed");
  },

  async "a program day: records are not carried over either"() {
    const db = await phone();
    const run = (sql) => db.sqlite.prepare(sql).run();
    const today = dayString(0);

    run(`INSERT INTO Program (program_id, program_name, start_date, status) VALUES (1, 'P', '${today}', 'ACTIVE')`);
    run("INSERT INTO Mesocycle (mesocycle_id, program_id, mesocycle_number) VALUES (1, 1, 1)");
    run("INSERT INTO Microcycle (microcycle_id, mesocycle_id, microcycle_number) VALUES (1, 1, 1)");
    run(`INSERT INTO Day (day_id, program_id, microcycle_id, Weekday, date) VALUES (900, 1, 1, 'Monday', '${today}')`);

    const copy = await startFromTrain(db, (await cardsOf(db))[0]);

    assert.equal(workoutRow(db, copy).day_id, 900, "the test did not reach the program day");
    assert.ok(setsOf(db, copy).every((set) => !set.personal_record), "last time's records were carried over");
  },

  async "a deleted copy: the workout before it, not the first one"() {
    const db = await phone();
    const first = await startFromHome(db, (await cardsOf(db))[0]);
    await app.lifting.updateSetWeight(db, { setId: setsOf(db, first)[0].sets_id, weight: 60 });
    await tick(db, first, setsOf(db, first)[0].sets_id);

    const second = await startFromHome(db, (await cardsOf(db))[0]);
    await tick(db, second, setsOf(db, second)[0].sets_id);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, second);

    await app.program.deleteWorkout(db, second);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, first, "went back further than one workout");
    await app.program.deleteWorkout(db, first);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, 1, "both copies gone: the workout first chosen");
  },

  async "an abandoned copy: the workout before it, however many"() {
    const db = await phone();
    const first = await startFromHome(db, (await cardsOf(db))[0]);
    await app.lifting.updateSetWeight(db, { setId: setsOf(db, first)[0].sets_id, weight: 60 });
    await tick(db, first, setsOf(db, first)[0].sets_id);

    const abandoned = [];
    for (let index = 0; index < 8; index += 1) {
      const card = (await cardsOf(db))[0];
      assert.equal(card.lastWorkoutId, first, `after ${index} abandoned copies the card lost its place`);
      abandoned.push(await startFromHome(db, card));
      await app.lifting.updateSetWeight(db, { setId: setsOf(db, abandoned[index])[0].sets_id, weight: 10 });
    }

    assert.equal((await cardsOf(db))[0].lastWorkoutId, first);
    // One of them is trained after all: started twice, and the first was used.
    await tick(db, abandoned[6], setsOf(db, abandoned[6])[0].sets_id);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, abandoned[6], "the copy that was trained was lost to the one that was not");
  },

  async "never to nothing: everything else deleted"() {
    const db = await phone();
    const first = await startFromHome(db, (await cardsOf(db))[0]);
    await app.program.deleteWorkout(db, 1);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, first, "the card is gone, with a workout it could copy");
  },

  async "two cards from the same workout"() {
    // The same workout cannot be picked twice; a workout and a copy of it can.
    const db = await phone();
    const copy = (await app.program.copyWorkoutToStandaloneDate(db, { workoutId: 1, date: dayString(20) })).workout_id;
    await app.workouts.updateWorkoutDone(db, { workoutId: copy, done: 1 });
    await app.split.saveChosenSplit({
      userId: USER,
      entries: [
        { name: "Push", workout: "push" },
        { name: "Push", workout: workoutRow(db, copy).sync_id },
      ],
    });

    const before = await cardsOf(db);
    assert.deepEqual(before.map((card) => card.lastWorkoutId), [1, copy]);

    const heavy = await startFromHome(db, before[0]);
    await tick(db, heavy, setsOf(db, heavy)[0].sets_id);
    assert.deepEqual((await cardsOf(db)).map((card) => card.lastWorkoutId), [heavy, copy], "the other Push followed along");

    // Both at once: neither loses its pointer to the other.
    const made = [];
    for (const card of await cardsOf(db)) {
      made.push((await app.program.copyWorkoutToStandaloneDate(db, { workoutId: card.lastWorkoutId, date: new Date() })).workout_id);
    }
    await Promise.all(
      before.map((card, index) =>
        app.split.noteSplitSessionStarted(db, { userId: USER, entry: card.entry, workoutId: made[index] })
      )
    );
    for (const id of made) await tick(db, id, setsOf(db, id)[0].sets_id);
    assert.deepEqual((await cardsOf(db)).map((card) => card.lastWorkoutId), made, "two starts close together lost one pointer");
  },

  async "a card chosen by name: an unfinished copy, and one done elsewhere"() {
    const db = await phone(["Push", "Pull"]);
    const first = await startFromHome(db, (await cardsOf(db))[0]);
    await app.lifting.updateSetWeight(db, { setId: setsOf(db, first)[0].sets_id, weight: 60 });
    await tick(db, first, setsOf(db, first)[0].sets_id);
    assert.equal(workoutRow(db, first).done, 0);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, first, "trained but never pressed finish: back to the old weight");

    // A newer Push made without the split is what was done last.
    db.sqlite.prepare("UPDATE Workout_Type_Instance SET date = ? WHERE workout_id = ?").run(dayString(3), first);
    oldWorkout(db, 50, { label: "Push", days: 1, weight: 90, syncId: "push-elsewhere" });
    assert.equal((await cardsOf(db))[0].lastWorkoutId, 50);
  },

  async "a restart offline, then another phone"() {
    const db = await phone();
    cloud.online = false;
    const first = await startFromHome(db, (await cardsOf(db))[0]);
    await tick(db, first, setsOf(db, first)[0].sets_id);
    await settle();
    assert.ok(!cloud.row.split_entries[0].last, "the test was not offline");

    // The app started again: new modules, the same storage and database.
    loadAppModule.followDynamicImports();
    app = loadApp();
    assert.equal((await cardsOf(db))[0].lastWorkoutId, first, "the restart lost the pointer");

    // Back online, Home alone sends it.
    cloud.online = true;
    await app.split.getHomeSplitGroups(db, { userId: USER });
    await settle();
    assert.equal(cloud.row.split_entries[0].last, workoutRow(db, first).sync_id, "the pointer never reached the cloud");

    const second = await startFromHome(db, (await cardsOf(db))[0]);
    await tick(db, second, setsOf(db, second)[0].sets_id);
    await settle();

    storage.clear();
    await app.split.getChosenSplitEntries({ userId: USER });
    assert.equal((await cardsOf(db))[0].lastWorkoutId, second, "another phone does not follow");
    await app.program.deleteWorkout(db, second);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, first, "nor does what the card pointed to before");
  },

  async "a slow answer from the cloud does not undo a start"() {
    const db = await phone();
    const card = (await cardsOf(db))[0];
    await settle();

    // Home asks the cloud as it opens; the card is tapped before the answer.
    let answer;
    cloud.holdSelect = new Promise((resolve) => (answer = resolve));
    await app.split.getHomeSplitGroups(db, { userId: USER });
    await settle();
    const first = await startFromHome(db, card);
    await tick(db, first, setsOf(db, first)[0].sets_id);
    answer();
    await settle();
    const kept = JSON.parse(storage.get(`fitven.split.${USER}`));
    assert.equal(kept.entries[0].last, workoutRow(db, first).sync_id, "the older answer was written over the start");

    // The same with a send that is still on its way when the next start comes.
    let sent;
    cloud.holdUpsert = new Promise((resolve) => (sent = resolve));
    const second = await startFromHome(db, (await cardsOfPhone(db))[0]);
    await tick(db, second, setsOf(db, second)[0].sets_id);
    const third = await startFromHome(db, (await cardsOfPhone(db))[0]);
    await tick(db, third, setsOf(db, third)[0].sets_id);
    sent();
    await settle();
    assert.equal(cloud.row.split_entries[0].last, workoutRow(db, third).sync_id, "the cloud ended on the older start");
    assert.deepEqual(JSON.parse(storage.get(`fitven.split.${USER}`)).pending, false);
    assert.equal((await cardsOf(db))[0].lastWorkoutId, third);
  },

  async "the entries themselves"() {
    const entries = entriesUtil.cleanSplitEntries([{ name: "Push", workout: "a" }, "Pull"]);
    const start = (list, last, source) => entriesUtil.withLastCopy(list, { entry: { name: "Push", workout: "a" }, last, source });
    const once = start(entries, "b", "a");

    assert.deepEqual(once[0], { name: "Push", workout: "a", last: "b" });
    assert.equal(once[1], entries[1]);
    assert.equal(start(once, "b", "a"), once, "noting the same copy twice changed something");
    assert.deepEqual(start(once, "c", "b")[0].earlier, ["b"]);
    assert.equal(entriesUtil.withLastCopy(entries, { entry: { name: "Legs" }, last: "b" }), entries, "a session not in the split");

    // The phone and the cloud both give back what was kept, and an older
    // build's entry has no `earlier`.
    const twice = start(once, "c", "b");
    assert.deepEqual(entriesUtil.readSplitCache(JSON.parse(JSON.stringify({ entries: twice }))).entries, twice);
    assert.deepEqual(entriesUtil.cleanSplitEntries(entriesUtil.buildSplitCloudPayload(twice).split_entries), twice);
    assert.ok(!("earlier" in entriesUtil.normalizeSplitEntry({ name: "Push", workout: "a", last: "b" })));
  },
};

/** Home's cards without asking anything of the cloud queue. */
function cardsOfPhone(db) {
  return app.split.getHomeSplitGroups(db, { userId: USER });
}

(async () => {
  let failed = 0;

  for (const [name, test] of Object.entries(TESTS)) {
    try {
      await test();
      await settle();
      console.log(`  ok  ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`  FAILED  ${name}\n${error.stack}`);
    }
  }

  if (failed) process.exit(1);
  console.log("quick start continues: passed.");
})();
