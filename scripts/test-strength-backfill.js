// A strength workout that comes down from the cloud gets its exercises and
// sets, on a phone that only looks.
//
// The workout rows are pulled on every launch (WorkoutTypeInstanceSync), but
// nothing mounted pulled the exercises and sets under them: SetSync only
// pushes, and the rest came only when the workout was opened or as a side
// effect of a write on that phone. A second phone held finished workouts with
// nothing in them, and Home, statistics and records read them as empty.
//
// pullMissingStrengthDataFromCloud now runs after the workout pull. Checked
// here, with the real sync modules on a real SQLite database built from the
// app's own schema and a small in-memory cloud standing in for Supabase:
//
//   1. the planner picks exactly the strength workouts with no exercise rows,
//      and the exercises with no set rows on the phone;
//   2. the gap is real: the workout pull alone leaves the exercises behind;
//   3. the pull fills it, asking only for those workouts and uploading nothing;
//   4. a second pass asks nothing, an empty workout is asked about again only
//      once its row changes, and a failed request is retried;
//   5. exercises that came down without their sets get them;
//   6. WorkoutTypeInstanceSync runs it after the workout pull.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

/* ------------------------------------------------------------ the cloud -- */

const USER_ID = "user-strength-backfill";

// PostgREST compares through text, so 7 and "7" are the same id.
const sameValue = (left, right) =>
  left === right ||
  (left !== null &&
    left !== undefined &&
    right !== null &&
    right !== undefined &&
    String(left) === String(right));

/** Supabase's query builder over plain arrays, as much of it as sync uses. */
function createCloud() {
  const tables = new Map();
  const requests = [];
  const failNextSelect = new Map();
  let nextId = 1;

  const rowsOf = (table) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table);
  };

  async function execute(table, state) {
    requests.push({ table, op: state.op, ins: state.ins });

    if (state.op === "select" && failNextSelect.get(table)) {
      failNextSelect.delete(table);
      return { data: null, error: { code: "XX000", message: `${table} is down` } };
    }

    const matches = (row) => state.filters.every((test) => test(row));
    let result = [];

    if (state.op === "insert") {
      result = [].concat(state.payload).map((payload) => ({
        id: nextId++,
        is_deleting: false,
        delete_requested_at: null,
        local_watchers: 0,
        ...payload,
      }));
      rowsOf(table).push(...result);
    } else if (state.op === "update") {
      result = rowsOf(table).filter(matches);
      result.forEach((row) => Object.assign(row, state.payload));
    } else if (state.op === "upsert") {
      const keys = (state.onConflict ?? "").split(",").filter(Boolean);

      for (const payload of [].concat(state.payload)) {
        const existing = rowsOf(table).find(
          (row) =>
            keys.length > 0 &&
            keys.every((key) => sameValue(row[key], payload[key]))
        );

        if (existing) Object.assign(existing, payload);
        else rowsOf(table).push({ id: nextId++, ...payload });
      }
    } else if (state.op === "delete") {
      tables.set(table, rowsOf(table).filter((row) => !matches(row)));
    } else {
      result = rowsOf(table).filter(matches);

      // Last order first, on a stable sort, is the order they were asked in.
      for (const [column, ascending] of [...state.orders].reverse()) {
        result = [...result].sort(
          (a, b) =>
            ((a[column] > b[column]) - (a[column] < b[column])) *
            (ascending ? 1 : -1)
        );
      }

      if (state.limit !== null) result = result.slice(0, state.limit);
    }

    const copies = result.map((row) => ({ ...row }));

    if (state.single === "maybe") return { data: copies[0] ?? null, error: null };
    if (state.single === "one") {
      return copies[0]
        ? { data: copies[0], error: null }
        : { data: null, error: new Error(`no ${table} row came back`) };
    }

    return { data: copies, error: null };
  }

  function from(table) {
    const state = {
      op: "select",
      filters: [],
      ins: [],
      orders: [],
      limit: null,
      single: null,
      payload: null,
      onConflict: null,
    };
    const builder = {
      select: () => builder,
      eq(column, value) {
        state.filters.push((row) => sameValue(row[column], value));
        return builder;
      },
      gt(column, value) {
        state.filters.push((row) => row[column] > value);
        return builder;
      },
      in(column, values) {
        state.ins.push({ column, values: [...values] });
        state.filters.push((row) => values.some((value) => sameValue(row[column], value)));
        return builder;
      },
      order(column, { ascending = true } = {}) {
        state.orders.push([column, ascending]);
        return builder;
      },
      limit(count) {
        state.limit = count;
        return builder;
      },
      insert(payload) {
        Object.assign(state, { op: "insert", payload });
        return builder;
      },
      update(payload) {
        Object.assign(state, { op: "update", payload });
        return builder;
      },
      upsert(payload, options) {
        Object.assign(state, {
          op: "upsert",
          payload,
          onConflict: options?.onConflict ?? null,
        });
        return builder;
      },
      delete() {
        state.op = "delete";
        return builder;
      },
      maybeSingle() {
        state.single = "maybe";
        return builder;
      },
      single() {
        state.single = "one";
        return builder;
      },
      then: (resolve, reject) => execute(table, state).then(resolve, reject),
    };

    return builder;
  }

  return {
    from,
    rows: (table) => rowsOf(table).map((row) => ({ ...row })),
    requests,
    failNextSelectOn: (table) => failNextSelect.set(table, true),
  };
}

