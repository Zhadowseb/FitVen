#!/usr/bin/env node
// A phone whose database started over, next to a cloud that still has the
// person's old workouts. The new rows count from 1 again, so their local
// numbers are the old rows' numbers. A build before the sync fixes took a cloud
// row with the same number for its own and wrote the new workout over the old.
//
// Here: the old cloud rows stay byte for byte as they were, the new ones get
// rows of their own, and nothing is there twice - online after an offline
// start, after a restart, after an answer that got lost at any point of the
// push, and after a delete. And a database an older build has already damaged
// is opened by this one without the damage growing.
//
// Real services, a real SQLite database set up by the app's own start-up, one
// in-memory cloud (lib/syncPhones.js). Everything in it is made up.

const assert = require("assert");
const { DatabaseSync } = require("node:sqlite");
const load = require("./lib/loadAppModule");
const { cloud, cloudRow, openPhone, rows, seedWorkout } = require("./lib/syncPhones");

console.info = console.warn = console.error = () => {};

const TABLES = ["Program", "Mesocycle", "Microcycle", "Day", "workout_type_instance", "exercise_instance", "set"];
const NUMBER = {
  Day: "local_day_id",
  workout_type_instance: "local_workout_type_instance_id",
  exercise_instance: "local_exercise_instance_id",
  set: "local_set_id",
};
// The local table, its key and the column that remembers the cloud row.
const LOCAL = {
  Day: ["Day", "day_id", "cloud_day_id"],
  workout_type_instance: ["Workout_Type_Instance", "workout_id", "cloud_workout_type_instance_id"],
  exercise_instance: ["Exercise_Instance", "exercise_instance_id", "cloud_exercise_instance_id"],
  set: ["Set", "sets_id", "cloud_set_id"],
};

// ---- the app, and its connection ----------------------------------------------

let app = null;
// online | offline | { loseAnswerAfter: n }: the nth write arrives, its answer
// does not, and the connection is gone from there on.
let network = "online";
let writes = 0;
let written = [];

/** The app starts: every module is new, and start-up runs on the database there is. */
async function startApp(db) {
  load.stubModule("a restart", {}); // clears every loaded module
  load("src/Utils/deviceIdentity.js").getStableSyncDeviceId = async () => "this-phone";

  const { supabase } = load("src/Database/supaBaseClient.js");
  const from = supabase.from.original ?? supabase.from;

  supabase.from = (table) => {
    const query = from(table);
    const run = query.then;
    let op = "select";
    let payload = null;

    for (const name of ["insert", "update", "upsert", "delete"]) {
      const write = query[name];
      query[name] = (value) => ((op = name), (payload = value), write(value));
    }
    query.then = (resolve, reject) =>
      Promise.resolve()
        .then(async () => {
          const gone = { data: null, error: { message: "TypeError: Network request failed" } };
          if (network === "offline") return gone;
          const result = await new Promise((done, failed) => run(done, failed));
          if (op !== "select" && TABLES.includes(table)) {
            writes += 1;
            written.push({ table, op, payload });
            if (network.loseAnswerAfter === writes) {
              network = "offline";
              return gone;
            }
          }
          return result;
        })
        .then(resolve, reject);
    return query;
  };
  supabase.from.original = from;

  app = {
    programService: load("src/Services/programService.js"),
    weightliftingService: load("src/Services/weightliftingService.js"),
    enqueueSync: load("src/Services/syncScheduler.js").enqueueSync,
  };

  await load("src/Database/db.js").initializeDatabase(db);
}

async function settle() {
  for (let round = 0; round < 8; round += 1) {
    await new Promise((resolve) => setTimeout(resolve, 5));
    await app.enqueueSync(async () => {});
  }
}

/** What App.js mounts for the workouts (Sync/SetSync.js), and what a workout screen pulls. */
async function sync(db) {
  const { enqueueSync, programService } = app;
  await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(db)).catch(() => {});
  await settle();
  await enqueueSync(() => programService.syncSetsWithCloud(db)).catch(() => {});
  await settle();
}

// ---- the cloud and the phone ---------------------------------------------------

