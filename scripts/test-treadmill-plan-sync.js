// A treadmill plan goes to the cloud (public.treadmill_plan) and comes back
// to a phone that does not have it. What must hold:
// - a plan is only sent once its workout is in the cloud, and never empty,
//   which would wipe the one another phone sent;
// - before the migration has run nothing is sent and the marks are kept;
// - a change made while a plan was on its way stays marked;
// - what is on the phone is never overwritten by what comes down;
// - every write to a treadmill plan marks it, and a copy marks the copy.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

/* ------------------------------------------------------------ the shape -- */

const snapshot = loadAppModule("src/Utils/treadmillPlanSnapshot.js");

const rows = [
  { Run_id: 1, workout_id: 9, type: "warm-up", set_number: 1, is_pause: 0, distance: 0.8, pace: "7:30", time: 6, done: 1, actual_distance: 0.8, actual_duration_seconds: 360.4, actual_pace: 7.5 },
  { Run_id: 2, workout_id: 9, type: "WORKING_SET", set_number: 1, is_pause: 0, distance: 0.4, pace: "4:37", time: 1.85, done: 0 },
  { Run_id: 3, workout_id: 9, type: "WORKING_SET", set_number: 2, is_pause: 1, distance: 0.2, pace: "7:30", time: 1.5, done: 0 },
  { Run_id: 4, workout_id: 9, type: "SPRINT", set_number: 1, is_pause: 0, distance: 1 },
  { Run_id: 5, workout_id: 9, type: "COOLDOWN", set_number: 0, is_pause: 0, distance: 1 },
];

const steps = snapshot.snapshotFromRows(rows);

assert.strictEqual(steps.length, 3, "a row the Run table would refuse is left out");
assert.deepStrictEqual(steps[0], {
  type: "WARMUP",
  set_number: 1,
  is_pause: 0,
  distance: 0.8,
  pace: "7:30",
  time: 6,
  actual_distance: 0.8,
  actual_duration_seconds: 360,
  actual_pace: 7.5,
  done: 1,
});
assert.strictEqual(steps[1].distance, 0.4, "a distance keeps its decimals");
assert.strictEqual(steps[2].is_pause, 1);
assert.ok(!("Run_id" in steps[0]) && !("workout_id" in steps[0]), "the phone's own ids stay on the phone");

assert.deepStrictEqual(snapshot.rowsFromSnapshot(null), []);
assert.deepStrictEqual(snapshot.rowsFromSnapshot({ type: "WARMUP" }), []);
assert.deepStrictEqual(snapshot.rowsFromSnapshot(steps), steps, "what goes up comes back the same");
assert.deepStrictEqual(
  snapshot.rowsFromSnapshot([{ type: "COOLDOWN", set_number: "2", distance: -1, done: true }])[0],
  { type: "COOLDOWN", set_number: 2, is_pause: 0, distance: null, pace: null, time: null, actual_distance: null, actual_duration_seconds: null, actual_pace: null, done: 1 }
);

assert.deepStrictEqual(snapshot.buildTreadmillPlanCloudRow({ userId: "u1", cloudWorkoutId: 42, rows }), {
  workout_type_instance_id: 42,
  user_id: "u1",
  format: 1,
  steps,
});

assert.strictEqual(snapshot.cloudWorkoutIdOf({ cloud_id: 7, cloud_workout_type_instance_id: 3 }), 7);
assert.strictEqual(snapshot.cloudWorkoutIdOf({ cloud_id: null, cloud_workout_type_instance_id: 3 }), 3);
assert.strictEqual(snapshot.cloudWorkoutIdOf({ cloud_id: null, cloud_workout_type_instance_id: null }), null);
assert.strictEqual(snapshot.cloudWorkoutIdOf(null), null);

assert.strictEqual(snapshot.isMissingTreadmillPlanTableError({ code: "42P01" }), true);
assert.strictEqual(snapshot.isMissingTreadmillPlanTableError({ code: "PGRST205" }), true);
assert.strictEqual(
  snapshot.isMissingTreadmillPlanTableError({ message: "Could not find the table 'public.treadmill_plan' in the schema cache" }),
  true
);
assert.strictEqual(snapshot.isMissingTreadmillPlanTableError({ code: "42501", message: "row-level security" }), false);
assert.strictEqual(snapshot.isMissingTreadmillPlanTableError(null), false);

/* ------------------------------------------------- the push and the pull -- */