const cloud = createCloud();

loadAppModule.stubModule("@supabase/supabase-js", {
  createClient: () => ({
    auth: {
      getSession: async () => ({
        data: { session: { user: { id: USER_ID } } },
        error: null,
      }),
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } },
      }),
    },
    from: cloud.from,
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  }),
  processLock: () => {},
});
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
loadAppModule.stubModule("expo-constants", { default: {} });
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});

const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule(
  "src/Database/schema/weightlifting.js"
);
const {
  chunkIds,
  findExercisesMissingSets,
  findWorkoutsMissingExercises,
  strengthBackfillKey,
} = loadAppModule("src/Utils/strengthBackfill.js");
const { syncWorkoutTypeInstancesWithCloud } = loadAppModule(
  "src/Services/cloudSync/workoutTypeInstanceSync.js"
);
const { syncExerciseInstancesWithCloud } = loadAppModule(
  "src/Services/cloudSync/exerciseInstanceSync.js"
);
const { pullMissingStrengthDataFromCloud } = loadAppModule(
  "src/Services/cloudSync/setSync.js"
);
const { pushDirtyStrengthHierarchyWithCloud } = loadAppModule(
  "src/Services/cloudSync/hierarchy.js"
);
const weightliftingRepository = loadAppModule(
  "src/Repository/weightliftingRepository.js"
);

/* ------------------------------------------------------------ a phone -- */

/** node:sqlite behind the part of expo-sqlite's API the sync engine uses. */
function createDatabase(name) {
  const sqlite = new DatabaseSync(":memory:");
  const bind = (params) =>
    (Array.isArray(params) ? params : params === undefined ? [] : [params]).map(
      (value) =>
        value === undefined
          ? null
          : typeof value === "boolean"
            ? Number(value)
            : value
    );

  sqlite.exec(programSchemaSql);
  sqlite.exec(weightliftingSchemaSql);

  return {
    databasePath: `test-strength-backfill-${name}`,
    sqlite,
    async execAsync(sql) {
      sqlite.exec(sql);
    },
    async runAsync(sql, params) {
      const result = sqlite.prepare(sql).run(...bind(params));

      return {
        lastInsertRowId: Number(result.lastInsertRowid),
        changes: Number(result.changes),
      };
    },
    async getAllAsync(sql, params) {
      return sqlite.prepare(sql).all(...bind(params));
    },
    async getFirstAsync(sql, params) {
      return sqlite.prepare(sql).get(...bind(params)) ?? null;
    },
    async isInTransactionAsync() {
      return Boolean(sqlite.isTransaction);
    },
  };
}