/** Three old workouts whose rows are numbered 1, 2, 3 ... - what a phone that starts over counts through again. */
function seedOldCloud() {
  cloud.tables = {};
  seedWorkout({ id: 11, number: 1, date: "2030-01-01", exercises: [[21, "Exercise A", 30], [22, "Exercise B", 20]] });
  seedWorkout({ id: 12, number: 2, date: "2030-01-03", exercises: [[23, "Exercise C", 5], [24, "Exercise D", 15]] });
  seedWorkout({ id: 13, number: 3, date: "2030-01-05", exercises: [[25, "Exercise A", 32], [26, "Exercise C", 6]] });
  for (const [table, column] of Object.entries(NUMBER)) {
    rows(table).forEach((row, index) => { row[column] = index + 1; });
  }
}

// local_watchers is not the row's own: the cloud counts which phones have it.
const image = (row) => JSON.stringify({ ...row, local_watchers: null });
const cloudImage = () =>
  Object.fromEntries(TABLES.map((table) => [table, new Map(rows(table).map((row) => [row.id, image(row)]))]));

/** Every row in `before` is still there and still the same. */
function assertUntouched(before, message) {
  for (const table of TABLES) {
    for (const [id, text] of before[table]) {
      const row = cloudRow(table, id);
      assert.ok(row, `${message}: an old ${table} row is gone`);
      assert.strictEqual(image(row), text, `${message}: an old ${table} row was changed`);
    }
  }
}

const NEW_WORKOUT = [["Exercise E", [41, 42]], ["Exercise A", [43]], ["Exercise F", [44, 45, 46]]];
const describe = (list) => list.map(({ name, weights }) => `${name} ${weights.join("/")}`);
const NEW_NAMES = describe(NEW_WORKOUT.map(([name, weights]) => ({ name, weights })));

/** What a person does in the gym, through the services the screens call. */
async function train(db, date, plan = NEW_WORKOUT) {
  const { programService, weightliftingService } = app;
  const { workout_id: workoutId } = await programService.createQuickWorkout(db, {
    date, workoutType: "Resistance", label: "Made up", startedFrom: "other",
  });

  for (const [exerciseName, weights] of plan) {
    await weightliftingService.addExerciseToWorkout(db, { workoutId, exerciseName });
    const exercise = db.sqlite
      .prepare("SELECT exercise_instance_id AS id FROM Exercise_Instance WHERE workout_type_instance_id = ? ORDER BY exercise_instance_id DESC LIMIT 1")
      .get(workoutId);
    for (let extra = 1; extra < weights.length; extra += 1) await weightliftingService.addSetToExercise(db, exercise.id);
    const sets = db.sqlite.prepare('SELECT sets_id FROM "Set" WHERE exercise_instance_id = ? ORDER BY set_number').all(exercise.id);
    for (const [index, set] of sets.entries()) {
      await weightliftingService.updateSetWeight(db, { setId: set.sets_id, weight: weights[index] });
      await weightliftingService.updateSetField(db, { field: "reps", value: 5, setId: set.sets_id });
      await weightliftingService.updateStrengthSetDone(db, { workoutId, setId: set.sets_id, done: 1 });
    }
  }
  await settle();
  return workoutId;
}

/** A phone that started over, trained offline on it. */
async function startedOver({ before = async () => {} } = {}) {
  seedOldCloud();
  const db = openPhone();
  // Start-up makes the tables itself, the way it does on a new database.
  db.sqlite = null;
  const sqlite = new DatabaseSync(":memory:");
  Object.assign(db, facade(sqlite));
  network = "offline";
  writes = 0;
  written = [];
  await startApp(db);
  await before(db);
  const workoutId = await train(db, new Date(2031, 0, 6));
  return { db, workoutId, old: cloudImage() };
}

function facade(sqlite) {
  const bind = (params) =>
    (params.length === 1 && Array.isArray(params[0]) ? params[0] : params).map((value) =>
      value === undefined ? null : typeof value === "boolean" ? Number(value) : value
    );
  return {
    sqlite,
    databasePath: `made-up-${Math.random()}`,
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, ...params) => {
      const result = sqlite.prepare(sql).run(...bind(params));
      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getAllAsync: async (sql, ...params) => sqlite.prepare(sql).all(...bind(params)).map((row) => ({ ...row })),
    getFirstAsync: async (sql, ...params) => {
      const row = sqlite.prepare(sql).get(...bind(params));
      return row ? { ...row } : null;
    },
    isInTransactionAsync: async () => Boolean(sqlite.isTransaction),
  };
}