// The real repository and transaction run against a phone database that
// answers the few statements they use; the cloud is a fake client.
function fakeWorld() {
  const world = {
    marks: [],
    runRows: new Map(),
    workouts: new Map(),
    cleared: [],
    inserted: [],
    upserts: [],
    upsertError: null,
    cloudSteps: null,
    selectError: null,
    selects: 0,
  };

  const rowsOf = (workoutId) => [
    ...(world.runRows.get(workoutId) ?? []),
    ...world.inserted.filter((entry) => entry.workoutId === workoutId),
  ];

  world.db = {
    databasePath: "treadmill-plan-sync-test",
    async execAsync() {},
    async getAllAsync(sql, params = []) {
      if (/FROM Treadmill_Plan_Sync/.test(sql)) return world.marks;
      if (/FROM Run\s+WHERE workout_id = \?/.test(sql)) return world.runRows.get(params[0]) ?? [];
      throw new Error(`Unexpected query: ${sql}`);
    },
    async getFirstAsync(sql, params = []) {
      if (/COUNT\(\*\) AS count FROM Run WHERE workout_id = \?/.test(sql)) return { count: rowsOf(params[0]).length };
      if (/FROM Workout_Type_Instance\s+WHERE workout_id = \?/.test(sql)) return world.workouts.get(params[0]) ?? null;
      throw new Error(`Unexpected query: ${sql}`);
    },
    async runAsync(sql, params = []) {
      if (/DELETE FROM Treadmill_Plan_Sync/.test(sql)) {
        world.cleared.push({ workoutId: params[0], version: params[1] });
        return { changes: 1 };
      }

      if (/INSERT INTO Run \(/.test(sql)) {
        const [workoutId, type, setNumber, isPause, distance, pace, time, actualDistance, actualDuration, actualPace, done] = params;
        world.inserted.push({
          workoutId,
          row: {
            type,
            set_number: setNumber,
            is_pause: isPause,
            distance,
            pace,
            time,
            actual_distance: actualDistance,
            actual_duration_seconds: actualDuration,
            actual_pace: actualPace,
            done,
          },
        });
        return { changes: 1 };
      }

      throw new Error(`Unexpected statement: ${sql}`);
    },
  };

  const query = {
    select() {
      return this;
    },
    eq() {
      return this;
    },
    async maybeSingle() {
      world.selects += 1;
      return { data: world.cloudSteps ? { steps: world.cloudSteps } : null, error: world.selectError };
    },
    async upsert(row, options) {
      const error = world.upsertError ? world.upsertError(row) : null;

      if (error) {
        return { error };
      }

      world.upserts.push({ row, options });
      return { error: null };
    },
  };

  world.supabase = {
    from: (table) => {
      assert.strictEqual(table, "treadmill_plan");
      return query;
    },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "u1" } } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      startAutoRefresh() {},
      stopAutoRefresh() {},
    },
    rpc: async () => ({ data: null, error: null }),
    functions: { invoke: async () => ({ data: null, error: null }) },
  };

  return world;
}

const world = fakeWorld();
const db = world.db;

loadAppModule.stubModule("@supabase/supabase-js", { createClient: () => world.supabase, processLock: () => {} });
loadAppModule.stubModule("react-native", {
  Platform: { OS: "android" },
  AppState: { addEventListener: () => ({ remove() {} }) },
  I18nManager: {},
  NativeModules: {},
});
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} },
});
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});
loadAppModule.stubModule("expo-constants", { default: {} });

const warnings = [];
const originalWarn = console.warn;
console.warn = (...args) => warnings.push(args);

const sync = loadAppModule("src/Services/cloudSync/treadmillPlanSync.js");

