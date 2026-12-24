#!/usr/bin/env node
// Deleting an exercise must not bring an old workout's exercises into this one,
// and must not delete anything that belongs to another workout.
//
// Runs the real quick start, delete, sync and "open the workout" code against
// a real SQLite database and an in-memory cloud with the live unique indexes.
// The phone's database started over, so today's workout gets a local number
// the cloud already has on a workout from the old workout.

const assert = require("assert");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

const load = loadAppModule;
const { stubModule } = loadAppModule;

const USER = "00000000-0000-4000-8000-000000000001";
const OLD_VERSION = Math.floor(Date.now() / 1000) - 150 * 86400;
const OLD_WORKOUT = 11;
const RECENT_WORKOUT = 12;

// ---- the cloud -------------------------------------------------------------

const UNIQUE_NUMBER = {
  Day: "local_day_id",
  workout_type_instance: "local_workout_type_instance_id",
  exercise_instance: "local_exercise_instance_id",
};
const WATCHERS = "sync_local_watchers";
const same = (a, b) =>
  a === b || (a != null && b != null && String(a) === String(b));
let tables = {};
let nextId = 10000;
const rows = (table) => (tables[table] ??= []);

function recountWatchers() {
  for (const table of ["Day", "workout_type_instance", "exercise_instance", "set"]) {
    for (const row of rows(table)) {
      row.local_watchers = rows(WATCHERS).filter(
        (watcher) =>
          watcher.entity_table === table && same(watcher.entity_id, row.id)
      ).length;
    }
  }
}

function runQuery(table, query) {
  const matches = (row) => query.filters.every((filter) => filter(row));
  const clash = (row, ownId) => {
    const column = UNIQUE_NUMBER[table];

    return column &&
      row[column] != null &&
      rows(table).some((other) => other.id !== ownId && same(other[column], row[column]))
      ? { code: "23505", message: `duplicate key: ${column}` }
      : null;
  };
  let result;

  if (query.op === "insert") {
    const error = clash(query.payload, null);
    if (error) return { data: null, error };
    result = [{ id: nextId++, is_deleting: false, deleted_at: null, ...query.payload }];
    rows(table).push(...result);
  } else if (query.op === "update") {
    result = rows(table).filter(matches);
    for (const row of result) {
      const error = clash({ ...row, ...query.payload }, row.id);
      if (error) return { data: null, error };
    }
    result.forEach((row) => Object.assign(row, query.payload));
  } else if (query.op === "upsert") {
    result = [].concat(query.payload);
    if (table === WATCHERS) {
      for (const watcher of result) {
        const known = rows(table).some(
          (row) =>
            row.entity_table === watcher.entity_table &&
            same(row.entity_id, watcher.entity_id) &&
            row.device_id === watcher.device_id
        );
        if (!known) rows(table).push({ ...watcher });
      }
      recountWatchers();
    }
  } else if (query.op === "delete") {
    result = rows(table).filter(matches);
    tables[table] = rows(table).filter((row) => !matches(row));
    recountWatchers();
  } else {
    result = rows(table).filter(matches);
    for (const [column, ascending] of [...query.orders].reverse()) {
      result = [...result].sort(
        (a, b) =>
          ((a[column] > b[column]) - (a[column] < b[column])) * (ascending ? 1 : -1)
      );
    }
    if (query.head) return { count: result.length, error: null };
    if (query.limit != null) result = result.slice(0, query.limit);
  }

  const copies = result.map((row) => ({ ...row }));
  return query.single
    ? { data: copies[0] ?? null, error: null }
    : { data: copies, error: null };
}