const all = (db, sql, ...params) => db.sqlite.prepare(sql).all(...params).map((row) => ({ ...row }));

function phoneWorkout(db, workoutId) {
  const exercises = all(db, "SELECT exercise_instance_id AS id, exercise_name AS name FROM Exercise_Instance WHERE workout_type_instance_id = ? ORDER BY exercise_order, id", workoutId);
  return describe(exercises.map(({ id, name }) => ({
    name, weights: all(db, 'SELECT weight FROM "Set" WHERE exercise_instance_id = ? ORDER BY set_number', id).map((set) => set.weight),
  })));
}
function cloudWorkout(cloudId) {
  const exercises = rows("exercise_instance")
    .filter((row) => row.cloud_workout_type_instance_id === cloudId && !row.is_deleting && !row.deleted_at)
    .sort((a, b) => a.exercise_order - b.exercise_order);
  return describe(exercises.map(({ id, exercise_name: name }) => ({
    name,
    weights: rows("set")
      .filter((set) => set.cloud_exercise_instance_id === id && !set.is_deleting && !set.deleted_at)
      .sort((a, b) => a.set_number - b.set_number).map((set) => set.weight),
  })));
}
const cloudIdOf = (db, workoutId) =>
  all(db, "SELECT cloud_workout_type_instance_id AS id FROM Workout_Type_Instance WHERE workout_id = ?", workoutId)[0]?.id;

/** Each row on the phone has one cloud row of its own, with the same sync id, and no cloud row is there twice. */
function assertOwnRows(db, message) {
  for (const [table, [localTable, , cloudColumn]] of Object.entries(LOCAL)) {
    const local = all(db, `SELECT ${cloudColumn} AS cloudId, sync_id AS syncId FROM "${localTable}"`);
    for (const { cloudId, syncId } of local) {
      assert.ok(cloudId, `${message}: a ${table} row has no cloud row`);
      assert.strictEqual(cloudRow(table, cloudId)?.sync_id, syncId, `${message}: a ${table} row points at another one's cloud row`);
    }
    assert.strictEqual(new Set(local.map((row) => row.cloudId)).size, local.length, `${message}: two ${table} rows share a cloud row`);
    const ids = rows(table).map((row) => row.sync_id);
    assert.strictEqual(new Set(ids).size, ids.length, `${message}: a ${table} is in the cloud twice`);
  }
}

const NEW_ROWS = { Day: 1, workout_type_instance: 1, exercise_instance: 3, set: 6 };
function assertUploadedOnce(db, workoutId, old, message) {
  assertUntouched(old, message);
  assertOwnRows(db, message);
  for (const [table, count] of Object.entries(NEW_ROWS)) {
    assert.strictEqual(rows(table).length - old[table].size, count, `${message}: new ${table} rows in the cloud`);
  }
  assert.deepStrictEqual(phoneWorkout(db, workoutId), NEW_NAMES, `${message}: the workout on the phone`);
  assert.deepStrictEqual(cloudWorkout(cloudIdOf(db, workoutId)), NEW_NAMES, `${message}: the workout in the cloud`);
}

// ---- damage --------------------------------------------------------------------

/**
 * What a build before the fixes left behind: every new row that found an old
 * cloud row with its number is in that row, its own content written over the
 * old one's; the rest have rows of their own. The phone's rows believe the
 * cloud rows are theirs, and are marked as uploaded.
 */
async function damagedByAnOlderBuild({ dirty = false } = {}) {
  const phone = await startedOver();
  const { db } = phone;
  const own = await uploadTemplate(db);
  const cloudIds = {};
  const taken = {};

  for (const [table, [localTable, key, cloudColumn]] of Object.entries(LOCAL)) {
    cloudIds[table] = new Map();
    taken[table] = [];
    for (const row of all(db, `SELECT ${key} AS id, sync_id AS syncId FROM "${localTable}" ORDER BY ${key}`)) {
      const payload = { ...own[table].get(row.syncId) };
      for (const [column, parent] of [["cloud_day_id", "Day"], ["cloud_workout_type_instance_id", "workout_type_instance"], ["cloud_exercise_instance_id", "exercise_instance"]]) {
        if (column in payload && payload[column] != null) payload[column] = cloudIds[parent].get(payload[column]) ?? payload[column];
      }
      const target = rows(table).find((candidate) => candidate[NUMBER[table]] === row.id);
      const ownId = payload.id;
      if (target) {
        Object.assign(target, payload, { id: target.id });
        taken[table].push(target.id);
      } else {
        rows(table).push({ ...payload, [NUMBER[table]]: row.id });
      }
      const cloudId = target?.id ?? ownId;
      cloudIds[table].set(ownId, cloudId);
      db.sqlite
        .prepare(`UPDATE "${localTable}" SET ${cloudColumn} = ?, cloud_id = ?, needs_sync = ? WHERE ${key} = ?`)
        .run(cloudId, cloudId, dirty ? 1 : 0, row.id);
    }
  }
  return { ...phone, taken, damaged: cloudImage() };
}