async function run() {
  // No one signed in: nothing is read.
  assert.strictEqual(await sync.pushTreadmillPlans(db, null), 0);

  world.marks = [
    { workout_id: 1, version: 3, workout_type: "Treadmill", cloud_id: 101, deleted_at: null },
    { workout_id: 2, version: 1, workout_type: "Treadmill", cloud_id: null, cloud_workout_type_instance_id: null, deleted_at: null },
    { workout_id: 3, version: 1, workout_type: "Treadmill", cloud_id: 103, deleted_at: null },
    { workout_id: 4, version: 2, workout_type: "Treadmill", cloud_id: 104, deleted_at: "2026-12-20" },
    { workout_id: 5, version: 1, workout_type: null, cloud_id: null, deleted_at: null },
  ];
  world.runRows.set(1, rows.slice(0, 3));

  assert.strictEqual(await sync.pushTreadmillPlans(db, "u1"), 1);
  assert.strictEqual(world.upserts.length, 1, "only the plan whose workout is in the cloud, with rows, is sent");
  assert.strictEqual(world.upserts[0].row.workout_type_instance_id, 101);
  assert.strictEqual(world.upserts[0].row.user_id, "u1");
  assert.strictEqual(world.upserts[0].row.steps.length, 3);
  assert.deepStrictEqual(world.upserts[0].options, { onConflict: "workout_type_instance_id" });
  assert.deepStrictEqual(
    world.cleared.map((mark) => mark.workoutId).sort(),
    [1, 3, 4, 5],
    "a workout not in the cloud yet keeps its mark; an empty, deleted or gone one is let go"
  );
  assert.deepStrictEqual(
    world.cleared.find((mark) => mark.workoutId === 1),
    { workoutId: 1, version: 3 },
    "the mark is taken off for the version that was sent, so a later change stays marked"
  );

  // Before the migration: the first refusal stops the pass, nothing is let go.
  world.cleared = [];
  world.upserts = [];
  world.marks = [
    { workout_id: 1, version: 4, workout_type: "Treadmill", cloud_id: 101, deleted_at: null },
    { workout_id: 6, version: 1, workout_type: "Treadmill", cloud_id: 106, deleted_at: null },
  ];
  world.runRows.set(6, rows.slice(1, 2));
  let attempts = 0;
  world.upsertError = () => {
    attempts += 1;
    return { code: "PGRST205", message: "Could not find the table 'public.treadmill_plan' in the schema cache" };
  };

  assert.strictEqual(await sync.pushTreadmillPlans(db, "u1"), 0);
  assert.strictEqual(attempts, 1, "a missing table is not asked again for every plan");
  assert.deepStrictEqual(world.cleared, [], "every plan stays marked until the table is there");

  // Any other refusal: that plan stays marked, the next one still goes.
  attempts = 0;
  world.upsertError = (row) => (row.workout_type_instance_id === 101 ? { code: "42501", message: "denied" } : null);
  assert.strictEqual(await sync.pushTreadmillPlans(db, "u1"), 1);
  assert.deepStrictEqual(world.cleared, [{ workoutId: 6, version: 1 }]);
  assert.ok(warnings.length > 0, "a refusal is logged");
  world.upsertError = null;

  // Down: a workout with rows on the phone does not ask the cloud.
  world.workouts.set(1, { workout_id: 1, workout_type: "Treadmill", cloud_id: 101 });
  assert.strictEqual(await sync.pullTreadmillPlan(db, 1), 0);
  assert.strictEqual(world.selects, 0);

  // Nor does one that is no treadmill run, or not in the cloud.
  world.workouts.set(7, { workout_id: 7, workout_type: "Walk", cloud_id: 107 });
  world.workouts.set(8, { workout_id: 8, workout_type: "Treadmill", cloud_id: null });
  assert.strictEqual(await sync.pullTreadmillPlan(db, 7), 0);
  assert.strictEqual(await sync.pullTreadmillPlan(db, 8), 0);
  assert.strictEqual(world.selects, 0);

  // An empty one is filled from the cloud, rows checked on the way in.
  world.workouts.set(9, { workout_id: 9, workout_type: "Treadmill", cloud_id: 109 });
  world.cloudSteps = [...steps, { type: "NOPE", set_number: 1 }];
  assert.strictEqual(await sync.pullTreadmillPlan(db, 9), 3);
  assert.deepStrictEqual(
    world.inserted.map((entry) => entry.row),
    steps,
    "the plan comes back as it went up, and a row the Run table would refuse is left out"
  );

  // Asked again, it has rows now and the cloud is not asked.
  const selectsBefore = world.selects;
  assert.strictEqual(await sync.pullTreadmillPlan(db, 9), 0);
  assert.strictEqual(world.selects, selectsBefore);

  // Before the migration, or offline: nothing, and no throw.
  world.workouts.set(10, { workout_id: 10, workout_type: "Treadmill", cloud_id: 110 });
  world.selectError = { code: "42P01", message: 'relation "public.treadmill_plan" does not exist' };
  assert.strictEqual(await sync.pullTreadmillPlan(db, 10), 0);
  world.selectError = null;
  world.cloudSteps = null;
  assert.strictEqual(await sync.pullTreadmillPlan(db, 10), 0, "no plan in the cloud writes nothing");
}