const localDate = (date) =>
  [
    String(date.getDate()).padStart(2, "0"),
    String(date.getMonth() + 1).padStart(2, "0"),
    date.getFullYear(),
  ].join(".");

const insertInto = (db) => (sql, ...params) =>
  Number(db.sqlite.prepare(sql).run(...params).lastInsertRowid);

/** The phone that trains: a week with a finished workout, an empty one and a walk. */
function seedTrainingPhone(db) {
  const today = localDate(new Date());
  const insert = insertInto(db);

  const programId = insert(
    `INSERT INTO Program (sync_id, sync_version, program_name, start_date, status)
     VALUES ('program', 1, 'Strength', ?, 'ACTIVE');`,
    today
  );
  const mesocycleId = insert(
    `INSERT INTO Mesocycle (sync_id, sync_version, program_id, mesocycle_number, weeks)
     VALUES ('mesocycle', 1, ?, 1, 1);`,
    programId
  );
  const microcycleId = insert(
    `INSERT INTO Microcycle (sync_id, sync_version, mesocycle_id, microcycle_number)
     VALUES ('microcycle', 1, ?, 1);`,
    mesocycleId
  );
  const dayId = insert(
    `INSERT INTO Day (sync_id, sync_version, microcycle_id, program_id, Weekday, date)
     VALUES ('day', 1, ?, ?, 'Monday', ?);`,
    microcycleId,
    programId,
    today
  );
  const workout = (syncId, type, done) =>
    insert(
      `INSERT INTO Workout_Type_Instance (sync_id, sync_version, day_id, workout_type, date, done)
       VALUES (?, 1, ?, ?, ?, ?);`,
      syncId,
      dayId,
      type,
      today,
      done
    );

  const finishedId = workout("finished", "Resistance", 1);
  const emptyId = workout("empty", "Resistance", 0);
  const walkId = workout("walk", "Walk", 1);

  addExercise(db, finishedId, "Squat", 1, [[100, 5], [105, 5]]);
  addExercise(db, finishedId, "Bench Press", 2, [[80, 8], [80, 7]]);

  return { finishedId, emptyId, walkId };
}

function addExercise(db, workoutId, name, order, sets) {
  const insert = insertInto(db);
  const exerciseId = insert(
    `INSERT INTO Exercise_Instance
       (sync_id, sync_version, workout_type_instance_id, exercise_name, exercise_order, sets, done)
     VALUES (?, 1, ?, ?, ?, ?, 1);`,
    `${name}-${workoutId}`,
    workoutId,
    name,
    order,
    sets.length
  );

  sets.forEach(([weight, reps], index) =>
    insert(
      `INSERT INTO "Set" (sync_id, sync_version, set_number, exercise_instance_id, weight, reps, done)
       VALUES (?, 1, ?, ?, ?, ?, 1);`,
      `${name}-${workoutId}-set-${index + 1}`,
      index + 1,
      exerciseId,
      weight,
      reps
    )
  );

  return exerciseId;
}