/** The rows as the app itself would upload them, by sync id, made in a cloud of their own. */
async function uploadTemplate(db) {
  const kept = cloud.tables;
  const dump = {};
  for (const [localTable] of Object.values(LOCAL)) dump[localTable] = all(db, `SELECT * FROM "${localTable}"`);
  const copy = facade(new DatabaseSync(":memory:"));
  cloud.tables = {};
  network = "offline";
  await startApp(copy);
  for (const [localTable] of Object.values(LOCAL)) {
    for (const row of dump[localTable]) {
      const columns = Object.keys(row);
      copy.sqlite.prepare(`INSERT INTO "${localTable}" (${columns.map((column) => `"${column}"`).join(",")}) VALUES (${columns.map(() => "?").join(",")})`).run(...Object.values(row));
    }
  }
  network = "online";
  await sync(copy);
  const own = Object.fromEntries(Object.keys(LOCAL).map((table) => [table, new Map(rows(table).map((row) => [row.sync_id, row]))]));
  cloud.tables = kept;
  network = "offline";
  await startApp(db);
  return own;
}

/** What differs from `before`, as "table: columns". */
function changes(before) {
  const found = [];
  for (const table of TABLES) {
    for (const [id, text] of before[table]) {
      const row = cloudRow(table, id);
      if (!row) { found.push(`${table}: gone`); continue; }
      const was = JSON.parse(text);
      const now = JSON.parse(image(row));
      const columns = [...new Set([...Object.keys(was), ...Object.keys(now)])].filter((column) => JSON.stringify(was[column]) !== JSON.stringify(now[column]));
      if (columns.length) found.push(`${table}: ${columns.sort().join(", ")}`);
    }
    if (rows(table).length > before[table].size) found.push(`${table}: ${rows(table).length - before[table].size} new`);
  }
  return found;
}

// ---- the cases -------------------------------------------------------------------