/* ---------------------------------------------------------- the wiring -- */

function wiring() {
  const service = read("src/Services/treadmillService.js");
  const body = (name) => {
    const start = service.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, `${name} is in treadmillService`);
    const next = service.indexOf("\nexport ", start + 1);
    return service.slice(start, next < 0 ? undefined : next);
  };

  for (const name of ["ensureDefaultPlan", "addInterval", "addSection", "updateSegment", "removeSegment", "completeCurrentStep", "finishWorkout", "restartWorkout"]) {
    assert.ok(/planChanged\(db,/.test(body(name)), `${name} marks the plan for the cloud`);
  }

  assert.ok(
    /const planChanged = \(db, workoutId\) => runningRepository\.markTreadmillPlanForSync\(db, workoutId\)/.test(service)
  );

  const repository = read("src/Repository/runningRepository.js");
  assert.ok(
    /INSERT INTO Treadmill_Plan_Sync[\s\S]*?WHERE workout_id = \? AND workout_type = 'Treadmill'[\s\S]*?version = Treadmill_Plan_Sync\.version \+ 1/.test(repository),
    "only a treadmill workout is marked, and a new change counts the version on"
  );
  assert.ok(/DELETE FROM Treadmill_Plan_Sync\s+WHERE workout_id = \? AND version = \?/.test(repository));

  const program = read("src/Services/programService.js");
  const clone = program.slice(program.indexOf("async function cloneWorkoutContents("), program.indexOf("function formatSetCountLabel("));
  assert.ok(/runningRepository\.markTreadmillPlanForSync\(db, targetWorkoutId\)/.test(clone), "a copied plan is marked");

  const copy = program.slice(program.indexOf("export async function copyWorkoutToStandaloneDate("));
  const pull = copy.indexOf("pullTreadmillPlan(db, workoutId)");
  assert.ok(pull > 0 && pull < copy.indexOf("withTransaction(db"), "a plan this phone lacks is fetched before the copy, outside its transaction");

  const screen = read("src/Pages/WorkoutPage/WorkoutTypes/Treadmill/Treadmill.js");
  assert.ok(
    /steps\.length === 0 && !askedCloudRef\.current[\s\S]*?treadmillService\.fetchPlanFromCloud\(db, workout_id\)/.test(screen),
    "the screen asks the cloud once, and only for a workout with no plan on the phone"
  );
  assert.ok(/export async function fetchPlanFromCloud\(db, workoutId\)/.test(service));

  const hierarchy = read("src/Services/cloudSync/hierarchy.js");
  assert.ok(
    /uploadDirtySets\(db, userId[\s\S]*?try \{\s*uploadedCount \+= await pushTreadmillPlans\(db, userId\);\s*\} catch/.test(hierarchy),
    "the plans go after the workouts, and nothing in them can stop the strength push"
  );

  const schema = read("src/Database/schema/running.js");
  assert.ok(/CREATE TABLE IF NOT EXISTS Treadmill_Plan_Sync \(\s*workout_id INTEGER PRIMARY KEY,\s*version INTEGER NOT NULL DEFAULT 1/.test(schema));

  const db = read("src/Database/db.js");
  assert.ok(/await markExistingTreadmillPlansForSync\(db\);/.test(db), "plans made before marking are marked once");

  const migration = read("supabase/migrations/20261220100000_treadmill-plan.sql");
  assert.ok(/create table if not exists public\.treadmill_plan/.test(migration));
  assert.ok(/references public\.workout_type_instance\(id\) on delete cascade/.test(migration));
  assert.ok(/enable row level security/.test(migration));
  assert.ok(/grant select, insert, update on public\.treadmill_plan to authenticated/.test(migration));
  assert.ok(/Run after:\s*\n--\s+supabase\/migrations\/20261220090000_a-treadmill-workout-type\.sql/.test(migration));

  const ledger = read("supabase/migrations/README.md");
  assert.ok(ledger.includes("| `20261220100000_treadmill-plan.sql` | no |"), "the migration is in the ledger, not run");
}

run()
  .then(() => {
    wiring();
    console.warn = originalWarn;
    console.log("Treadmill plan sync: sent when its workout is in the cloud, never empty, kept until the table is there; fetched only into an empty workout - passed.");
  })
  .catch((error) => {
    console.warn = originalWarn;
    console.error(error);
    process.exit(1);
  });