function from(table) {
  const query = { op: "select", filters: [], orders: [], limit: null, single: false };
  const filter = (test) => (query.filters.push(test), builder);
  const write = (op) => (payload) => ((query.op = op), (query.payload = payload), builder);
  const builder = {
    select: (_columns, options) => ((query.head = options?.head), builder),
    eq: (column, value) => filter((row) => same(row[column], value)),
    neq: (column, value) => filter((row) => !same(row[column], value)),
    in: (column, values) => filter((row) => values.some((value) => same(value, row[column]))),
    is: (column, value) => filter((row) => (row[column] ?? null) === value),
    gt: (column, value) => filter((row) => row[column] > value),
    gte: () => builder,
    not: () => builder,
    or: () => builder,
    order: (column, { ascending = true } = {}) => (
      query.orders.push([column, ascending]), builder
    ),
    limit: (count) => ((query.limit = count), builder),
    insert: write("insert"),
    update: write("update"),
    upsert: write("upsert"),
    delete: write("delete"),
    maybeSingle: () => ((query.single = true), builder),
    single: () => ((query.single = true), builder),
    then: (resolve, reject) =>
      Promise.resolve().then(() => runQuery(table, query)).then(resolve, reject),
  };

  return builder;
}

const seed = (table, row) =>
  rows(table).push({
    user_id: USER,
    is_deleting: false,
    deleted_at: null,
    delete_requested_at: null,
    local_watchers: 0,
    last_updated: null,
    sync_version: OLD_VERSION,
    ...row,
  });

function seedWorkout({ id, number, date, exercises }) {
  seed("Day", { id, local_day_id: id + 80, sync_id: `day${id}`, weekday: "Monday", Weekday: "Monday", date, done: true, is_sick: false });
  seed("workout_type_instance", { id, local_workout_type_instance_id: number, sync_id: `w${id}`, cloud_day_id: id, workout_type: "Resistance", date, label: "Push", done: true, is_active: false, elapsed_time: 3000 });
  exercises.forEach(([exerciseId, name, weight], index) => {
    seed("exercise_instance", { id: exerciseId, local_exercise_instance_id: exerciseId + 40, sync_id: `e${exerciseId}`, cloud_workout_type_instance_id: id, exercise_name: name, exercise_order: index + 1, sets: 1, visible_columns: null, note: null, done: true, weight_mode: "total" });
    seed("set", { id: exerciseId + 80, local_set_id: exerciseId + 600, sync_id: `s${exerciseId}`, cloud_exercise_instance_id: exerciseId, set_number: 1, personal_record: true, weight, reps: 1, done: true, failed: false, amrap: false, set_type: "working", rest_counted: false });
  });
}

// ---- the phone -------------------------------------------------------------