const cases = {
  "trained offline, then online: the old workouts stay, the new one gets its own rows": async () => {
    const { db, workoutId, old } = await startedOver();
    for (const [table, [localTable, key]] of Object.entries(LOCAL)) {
      const numbers = all(db, `SELECT ${key} AS id FROM "${localTable}"`).map((row) => row.id);
      assert.ok(numbers.some((number) => rows(table).some((row) => row[NUMBER[table]] === number)), `the ${table} numbers collide`);
    }
    network = "online";
    await sync(db);
    assertUploadedOnce(db, workoutId, old, "online");
    await sync(db);
    assertUploadedOnce(db, workoutId, old, "a second sync");
    await startApp(db);
    await sync(db);
    assertUploadedOnce(db, workoutId, old, "a restart and a third sync");
  },

  "the app is closed offline and first gets online at the next start": async () => {
    const { db, workoutId, old } = await startedOver();
    await sync(db);
    await startApp(db);
    network = "online";
    await sync(db);
    assertUploadedOnce(db, workoutId, old, "online after a restart");
  },

  "an answer that got lost, at every write of the push, with a restart before the next try": async () => {
    const whole = await startedOver();
    network = "online";
    await sync(whole.db);
    const count = writes;
    assert.ok(count >= 11, "there is a push to interrupt");

    for (let nth = 1; nth <= count; nth += 1) {
      const { db, workoutId, old } = await startedOver();
      network = { loseAnswerAfter: nth };
      await sync(db);
      assertUntouched(old, `the answer to write ${nth} was lost`);
      network = "offline";
      await startApp(db);
      network = "online";
      await sync(db);
      await sync(db);
      assertUploadedOnce(db, workoutId, old, `after the lost answer to write ${nth}`);
    }
  },

  "deleting the new workout takes only the new workout": async () => {
    for (const when of ["after the upload", "before it was ever online", "offline, with a restart"]) {
      const { db, workoutId, old } = await startedOver();
      if (when !== "before it was ever online") {
        network = "online";
        await sync(db);
      }
      if (when !== "after the upload") network = "offline";
      await app.programService.deleteWorkout(db, workoutId);
      await settle();
      if (when !== "after the upload") {
        await startApp(db);
        network = "online";
      }
      await sync(db);
      await sync(db);
      assertUntouched(old, `deleted ${when}`);
      assert.ok(!all(db, "SELECT 1 FROM Workout_Type_Instance WHERE workout_id = ? AND label = 'Made up'", workoutId).length, "gone from the phone");
      for (const table of ["workout_type_instance", "exercise_instance", "set"]) {
        assert.deepStrictEqual(rows(table).filter((row) => !old[table].has(row.id) && !row.is_deleting), [], `deleted ${when}: ${table} left in the cloud`);
      }
    }
  },

  "a database an older build damaged: opened by this one, no old row is touched further": async () => {
    for (const dirty of [false, true]) {
      const { db, workoutId, taken, damaged } = await damagedByAnOlderBuild({ dirty });
      const kind = dirty ? "damaged and waiting to upload" : "damaged";
      assert.ok(taken.workout_type_instance.length && taken.exercise_instance.length && taken.set.length, "rows were taken over");
      const before = phoneWorkout(db, workoutId);
      assert.deepStrictEqual(before, NEW_NAMES);

      await startApp(db);
      network = "online";
      await sync(db);
      await startApp(db);
      await sync(db);

      if (process.env.SHOW_CHANGES) console.log(kind, changes(damaged));
      assertUnharmed(damaged, taken, kind);
      assert.deepStrictEqual(phoneWorkout(db, workoutId), NEW_NAMES, `${kind}: the phone still has the new workout`);
    }
  },

  "a damaged database trained on again: the next workout is whole and takes nothing": async () => {
    const { db, taken, damaged } = await damagedByAnOlderBuild();
    await startApp(db);
    const next = await train(db, new Date(2031, 0, 8), [["Exercise G", [51, 52]], ["Exercise B", [53]]]);
    network = "online";
    await sync(db);
    await startApp(db);
    await sync(db);
    if (process.env.SHOW_CHANGES) console.log("trained again", changes(damaged));
    assertUnharmed(damaged, taken, "trained again");
    assert.deepStrictEqual(cloudWorkout(cloudIdOf(db, next)), ["Exercise G 51/52", "Exercise B 53"]);
    assert.ok(!damaged.workout_type_instance.has(cloudIdOf(db, next)), "in a row of its own");
  },
};

/**
 * Every cloud row of the damaged state still says the same training (start-up
 * may work out the new workout's own `done` and upload that), and no row that
 * was never taken changed at all.
 */
function assertUnharmed(damaged, taken, message) {
  const CONTENT = ["exercise_name", "weight", "reps", "date", "label", "set_number", "sync_id", "is_deleting", "deleted_at",
    "cloud_day_id", "cloud_workout_type_instance_id", "cloud_exercise_instance_id", "failed"];
  for (const table of TABLES) {
    for (const [id, text] of damaged[table]) {
      const row = cloudRow(table, id);
      assert.ok(row, `${message}: a ${table} row is gone`);
      const isNew = taken[table]?.includes(id) || !String(JSON.parse(text).sync_id).match(/^(day|w|e|s)\d+$/);
      if (!isNew) {
        assert.strictEqual(image(row), text, `${message}: an old ${table} row that was still whole was changed`);
      } else {
        for (const column of CONTENT) {
          assert.deepStrictEqual(row[column], JSON.parse(text)[column], `${message}: ${table}.${column} changed`);
        }
      }
    }
  }
}

(async () => {
  let failed = 0;
  for (const [name, run] of Object.entries(cases)) {
    try {
      await run();
      console.log(`ok - ${name}`);
    } catch (error) {
      failed += 1;
      process.exitCode = 1;
      console.log(`not ok - ${name}\n    ${String(error?.stack ?? error).split("\n").slice(0, process.env.SHOW_STACK ? 12 : 1).join("\n    ")}`);
    }
  }
  console.log(failed ? `phone started over: ${failed} of ${Object.keys(cases).length} cases failed` : "phone started over: all checks passed");
})();