const all = (db, sql, ...params) => db.sqlite.prepare(sql).all(...params);
const count = (db, table) =>
  Number(db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table};`).get().n);
const workoutBySyncId = (db, syncId) =>
  db.sqlite
    .prepare("SELECT * FROM Workout_Type_Instance WHERE sync_id = ?;")
    .get(syncId);
const exercisesOf = (db, workoutId) =>
  all(
    db,
    `SELECT exercise_name, sets, needs_sync FROM Exercise_Instance
     WHERE workout_type_instance_id = ? ORDER BY exercise_order;`,
    workoutId
  );
const setsOf = (db, workoutId) =>
  all(
    db,
    `SELECT e.exercise_name, s.set_number, s.weight, s.reps, s.needs_sync
     FROM "Set" s JOIN Exercise_Instance e
       ON e.exercise_instance_id = s.exercise_instance_id
     WHERE e.workout_type_instance_id = ?
     ORDER BY e.exercise_order, s.set_number;`,
    workoutId
  );
const cloudIdOf = (row, column) => Number(row.cloud_id ?? row[column]);

/** The requests `run` makes. */
async function requestsDuring(run) {
  const start = cloud.requests.length;
  await run();
  return cloud.requests.slice(start);
}

const WRITES = new Set(["insert", "update", "upsert", "delete"]);
const STRENGTH_TABLES = new Set(["workout_type_instance", "exercise_instance", "set"]);

/* ---------------------------------------------------------- the planner -- */

function plannerTests() {
  const workouts = [
    { workout_id: 1, cloud_id: 11, sync_version: 3, workout_type: "Resistance" },
    // The named column, when cloud_id is empty.
    { workout_id: 2, cloud_workout_type_instance_id: 12, sync_version: 1, workout_type: "StrengthTraining" },
    // An empty type is strength, as the repository counts it.
    { workout_id: 3, cloud_id: 13, sync_version: 1, workout_type: "" },
    { workout_id: 4, cloud_id: 14, sync_version: 1, workout_type: "Walk" },
    { workout_id: 5, cloud_id: null, sync_version: 1, workout_type: "Resistance" },
    { workout_id: 6, cloud_id: 16, sync_version: 1, workout_type: "Resistance", deleted_at: "2026-12-01T00:00:00Z" },
    { workout_id: 7, cloud_id: 17, sync_version: 1, workout_type: "Resistance" },
    { workout_id: 8, cloud_id: 18, sync_version: 1, workout_type: "Legs" },
  ];
  const exercises = [
    { exercise_instance_id: 70, workout_type_instance_id: 7 },
    // A deleted exercise still counts: the workout is not empty, it was emptied.
    { exercise_instance_id: 80, workout_type_instance_id: 8, deleted_at: 1 },
  ];

  const missing = findWorkoutsMissingExercises({ workouts, exercises });
  assert.deepStrictEqual(
    missing.map((entry) => entry.cloudId),
    [11, 12, 13],
    "the strength workouts with a cloud row and no exercise row on the phone, and only those"
  );
  assert.strictEqual(missing[0].key, strengthBackfillKey("workout", 11, 3));

  const askedOnce = new Set(missing.map((entry) => entry.key));
  assert.deepStrictEqual(
    findWorkoutsMissingExercises({ workouts, exercises, asked: askedOnce }),
    [],
    "a workout asked about at this version is not asked again"
  );
  assert.deepStrictEqual(
    findWorkoutsMissingExercises({
      workouts: [{ ...workouts[0], sync_version: 4 }],
      exercises,
      asked: askedOnce,
    }).map((entry) => entry.cloudId),
    [11],
    "once its row changes it is"
  );

  const exerciseRows = [
    { exercise_instance_id: 1, cloud_id: 101, sync_version: 1, sets: 3 },
    { exercise_instance_id: 2, cloud_exercise_instance_id: 102, sync_version: 1, sets: 2 },
    { exercise_instance_id: 3, cloud_id: 103, sync_version: 1, sets: 3 },
    // Planned 0: what refreshExerciseDerivedFieldsFromSets writes on an
    // exercise whose sets have not come down. Still asked for.
    { exercise_instance_id: 4, cloud_id: 104, sync_version: 1, sets: 0 },
    { exercise_instance_id: 5, cloud_id: null, sync_version: 1, sets: 3 },
    { exercise_instance_id: 6, cloud_id: 106, sync_version: 1, sets: 3, deleted_at: 9 },
  ];
  assert.deepStrictEqual(
    findExercisesMissingSets({
      exercises: exerciseRows,
      exerciseIdsWithSets: new Set([3]),
    }).map((entry) => entry.cloudId),
    [101, 102, 104],
    "the exercises with a cloud row and no set on the phone, whatever count they carry"
  );

  assert.deepStrictEqual(chunkIds([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepStrictEqual(chunkIds([], 2), []);
  assert.strictEqual(
    chunkIds(Array.from({ length: 120 }, (_, index) => index + 1)).length,
    3,
    "fifty a request by default"
  );
}

/* ------------------------------------------------------------ the tests -- */

(async () => {
  plannerTests();

  // The phone that trains puts everything in the cloud.
  const trainingPhone = createDatabase("training");
  const training = seedTrainingPhone(trainingPhone);
  await pushDirtyStrengthHierarchyWithCloud(trainingPhone);

  assert.strictEqual(cloud.rows("exercise_instance").length, 2, "both exercises reached the cloud");
  assert.strictEqual(cloud.rows("set").length, 4, "and their four sets");

  // 2. The gap: the workout pull alone, as on the emulator.
  const lookingPhone = createDatabase("looking");
  await syncWorkoutTypeInstancesWithCloud(lookingPhone);

  const finished = workoutBySyncId(lookingPhone, "finished");
  const empty = workoutBySyncId(lookingPhone, "empty");
  const walk = workoutBySyncId(lookingPhone, "walk");
  assert.ok(finished && empty && walk, "the workout rows come down with the workout pull");
  assert.strictEqual(
    count(lookingPhone, "Exercise_Instance"),
    0,
    "and nothing under them: this is the state the second phone was left in"
  );

  // 3. The pull fills it, asking only for the strength workouts that are empty.
  const firstPass = await requestsDuring(() =>
    pullMissingStrengthDataFromCloud(lookingPhone)
  );

  assert.deepStrictEqual(
    exercisesOf(lookingPhone, finished.workout_id).map((row) => [row.exercise_name, row.sets, row.needs_sync]),
    [["Squat", 2, 0], ["Bench Press", 2, 0]],
    "the finished workout has its exercises, clean"
  );
  assert.deepStrictEqual(
    setsOf(lookingPhone, finished.workout_id).map((row) => [
      row.exercise_name,
      row.set_number,
      row.weight,
      row.reps,
      row.needs_sync,
    ]),
    [
      ["Squat", 1, 100, 5, 0],
      ["Squat", 2, 105, 5, 0],
      ["Bench Press", 1, 80, 8, 0],
      ["Bench Press", 2, 80, 7, 0],
    ],
    "and their sets"
  );
  assert.strictEqual(exercisesOf(lookingPhone, empty.workout_id).length, 0);
  assert.strictEqual(exercisesOf(lookingPhone, walk.workout_id).length, 0);

  const exerciseReads = firstPass.filter(
    (request) => request.table === "exercise_instance" && request.op === "select"
  );
  assert.ok(exerciseReads.length >= 1, "the exercises were asked for");
  for (const request of exerciseReads) {
    assert.strictEqual(request.ins.length, 1, "never the whole exercise table");
    assert.strictEqual(request.ins[0].column, "cloud_workout_type_instance_id");
  }
  assert.deepStrictEqual(
    exerciseReads.flatMap((request) => request.ins[0].values).sort((a, b) => a - b),
    [
      cloudIdOf(finished, "cloud_workout_type_instance_id"),
      cloudIdOf(empty, "cloud_workout_type_instance_id"),
    ].sort((a, b) => a - b),
    "for the two empty strength workouts, not the walk"
  );

  const setReads = firstPass.filter(
    (request) => request.table === "set" && request.op === "select"
  );
  assert.ok(setReads.length >= 1, "the sets were asked for");
  for (const request of setReads) {
    assert.strictEqual(request.ins.length, 1, "never the whole set table");
    assert.strictEqual(request.ins[0].column, "cloud_exercise_instance_id");
  }

  assert.deepStrictEqual(
    firstPass.filter(
      (request) => STRENGTH_TABLES.has(request.table) && WRITES.has(request.op)
    ),
    [],
    "the pull writes no strength row to the cloud"
  );

  // 4a. A second pass has nothing to ask: the empty workout was asked about at
  // this version already.
  const secondPass = await requestsDuring(() =>
    pullMissingStrengthDataFromCloud(lookingPhone)
  );
  assert.deepStrictEqual(
    secondPass.filter((request) => STRENGTH_TABLES.has(request.table)),
    [],
    "a second pass asks the cloud nothing"
  );

  // 4b. The empty workout is trained on the other phone: it gets exercises,
  // and its row changes. The next workout pull and pass bring them.
  addExercise(trainingPhone, training.emptyId, "Deadlift", 1, [[140, 3]]);
  trainingPhone.sqlite
    .prepare(
      `UPDATE Workout_Type_Instance
       SET done = 1, needs_sync = 1, sync_version = sync_version + 1000
       WHERE workout_id = ?;`
    )
    .run(training.emptyId);
  await pushDirtyStrengthHierarchyWithCloud(trainingPhone);

  await syncWorkoutTypeInstancesWithCloud(lookingPhone);
  await pullMissingStrengthDataFromCloud(lookingPhone);
  assert.deepStrictEqual(
    setsOf(lookingPhone, empty.workout_id).map((row) => [row.exercise_name, row.weight, row.reps]),
    [["Deadlift", 140, 3]],
    "a workout asked about empty is asked again once its row changes"
  );

  // 4c. A request that fails is asked again on the next pass.
  const unluckyPhone = createDatabase("unlucky");
  await syncWorkoutTypeInstancesWithCloud(unluckyPhone);
  cloud.failNextSelectOn("exercise_instance");
  await assert.rejects(() => pullMissingStrengthDataFromCloud(unluckyPhone));
  assert.strictEqual(count(unluckyPhone, "Exercise_Instance"), 0);
  await pullMissingStrengthDataFromCloud(unluckyPhone);
  assert.strictEqual(
    count(unluckyPhone, "Exercise_Instance"),
    3,
    "nothing is remembered from a failed pass"
  );
  assert.strictEqual(count(unluckyPhone, '"Set"'), 5);

  // 5. Exercises that came down without their sets - here by the full exercise
  // sync, which stops above the sets - get them, whatever count they carry.
  const halfPhone = createDatabase("half");
  await syncExerciseInstancesWithCloud(halfPhone);
  assert.strictEqual(count(halfPhone, "Exercise_Instance"), 3);
  assert.strictEqual(count(halfPhone, '"Set"'), 0, "the exercises came, the sets did not");
  // Opening any workout runs this over every exercise on the phone, and writes
  // sets = 0 on each one whose sets have not come down. They must still come.
  await weightliftingRepository.refreshExerciseDerivedFieldsFromSets(halfPhone);
  assert.deepStrictEqual(
    all(halfPhone, "SELECT DISTINCT sets FROM Exercise_Instance;").map((row) => row.sets),
    [0],
    "the refresh wrote a planned count of 0 on every exercise without sets"
  );

  const halfPass = await requestsDuring(() =>
    pullMissingStrengthDataFromCloud(halfPhone)
  );
  assert.strictEqual(count(halfPhone, '"Set"'), 5, "the sets follow");
  assert.deepStrictEqual(
    halfPass.filter(
      (request) => request.table === "exercise_instance" && request.op === "select"
    ),
    [],
    "no workout was empty, so no exercise was asked for"
  );

  // 6. The mounted component runs it, after the workout pull.
  const component = read("src", "Sync", "WorkoutTypeInstanceSync.js").replace(/\r\n/g, "\n");
  const pullAt = component.indexOf("programService.syncWorkoutTypeInstancesWithCloud(db)");
  const backfillAt = component.indexOf("programService.pullMissingStrengthDataFromCloud(db)");
  assert.ok(pullAt !== -1, "WorkoutTypeInstanceSync no longer pulls workouts");
  assert.ok(
    backfillAt > pullAt,
    "WorkoutTypeInstanceSync must run pullMissingStrengthDataFromCloud after the workout pull"
  );
  assert.ok(
    /enqueueSync\(\(\) =>\s*programService\.pullMissingStrengthDataFromCloud\(db\)/.test(component),
    "and through enqueueSync, like every other sync"
  );

  console.log("strength backfill ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