const auth = {
  getSession: async () => ({ data: { session: { user: { id: USER } } }, error: null }),
  getUser: async () => ({ data: { user: { id: USER } }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
};
const stored = {};
stubModule("@supabase/supabase-js", {
  createClient: () => ({ auth, from, rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) } }),
  processLock() {},
});
stubModule("react-native", { Platform: { OS: "android" }, AppState: { addEventListener: () => ({ remove() {} }) }, I18nManager: {}, NativeModules: {} });
stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async (key) => stored[key] ?? null, setItem: async (key, value) => { stored[key] = value; }, removeItem: async () => {}, getAllKeys: async () => [], multiRemove: async () => {} },
});
stubModule("expo-constants", { default: {} });
stubModule("react-native-url-polyfill/auto", {});
stubModule("expo-sqlite/localStorage/install", {});
stubModule("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
stubModule("expo-notifications", { setNotificationHandler() {}, getPermissionsAsync: async () => ({ status: "denied" }) });
stubModule("expo-location", { getForegroundPermissionsAsync: async () => ({ granted: false }) });
stubModule("expo-crypto", { randomUUID: () => "this-phone" });

const programService = load("src/Services/programService.js");
const weightliftingService = load("src/Services/weightliftingService.js");
const { enqueueSync } = load("src/Services/syncScheduler.js");
const { prepareWorkoutForSummaryPost } = load("src/Services/cloudSync/workoutTypeInstanceSync.js");

function openPhone() {
  const sqlite = new DatabaseSync(":memory:");
  const bind = (params) =>
    (params.length === 1 && Array.isArray(params[0]) ? params[0] : params).map((value) =>
      value === undefined ? null : typeof value === "boolean" ? Number(value) : value
    );

  sqlite.exec(load("src/Database/schema/location.js").locationSchemaSql);
  sqlite.exec(load("src/Database/schema/program.js").programSchemaSql);
  sqlite.exec(load("src/Database/schema/weightlifting.js").weightliftingSchemaSql);
  sqlite.exec(load("src/Database/schema/running.js").runningSchemaSql);

  return {
    sqlite,
    databasePath: "test",
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, ...params) => {
      const result = sqlite.prepare(sql).run(...bind(params));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getAllAsync: async (sql, ...params) =>
      sqlite.prepare(sql).all(...bind(params)).map((row) => ({ ...row })),
    getFirstAsync: async (sql, ...params) => {
      const row = sqlite.prepare(sql).get(...bind(params));
      return row ? { ...row } : null;
    },
    isInTransactionAsync: async () => Boolean(sqlite.isTransaction),
  };
}

const fullSync = (db) => enqueueSync(() => programService.syncSetsWithCloud(db));

// The services sync in the background. Each round lets what is queued finish
// and gives it the chance to queue more.
async function settle() {
  for (let round = 0; round < 8; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 10));
    await enqueueSync(async () => {});
  }
}

const describe = (exercises) =>
  exercises.map(
    ({ exercise_name, sets }) =>
      `${exercise_name} ${(sets ?? []).map((set) => set.weight).join("/")}`
  );

/** The workout as its screen loads it (ExerciseList.js). */
async function openWorkout(db, workoutId) {
  let exercises = await weightliftingService.getWorkoutExercises(db, workoutId, { ensureHydrated: false });

  if (
    exercises.length === 0 ||
    exercises.some((exercise) => exercise.plannedSetCount > 0 && exercise.setCount === 0)
  ) {
    exercises = await weightliftingService.getWorkoutExercises(db, workoutId, { ensureHydrated: true });
  }

  return describe(exercises);
}

const localExercises = (db, workoutId) =>
  db.sqlite
    .prepare(
      `SELECT e.exercise_instance_id AS id, e.exercise_name AS name,
              (SELECT group_concat(weight) FROM "Set" s WHERE s.exercise_instance_id = e.exercise_instance_id) AS weights
       FROM Exercise_Instance e WHERE e.workout_type_instance_id = ? ORDER BY e.exercise_order, id`
    )
    .all(workoutId);
const localNames = (db, workoutId) =>
  localExercises(db, workoutId).map(({ name, weights }) => `${name} ${weights}`);
const cloudRow = (table, id) => rows(table).find((row) => row.id === id);

const OLD_WORKOUT_EXERCISES = ["Exercise B 10", "Exercise C 5"];

