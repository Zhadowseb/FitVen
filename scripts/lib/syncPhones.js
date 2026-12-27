// Phones that sync with one cloud, for the sync tests.
//
// The real quick start, delete, sync and "open the workout" code against a real
// SQLite database per phone and one in-memory cloud with the live unique
// indexes. Every name, date and number in here is made up.

const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./loadAppModule");

const load = loadAppModule;
const { stubModule } = loadAppModule;

const USER = "00000000-0000-4000-8000-000000000001";
const OLD_VERSION = Math.floor(Date.now() / 1000) - 150 * 86400;

// ---- the cloud -------------------------------------------------------------

const UNIQUE_NUMBER = {
  Day: "local_day_id",
  workout_type_instance: "local_workout_type_instance_id",
  exercise_instance: "local_exercise_instance_id",
};
const WATCHERS = "sync_local_watchers";
const same = (a, b) =>
  a === b || (a != null && b != null && String(a) === String(b));
// The cloud's tables. A test starts one with `cloud.tables = {}`.
const cloud = { tables: {} };
let nextId = 10000;
const rows = (table) => (cloud.tables[table] ??= []);

function recountWatchers() {
  for (const table of ["Program", "Mesocycle", "Microcycle", "Day", "workout_type_instance", "exercise_instance", "set"]) {
    for (const row of rows(table)) {
      row.local_watchers = rows(WATCHERS).filter(
        (watcher) =>
          watcher.entity_table === table && same(watcher.entity_id, row.id)
      ).length;
    }
  }
}

// A test can count what the app asks the cloud, and make its nth write fail.
let requests = 0;
let failAt = 0;
const requestCount = () => requests;
const failNextWrite = (nth) => { failAt = nth; };
// The writes to the person's own rows; which phone holds what is not one.
let writes = 0;
const writeCount = () => writes;

// Who is signed in in the app, and who the cloud takes the requests to be from.
// The two differ when a session has expired: the app still has the user, the
// cloud sees nobody, and answers a read with no rows and no error.
let signedIn = USER;
let cloudSees = USER;
const signIn = (userId) => { signedIn = cloudSees = userId; };
const expireSession = () => { cloudSees = null; };
// The cloud answers with this many rows at most.
let answerCap = Infinity;
const capAnswers = (count) => { answerCap = count; };
// Requests to look at as they pass; one that returns true fails.
let onRequest = null;
const watchRequests = (watch) => { onRequest = watch; };

function runQuery(table, query) {
  requests += 1;
  if (onRequest?.(table, query)) return { data: null, error: { message: "no connection" } };
  if (cloudSees !== USER) {
    query.filters.push((row) => row.user_id === cloudSees);
    if ([].concat(query.payload ?? []).some((row) => row.user_id !== undefined && row.user_id !== cloudSees)) {
      return { data: null, error: { code: "42501", message: "row-level security" } };
    }
  }
  if (query.op !== "select" && table !== WATCHERS) writes += 1;
  if (query.op !== "select" && failAt > 0 && (failAt -= 1) === 0) {
    failAt = Infinity;
    return { data: null, error: { message: "no connection" } };
  }
  if (failAt === Infinity) return { data: null, error: { message: "no connection" } };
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
    cloud.tables[table] = rows(table).filter((row) => !matches(row));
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
    result = result.slice(0, Math.min(query.limit ?? Infinity, answerCap));
  }

  // Only what was asked for, as the cloud answers.
  const columns = (query.columns ?? "*").split(",").map((column) => column.trim().replace(/"/g, ""));
  const copies = result.map((row) =>
    columns.includes("*") || columns.some((column) => /[(:]/.test(column))
      ? { ...row }
      : Object.fromEntries(columns.map((column) => [column, row[column] ?? null]))
  );
  return query.single
    ? { data: copies[0] ?? null, error: null }
    : { data: copies, error: null };
}

function from(table) {
  const query = { op: "select", filters: [], orders: [], limit: null, single: false };
  const filter = (test) => (query.filters.push(test), builder);
  const write = (op) => (payload) => ((query.op = op), (query.payload = payload), builder);
  const builder = {
    select: (columns, options) => ((query.columns = columns), (query.head = options?.head), builder),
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
  getSession: async () => ({ data: { session: signedIn ? { user: { id: signedIn } } : null }, error: null }),
  getUser: async () => ({ data: { user: signedIn ? { id: signedIn } : null }, error: null }),
  onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
};
const stored = {};
let storageWorks = true;
const breakStorage = (isBroken) => { storageWorks = !isBroken; };
stubModule("@supabase/supabase-js", {
  createClient: () => ({ auth, from, rpc: async () => ({ data: null, error: null }), functions: { invoke: async () => ({ data: null, error: null }) } }),
  processLock() {},
});
stubModule("react-native", { Platform: { OS: "android" }, AppState: { addEventListener: () => ({ remove() {} }) }, I18nManager: {}, NativeModules: {} });
stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async (key) => stored[key] ?? null, setItem: async (key, value) => { if (!storageWorks) throw new Error("the storage is full"); stored[key] = value; }, removeItem: async () => {}, getAllKeys: async () => [], multiRemove: async () => {} },
});
stubModule("expo-constants", { default: {} });
stubModule("react-native-url-polyfill/auto", {});
stubModule("expo-sqlite/localStorage/install", {});
stubModule("expo-secure-store", { getItemAsync: async () => null, setItemAsync: async () => {} });
stubModule("expo-notifications", { setNotificationHandler() {}, getPermissionsAsync: async () => ({ status: "denied" }) });
stubModule("expo-location", { getForegroundPermissionsAsync: async () => ({ granted: false }) });
stubModule("expo-crypto", { randomUUID: () => "this-phone" });

// Each phone is a device of its own to the cloud: a deleted row stays there
// until every phone that has it has seen the delete.
let phoneInUse = "this-phone";
const usePhone = (name) => { phoneInUse = name; };
load("src/Utils/deviceIdentity.js").getStableSyncDeviceId = async () => phoneInUse;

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
    // As App.js opens it: a file of the user's own.
    databasePath: `/data/SQLite/datab-user-${USER}.db`,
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

/**
 * A phone whose database the app's own start-up has been through, with the
 * triggers that keep cloud_id. Without them a row that points at the wrong
 * cloud row in one of its two columns goes unseen.
 */
async function startPhone() {
  const db = openPhone();
  await load("src/Database/db.js").initializeDatabase(db);
  return db;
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

module.exports = {
  OLD_VERSION, USER, WATCHERS, breakStorage, capAnswers, cloud, cloudRow, enqueueSync, expireSession, failNextWrite, fullSync, load, localExercises, localNames,
  openPhone, openWorkout, startPhone, prepareWorkoutForSummaryPost, programService, requestCount, rows,
  seedWorkout, settle, signIn, stored, usePhone, watchRequests, weightliftingService, writeCount,
};