/** A phone with the old workout and the recent workout on it, and today's quick start of the recent workout. */
async function quickStart({ takenOverByOlderBuild = false } = {}) {
  tables = {};
  // The old workout has the number the phone gives the next workout it makes: 3.
  seedWorkout({ id: OLD_WORKOUT, number: 3, date: "2030-01-01", exercises: [[21, "Exercise B", 10], [22, "Exercise C", 5]] });
  seedWorkout({ id: RECENT_WORKOUT, number: 40, date: "2030-01-02", exercises: [[24, "Exercise A", 30], [25, "Exercise B", 20]] });

  const db = openPhone();
  await fullSync(db);
  await settle();

  const workoutId = (cloudId) =>
    db.sqlite
      .prepare("SELECT workout_id FROM Workout_Type_Instance WHERE cloud_workout_type_instance_id = ? ORDER BY workout_id")
      .get(cloudId).workout_id;
  const old = workoutId(OLD_WORKOUT);
  const recent = workoutId(RECENT_WORKOUT);
  const { workout_id: today } = await programService.copyWorkoutToStandaloneDate(db, {
    workoutId: workoutId(RECENT_WORKOUT),
    date: new Date(),
    startedFrom: "recent",
  });
  assert.strictEqual(today, 3, "today's workout must get the old workout's number for this test to mean anything");
  await settle();

  if (takenOverByOlderBuild) {
    // What a build without the local-id guard left behind: the old workout's cloud row is
    // now today's workout, and the old workout on the phone still points at it.
    const own = db.sqlite
      .prepare("SELECT cloud_workout_type_instance_id AS id FROM Workout_Type_Instance WHERE workout_id = ?")
      .get(today).id;

    if (own !== OLD_WORKOUT) {
      const mine = cloudRow("workout_type_instance", own);
      tables.workout_type_instance = rows("workout_type_instance").filter((row) => row !== mine);
      Object.assign(cloudRow("workout_type_instance", OLD_WORKOUT), mine, { id: OLD_WORKOUT, local_workout_type_instance_id: 3 });
      rows("exercise_instance")
        .filter((row) => row.cloud_workout_type_instance_id === own)
        .forEach((row) => { row.cloud_workout_type_instance_id = OLD_WORKOUT; });
      db.sqlite
        .prepare("UPDATE Workout_Type_Instance SET cloud_id = NULL, cloud_workout_type_instance_id = ?, remote_local_workout_type_instance_id = 3 WHERE workout_id = ?")
        .run(OLD_WORKOUT, today);
    }
  }

  return { db, old, recent, today };
}

/** What a build without the local-id guard left: `to` lives in `from`'s row. */
function exerciseTakesOver(db, { from: taken, to }) {
  const newer = cloudRow("exercise_instance", to);
  tables.exercise_instance = rows("exercise_instance").filter((row) => row !== newer);
  Object.assign(cloudRow("exercise_instance", taken), newer, { id: taken });
  rows("set")
    .filter((row) => row.cloud_exercise_instance_id === to)
    .forEach((row) => { row.cloud_exercise_instance_id = taken; });
  db.sqlite
    .prepare("UPDATE Exercise_Instance SET cloud_id = NULL, cloud_exercise_instance_id = ? WHERE sync_id = ?")
    .run(taken, newer.sync_id);
}

async function deleteAll(db, workoutId) {
  for (const { id } of localExercises(db, workoutId)) {
    await weightliftingService.deleteExercise(db, id);
    await openWorkout(db, workoutId);
    await settle();
  }
}

async function main() {
  // 1. The report: quick start, then delete.
  {
    const { db, old, today } = await quickStart();
    await deleteAll(db, today);
    assert.deepStrictEqual(await openWorkout(db, today), [], "deleting today's exercises brought an old workout's in");
    await fullSync(db);
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "The old workout lost exercises on the phone");
    assert.strictEqual(cloudRow("workout_type_instance", OLD_WORKOUT).date, "2030-01-01", "the old workout's cloud row was overwritten");
  }

  // 2. The same on a workout an older build already let take over the old workout's row.
  {
    const { db, old, today } = await quickStart({ takenOverByOlderBuild: true });
    await deleteAll(db, today);
    assert.deepStrictEqual(await openWorkout(db, today), [], "an already taken-over workout still pulls the old exercises in");
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "The old workout lost exercises on the phone");
  }

  // 3. The pull does not move the old workout's exercises, sets and all, into today's
  //    workout when the cloud's copy differs from the phone's.
  {
    const { db, old, today } = await quickStart({ takenOverByOlderBuild: true });
    cloudRow("exercise_instance", 21).note = "from another phone";
    await fullSync(db);
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "the pull moved the old workout's exercise into today's workout");
    assert.deepStrictEqual(localNames(db, today), ["Exercise A 30", "Exercise B 20"]);
  }

  // 4. The old workout's set on the phone still points at a cloud row a newer set took
  //    over. Deleting the old workout's exercise leaves the newer set alone.
  {
    const { db, old } = await quickStart();
    const taken = cloudRow("set", 101);
    Object.assign(taken, { sync_id: "a-newer-set", cloud_exercise_instance_id: 25, weight: 40, sync_version: OLD_VERSION + 86400 });
    await weightliftingService.deleteExercise(db, localExercises(db, old)[0].id);
    await settle();
    await enqueueSync(() => programService.syncSetsWithCloud(db));
    assert.ok(cloudRow("exercise_instance", 21)?.is_deleting !== false, "the old workout's own exercise should be deleted");
    const after = cloudRow("set", 101);
    assert.ok(after && !after.is_deleting && !after.deleted_at, "deleting an old exercise deleted a newer workout's set");
  }

  // 5. The recent workout's exercise took over the old workout's cloud row, so the old workout's set lies under
  //    it in the cloud. A quick start of the recent workout fetches the recent workout first: it
  //    must not get the old workout's weight, and the old workout must keep it.
  {
    const { db, old, recent } = await quickStart();
    exerciseTakesOver(db, { from: 21, to: 25 });
    const { workout_id: copy } = await programService.copyWorkoutToStandaloneDate(db, { workoutId: recent, date: new Date(), startedFrom: "recent" });
    await settle();
    const expected = ["Exercise A 30", "Exercise B 20"];
    assert.deepStrictEqual(localNames(db, copy), expected, "the quick start copied an old workout's weights");
    assert.deepStrictEqual(localNames(db, recent), expected, "the recent workout got the old workout's set");
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "The old workout lost a set");
  }

  // 6. The same, met by the pull, when the cloud's copy of the old workout's set differs.
  {
    const { db, old, recent } = await quickStart();
    exerciseTakesOver(db, { from: 21, to: 25 });
    cloudRow("set", 101).note = "from another phone";
    await fullSync(db);
    assert.deepStrictEqual(localNames(db, recent), ["Exercise A 30", "Exercise B 20"], "the pull moved the old workout's set into the recent workout");
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "The old workout lost a set to the pull");
  }

  // 7. The newer exercise is deleted on another phone. Its tombstone sits in
  //    the row the old workout's exercise points at, and the old workout's stays on this phone.
  {
    const { db, old, recent } = await quickStart();
    exerciseTakesOver(db, { from: 21, to: 25 });
    // Another phone has not seen the delete yet, so the row stays in the cloud.
    rows(WATCHERS).push({ entity_table: "exercise_instance", entity_id: 21, device_id: "another-phone" });
    Object.assign(cloudRow("exercise_instance", 21), { is_deleting: true, deleted_at: new Date().toISOString(), delete_requested_at: new Date().toISOString() });
    await fullSync(db);
    await fullSync(db);
    assert.deepStrictEqual(localNames(db, recent), ["Exercise A 30"], "the deleted exercise should be gone");
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "a newer exercise's delete deleted the old workout's");
  }

  // 8. The same tombstones, met by opening or copying the old workout itself.
  {
    const { db, old } = await quickStart();
    const deleted = { is_deleting: true, deleted_at: new Date().toISOString(), delete_requested_at: new Date().toISOString() };
    Object.assign(cloudRow("exercise_instance", 21), deleted, { sync_id: "a-newer-exercise" });
    Object.assign(cloudRow("set", 102), deleted, { sync_id: "a-newer-set" });
    await weightliftingService.hydrateStrengthWorkoutDataForWorkout(db, old, { forceTargetedHydration: true });
    assert.deepStrictEqual(localNames(db, old), OLD_WORKOUT_EXERCISES, "opening the old workout deleted what a newer record's tombstone names");
  }

  // 9. A post uploads its workout first (prepareWorkoutForSummaryPost), and is
  //    then tied to that cloud row. It must be a row of its own: there is one
  //    post per cloud workout, so on the old workout's row it would replace the old workout's post.
  {
    tables = {};
    seedWorkout({ id: OLD_WORKOUT, number: 2, date: "2030-01-01", exercises: [[21, "Exercise B", 10]] });
    seedWorkout({ id: RECENT_WORKOUT, number: 40, date: "2030-01-02", exercises: [] });
    const db = openPhone();
    await fullSync(db);
    await settle();
    db.sqlite.exec("DELETE FROM Workout_Type_Instance WHERE workout_id > 1");
    db.sqlite.exec("DELETE FROM sqlite_sequence WHERE name = 'Workout_Type_Instance'");
    const day = db.sqlite.prepare("SELECT MAX(day_id) AS id FROM Day").get().id;
    const { lastInsertRowid: posted } = db.sqlite
      .prepare("INSERT INTO Workout_Type_Instance (workout_type, date, day_id, done, sync_id, needs_sync, sync_version) VALUES ('Resistance', '06.01.2030', ?, 1, 'todays-workout', 1, ?)")
      .run(day, Math.floor(Date.now() / 1000));
    assert.strictEqual(Number(posted), 2, "the posted workout must have the old workout's number");
    await prepareWorkoutForSummaryPost(db, Number(posted));
    const own = db.sqlite.prepare("SELECT cloud_workout_type_instance_id AS id FROM Workout_Type_Instance WHERE workout_id = 2").get().id;
    assert.ok(own && own !== OLD_WORKOUT, "the post would be tied to the old workout");
    assert.strictEqual(cloudRow("workout_type_instance", OLD_WORKOUT).sync_id, `w${OLD_WORKOUT}`, "the old workout's cloud row was overwritten by the post");
    assert.strictEqual(cloudRow("workout_type_instance", own).sync_id, "todays-workout");
  }

  // 10. The old workout is corrected on the phone after today's workout took its row over.
  //     The edit must not land on today's workout; the old workout gets a row of its own.
  {
    const { db, old, today } = await quickStart({ takenOverByOlderBuild: true });
    const todays = { ...cloudRow("workout_type_instance", OLD_WORKOUT) };
    const todaysSets = rows("set").filter((row) => ![101, 102].includes(row.id)).map((row) => ({ ...row }));
    db.sqlite.prepare("UPDATE Workout_Type_Instance SET label = 'Corrected', needs_sync = 1, sync_version = ? WHERE workout_id = ?").run(Math.floor(Date.now() / 1000) + 60, old);
    const setId = db.sqlite.prepare('SELECT s.sets_id AS id FROM "Set" s JOIN Exercise_Instance e USING (exercise_instance_id) WHERE e.workout_type_instance_id = ? ORDER BY s.sets_id').get(old).id;
    await weightliftingService.updateSetWeight(db, { setId, weight: 11 });
    await fullSync(db);
    await settle();
    await fullSync(db);
    const row = cloudRow("workout_type_instance", OLD_WORKOUT);
    assert.strictEqual(row.sync_id, todays.sync_id, "editing the old workout overwrote today's workout in the cloud");
    assert.strictEqual(row.label, todays.label);
    for (const set of todaysSets) {
      assert.strictEqual(cloudRow("set", set.id).weight, set.weight, "editing the old workout changed another workout's set");
    }
    const own = rows("workout_type_instance").filter((workout) => workout.sync_id === `w${OLD_WORKOUT}`);
    assert.strictEqual(own.length, 1, "The old workout should have one row of its own");
    assert.strictEqual(own[0].label, "Corrected");
    assert.deepStrictEqual(localNames(db, old), ["Exercise B 11", "Exercise C 5"]);
    assert.deepStrictEqual(localNames(db, today), ["Exercise A 30", "Exercise B 20"]);
  }

  console.log("Deleting an exercise leaves every other workout alone.");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
