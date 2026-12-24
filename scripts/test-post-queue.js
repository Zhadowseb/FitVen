// A workout post survives the app being closed: the real queue, the real
// services and the app's own SQLite schema, against a fake Supabase that keeps
// one post per (author, type, cloud workout) as the table does. "Killing" the
// app stops everything the old process could still do - its answers and its
// writes never arrive - and loads the modules anew over the same phone.

const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

console.warn = () => {};
console.info = () => {};
console.error = () => {};

loadAppModule.followDynamicImports();

const never = () => new Promise(() => {});

/* ------------------------------------------------------------- clock -- */

// Short waits run as they are; the long ones (try again, "posted" going away,
// the queue's deadline) are held here and fired by hand.
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
let heldTimers = [];

globalThis.setTimeout = (callback, ms = 0, ...args) => {
  if (ms < 1000) return realSetTimeout(callback, ms, ...args);

  const timer = { callback, ms };

  heldTimers.push(timer);

  return timer;
};
globalThis.clearTimeout = (timer) => {
  if (heldTimers.includes(timer)) heldTimers = heldTimers.filter((other) => other !== timer);
  else realClearTimeout(timer);
};

function fireTimers(ms) {
  const due = heldTimers.filter((timer) => timer.ms === ms);

  heldTimers = heldTimers.filter((timer) => timer.ms !== ms);
  due.forEach((timer) => timer.callback());

  return due.length;
}

async function settle() {
  for (let round = 0; round < 60; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

/* -------------------------------------------------- the phone and cloud -- */

const USER_A = "user-a";
const USER_B = "user-b";
const disk = new Map();
const databases = new Map();
const cloud = {
  posts: [],
  workouts: [],
  hidden: [],
  writes: [],
  online: true,
  // null, or what happens to the next post that is written:
  // "lost" (never arrives), "answer-lost" (written, no answer), an error.
  onWrite: null,
};
let signedInUser = USER_A;
let nextPostId = 1;
let running = null;

function matches(row, [column, value]) {
  const [field, key] = column.split("->>");
  const actual = key ? row[field]?.[key] : row[field];

  return value === null ? actual === null || actual === undefined : actual === value;
}

function from(lifeline, table) {
  const query = { op: "select", row: null, filters: [] };
  const rows = { social_post: cloud.posts, workout_type_instance: cloud.workouts, social_post_hidden_exercise: cloud.hidden }[table] ?? [];
  const run = async () => {
    if (!lifeline.alive) return never();
    if (!cloud.online) return { data: null, error: { message: "TypeError: Network request failed", code: "" } };

    if (table === "profiles") {
      return { data: [{ id: signedInUser, username: "me#1", username_base: "me", username_code: "1", display_name: "Me", bio: "", avatar_path: null }], error: null };
    }

    if (query.op === "select") {
      return { data: rows.filter((row) => query.filters.every((filter) => matches(row, filter))), error: null };
    }

    if (query.op === "update") {
      const found = rows.filter((row) => query.filters.every((filter) => matches(row, filter)));

      found.forEach((row) => Object.assign(row, query.row));

      return { data: found, error: null };
    }

    assert.equal(table, "social_post", `an unexpected write to ${table}`);

    const outcome = cloud.onWrite;

    cloud.onWrite = null;

    if (outcome === "lost") return never();
    if (outcome && outcome !== "answer-lost") return { data: null, error: outcome };

    const existing = cloud.posts.find(
      (post) =>
        post.author_id === query.row.author_id &&
        post.post_type === query.row.post_type &&
        post.source_workout_type_instance_id === query.row.source_workout_type_instance_id
    );
    const stored = existing ?? { id: nextPostId++, created_at: new Date().toISOString() };

    Object.assign(stored, JSON.parse(JSON.stringify(query.row)));
    if (!existing) cloud.posts.push(stored);
    cloud.writes.push(existing ? "update" : "insert");

    return outcome === "answer-lost" ? never() : { data: [stored], error: null };
  };
  const one = () => run().then(({ data, error }) => ({ data: data?.[0] ?? null, error }));
  const builder = {
    upsert: (row) => ((query.op = "upsert"), (query.row = row), builder),
    insert: (row) => ((query.op = "insert"), (query.row = row), builder),
    update: (row) => ((query.op = "update"), (query.row = row), builder),
    eq: (column, value) => (query.filters.push([column, value]), builder),
    is: (column, value) => (query.filters.push([column, value]), builder),
    maybeSingle: one,
    single: one,
    then: (resolve, reject) => run().then(resolve, reject),
  };

  for (const name of ["select", "order", "limit", "in", "neq", "range"]) builder[name] = () => builder;

  return builder;
}

/** The app starts: every module new, over the disk as the last one left it. */
function openApp() {
  if (running) running.alive = false;
  heldTimers = [];

  const lifeline = { alive: true };

  running = lifeline;
  loadAppModule.stubModule("@supabase/supabase-js", {
    processLock: () => {},
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: signedInUser ? { user: { id: signedInUser } } : null }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      from: (table) => from(lifeline, table),
      storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
    }),
  });
  loadAppModule.stubModule("@react-native-async-storage/async-storage", {
    __esModule: true,
    default: {
      getItem: async (key) => (lifeline.alive ? disk.get(key) ?? null : never()),
      setItem: async (key, value) => (lifeline.alive ? void disk.set(key, String(value)) : never()),
      removeItem: async (key) => (lifeline.alive ? void disk.delete(key) : never()),
      getAllKeys: async () => [...disk.keys()],
      multiRemove: async (keys) => keys.forEach((key) => disk.delete(key)),
    },
  });

  const workoutService = loadAppModule("src/Services/workoutService.js");
  const events = loadAppModule("src/Utils/workoutPostEvents.js");
  const seen = [];

  events.subscribeWorkoutPost((status) => seen.push(status?.state ?? null));

  return {
    workoutService,
    events,
    seen,
    state: () => events.getWorkoutPostStatus()?.state ?? null,
    error: () => events.getWorkoutPostStatus()?.error ?? null,
  };
}

for (const [name, stub] of Object.entries({
  "react-native": { Platform: { OS: "android" }, AppState: { addEventListener: () => ({ remove() {} }) }, I18nManager: {}, NativeModules: {}, NativeEventEmitter: class {} },
  "react-native-url-polyfill/auto": {},
  "expo-sqlite": {},
  "expo-sqlite/localStorage/install": {},
  "expo-secure-store": {},
  "expo-location": {},
  "expo-sensors": {},
  "expo-constants": { default: {} },
  "expo-notifications": { setNotificationHandler() {}, SchedulableTriggerInputTypes: {}, AndroidImportance: {} },
})) {
  loadAppModule.stubModule(name, stub);
}

function databaseOf(userId) {
  if (databases.has(userId)) return databases.get(userId);

  const sqlite = new DatabaseSync(":memory:");
  const bind = (params) =>
    (Array.isArray(params) ? params : params === undefined ? [] : [params]).map((value) =>
      value === undefined ? null : typeof value === "boolean" ? Number(value) : value
    );

  for (const [file, name] of [["program", "programSchemaSql"], ["weightlifting", "weightliftingSchemaSql"], ["running", "runningSchemaSql"], ["location", "locationSchemaSql"]]) {
    sqlite.exec(loadAppModule(`src/Database/schema/${file}.js`)[name]);
  }

  const db = {
    sqlite,
    databasePath: `/data/${Math.random()}/SQLite/datab-user-${userId}.db`,
    execAsync: async (sql) => sqlite.exec(sql),
    runAsync: async (sql, params) => {
      const result = sqlite.prepare(sql).run(...bind(params));

      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    getAllAsync: async (sql, params) => sqlite.prepare(sql).all(...bind(params)),
    getFirstAsync: async (sql, params) => sqlite.prepare(sql).get(...bind(params)) ?? null,
    isInTransactionAsync: async () => Boolean(sqlite.isTransaction),
  };

  databases.set(userId, db);

  return db;
}

// A finished strength workout, uploaded (it has its cloud id) unless told not.
function addWorkout(db, { cloudId, syncId = `sync-${cloudId}`, exercise = "Exercise One", weight = 40, date = "2026-01-15" }) {
  const run = (sql, ...params) => Number(db.sqlite.prepare(sql).run(...params).lastInsertRowid);
  const startedAt = Math.floor(new Date(`${date}T12:00:00`).getTime() / 1000);
  const dayId = run(`INSERT INTO Day (Weekday, date) VALUES ('Day', ?)`, date);
  const workoutId = run(
    `INSERT INTO Workout_Type_Instance (day_id, workout_type, label, date, done, cloud_workout_type_instance_id, sync_id, elapsed_time, original_start_time, needs_sync)
     VALUES (?, 'Resistance', 'Workout', ?, 1, ?, ?, 3600, ?, 0)`,
    dayId, date, cloudId ?? null, syncId, startedAt
  );
  const exerciseId = run(`INSERT INTO Exercise_Instance (workout_type_instance_id, exercise_name) VALUES (?, ?)`, workoutId, exercise);

  run(`INSERT INTO "Set" (exercise_instance_id, set_number, weight, reps, done) VALUES (?, 1, ?, 8, 1)`, exerciseId, weight);

  return workoutId;
}

// A finished walk with its route, a position every five metres.
function addWalk(db, cloudId) {
  const workoutId = addWorkout(db, { cloudId });

  db.sqlite.prepare(`UPDATE Workout_Type_Instance SET workout_type = 'Walk', label = 'Walk' WHERE workout_id = ?`).run(workoutId);
  db.sqlite.prepare(`INSERT INTO Run (workout_id, type, set_number, is_pause, actual_distance, actual_duration_seconds, done) VALUES (?, 'WORKING_SET', 1, 0, 3.42, 2538, 1)`).run(workoutId);

  const insert = db.sqlite.prepare(`INSERT INTO LocationLog (workout_id, latitude, longitude, accuracy, timestamp) VALUES (?, ?, 12, 6, ?)`);

  for (let at = 0; at <= 3420; at += 5) insert.run(workoutId, 55 + at / 111195, 1791000000000 + at * 700);

  return workoutId;
}

function reset() {
  disk.clear();
  databases.clear();
  Object.assign(cloud, { posts: [], workouts: [], hidden: [], writes: [], online: true, onWrite: null });
  signedInUser = USER_A;
}

const waiting = () => JSON.parse(disk.get("fitven.workoutPostQueue") ?? "[]");
const topSet = (post) => post.payload.topSets[0];

/* ------------------------------------------------------------- tests -- */

const tests = {
  async "goes out at once, and nothing is left behind"() {
    const db = databaseOf(USER_A);
    const app = openApp();

    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Heavy day" });
    assert.equal(app.state(), "posting");
    await settle();
    assert.equal(app.state(), "posted");
    assert.equal(cloud.posts.length, 1);
    assert.equal(cloud.posts[0].body, "Heavy day");
    assert.equal(topSet(cloud.posts[0]).weight, 40);
    assert.equal(cloud.posts[0].payload.personalRecords.length <= 2, true);
    assert.deepEqual(waiting(), [], "a post that is out is still kept");
    fireTimers(3500);
    assert.equal(app.state(), null);
  },

  async "killed before anything was sent: goes out at the next open, without an error"() {
    const db = databaseOf(USER_A);
    const first = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    // Something else holds the sync queue, as the workout's own upload does.
    void loadAppModule("src/Services/syncScheduler.js").enqueueSync(never);
    first.workoutService.postWorkoutSummaryInBackground(db, { workoutId, note: "Heavy day" });
    await settle();
    assert.equal(cloud.posts.length, 0);

    // The rows change while the app is closed (a sync that went wrong).
    db.sqlite.exec(`UPDATE "Set" SET weight = 20; UPDATE Exercise_Instance SET exercise_name = 'Exercise Two'`);

    const second = openApp();

    await second.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.deepEqual(cloud.writes, ["insert"]);
    assert.equal(cloud.posts[0].body, "Heavy day");
    assert.equal(topSet(cloud.posts[0]).exerciseName, "Exercise One", "the post shows what the workout became, not what it was");
    assert.equal(topSet(cloud.posts[0]).weight, 40);
    assert.ok(!second.seen.includes("failed"), "an interruption was shown as an error");
    assert.deepEqual([...new Set(second.seen)], [null, "posting", "posted"]);
    assert.deepEqual(waiting(), []);
  },

  async "killed while the post was on its way and never arrived"() {
    const db = databaseOf(USER_A);
    const first = openApp();

    cloud.onWrite = "lost";
    first.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Once" });
    await settle();
    assert.equal(waiting()[0].mayBeOut, true, "the phone does not know that the post may be out");

    const second = openApp();

    await second.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.deepEqual(cloud.writes, ["insert"]);
    assert.deepEqual(waiting(), []);
  },

  async "killed after the cloud took it: one post, not written again"() {
    const db = databaseOf(USER_A);
    const first = openApp();

    cloud.onWrite = "answer-lost";
    first.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Once" });
    await settle();
    assert.equal(cloud.posts.length, 1);
    // Edited from another phone since; a second write would undo it.
    cloud.posts[0].body = "Edited";

    const second = openApp();

    await second.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(second.state(), "posted");
    assert.equal(cloud.posts.length, 1);
    assert.deepEqual(cloud.writes, ["insert"], "the post was written twice");
    assert.equal(cloud.posts[0].body, "Edited");
    assert.deepEqual(waiting(), []);
  },

  async "offline, then online: waits quietly for as long as it takes"() {
    const db = databaseOf(USER_A);
    const app = openApp();

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }) });
    await settle();

    for (const delay of [15000, 30000, 60000, 120000, 120000, 120000, 120000]) {
      assert.equal(app.state(), "posting");
      assert.equal(fireTimers(delay), 1, `no new try after ${delay} ms`);
      await settle();
    }

    cloud.online = true;
    fireTimers(120000);
    await settle();
    assert.equal(app.state(), "posted");
    assert.deepEqual(cloud.writes, ["insert"]);
    assert.ok(!app.seen.includes("failed"), "a missing network was shown as an error");
  },

  async "refused: the red box at once, and Try again works"() {
    const db = databaseOf(USER_A);
    const app = openApp();

    cloud.onWrite = { code: "42501", message: "new row violates row-level security policy" };
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Mine" });
    await settle();
    assert.equal(app.state(), "failed");
    assert.match(app.error(), /row-level security/);

    // It is still there, and still says so, after a restart.
    const again = openApp();

    await again.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(again.state(), "failed");
    again.workoutService.retryBackgroundWorkoutPost(db);
    await settle();
    assert.equal(again.state(), "posted");
    assert.equal(cloud.posts[0].body, "Mine");
  },

  async "a cloud that keeps failing: five tries, then the red box"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    cloud.onWrite = { code: "57014", message: "canceling statement due to statement timeout" };
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();

    for (const delay of [15000, 30000, 60000, 120000]) {
      assert.equal(app.state(), "posting");
      cloud.onWrite = { code: "57014", message: "canceling statement due to statement timeout" };
      fireTimers(delay);
      await settle();
    }

    assert.equal(app.state(), "failed");
    assert.equal(cloud.posts.length, 0);
  },

  async "another account signed in: its posts are its own"() {
    const dbA = databaseOf(USER_A);
    const dbB = databaseOf(USER_B);
    const app = openApp();

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(dbA, { workoutId: addWorkout(dbA, { cloudId: 77 }), note: "From A" });
    await settle();
    app.workoutService.pauseBackgroundWorkoutPosts(dbA);
    app.events.clearWorkoutPostStatus();
    signedInUser = USER_B;
    cloud.online = true;
    addWorkout(dbB, { cloudId: 88 });
    await app.workoutService.resumeBackgroundWorkoutPosts(dbB);
    assert.equal(app.state(), null, "A's post is shown to B");
    assert.equal(cloud.posts.length, 0);

    // The database is still A's for a moment after B has signed in.
    await app.workoutService.resumeBackgroundWorkoutPosts(dbA);
    assert.equal(cloud.posts.length, 0, "A's post went out while B was signed in");

    app.workoutService.pauseBackgroundWorkoutPosts(dbA);
    signedInUser = USER_A;
    await app.workoutService.resumeBackgroundWorkoutPosts(dbA);
    assert.equal(cloud.posts.length, 1);
    assert.equal(cloud.posts[0].author_id, USER_A);
    assert.equal(cloud.posts[0].body, "From A");
  },

  async "signed out while it is on its way: not a failure"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });
    let refuse;

    cloud.onWrite = { get code() { refuse = true; return "42501"; }, message: "refused" };
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    app.workoutService.pauseBackgroundWorkoutPosts(db);
    await settle();
    assert.equal(refuse, undefined);
    assert.equal(waiting()[0].state, "waiting");
    cloud.onWrite = null;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(cloud.posts.length, 1);
  },

  async "two waiting: both go out, oldest first, each once"() {
    const db = databaseOf(USER_A);
    const first = openApp();

    cloud.online = false;
    first.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "One" });
    first.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 78 }), note: "Two" });
    await settle();
    assert.equal(waiting().length, 2);
    cloud.online = true;

    const second = openApp();

    // The launch and the first return to the front come close together.
    void second.workoutService.resumeBackgroundWorkoutPosts(db);
    await second.workoutService.resumeBackgroundWorkoutPosts(db);
    await settle();
    assert.deepEqual(cloud.posts.map((post) => post.body), ["One", "Two"]);
    assert.deepEqual(cloud.writes, ["insert", "insert"]);
    assert.deepEqual(waiting(), []);
  },

  async "the one kept by build 68 goes on by itself; a real failure keeps Try again"() {
    const db = databaseOf(USER_A);
    const workoutId = addWorkout(db, { cloudId: 77 });
    // As build 68 wrote it, before an update moved the app's folder.
    const older = { database: "/var/old-folder/SQLite/datab-user-user-a.db", workoutId, note: "From 68", shareRoute: null, state: "failed", error: "interrupted" };

    disk.set("fitven.pendingWorkoutPost", JSON.stringify(older));

    let app = openApp();

    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(cloud.posts.length, 1);
    assert.equal(cloud.posts[0].body, "From 68");
    assert.ok(!app.seen.includes("failed"));
    assert.equal(disk.has("fitven.pendingWorkoutPost"), false);

    cloud.posts.length = 0;
    disk.set("fitven.pendingWorkoutPost", JSON.stringify({ ...older, error: "permission denied" }));
    app = openApp();
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.state(), "failed");
    assert.equal(app.error(), "permission denied");
    app.workoutService.retryBackgroundWorkoutPost(db);
    await settle();
    assert.equal(cloud.posts.length, 1);
  },

  async "cancelled: gone when it only waits, taken back when it may be out"() {
    const db = databaseOf(USER_A);
    let app = openApp();

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }) });
    await settle();
    app.workoutService.dismissBackgroundWorkoutPost();
    await settle();
    assert.equal(app.state(), null);
    assert.deepEqual(waiting(), []);
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(cloud.posts.length, 0);

    cloud.onWrite = "answer-lost";
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 78 }), note: "Secret" });
    await settle();
    cloud.online = false;
    app = openApp();
    void app.workoutService.resumeBackgroundWorkoutPosts(db);
    await settle();
    app.workoutService.dismissBackgroundWorkoutPost();
    await settle();
    assert.equal(app.state(), null, "a cancelled post is still shown");
    assert.ok(!JSON.stringify(waiting()).includes("Secret"));
    assert.equal(cloud.posts[0].deleted_at, null);
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.ok(cloud.posts[0].deleted_at, "a post cancelled too late stays out");
    assert.deepEqual(waiting(), []);
  },

  async "which workout: by its sync id, never by a number that has become another's"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    // A sync puts an old workout in the row this one had.
    db.sqlite.prepare(`UPDATE Workout_Type_Instance SET sync_id = 'old', cloud_workout_type_instance_id = 5, original_start_time = 1600000000 WHERE workout_id = ?`).run(workoutId);
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.state(), "failed");
    assert.equal(app.error(), "workout_missing");
    assert.equal(cloud.posts.length, 0, "another workout was posted");
  },

  async "a new workout given an old one's cloud row does not overwrite the old post"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: null, syncId: "new" });

    // The phone numbers from 1 again; the cloud has a 1 from the old phone.
    cloud.workouts.push({ id: 5, user_id: USER_A, local_workout_type_instance_id: workoutId, sync_id: "old", sync_version: 1, deleted_at: null });
    cloud.posts.push({ id: 900, author_id: USER_A, post_type: "workout_summary", source_workout_type_instance_id: 5, visibility: "following", body: "Old", payload: {}, created_at: "2025-06-01T10:00:00.000Z", deleted_at: null });
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId, note: "New" });
    await settle();
    assert.equal(cloud.posts[0].body, "Old", "the old workout's post was overwritten");
    assert.equal(app.state(), "failed");
  },

  async "an old workout's cloud row is not used, post or no post; an unknown sync id is no reason to stop"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: null, syncId: "new" });

    cloud.workouts.push({ id: 5, user_id: USER_A, local_workout_type_instance_id: workoutId, sync_id: "old", sync_version: 1, deleted_at: null });
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    assert.equal(cloud.posts.length, 0, "the post was tied to an old workout");
    assert.equal(app.error(), "another_workouts_post");

    cloud.workouts.push({ id: 6, user_id: USER_A, sync_id: null });
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 6 }) });
    await settle();
    assert.equal(cloud.posts.length, 1);
  },

  async "a walk: its route goes only if it was shared, and not when summary only is chosen since"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const cases = [[true, null, true], [false, null, false], [true, "summary_only", false]];

    for (const [index, [shareRoute, mode, hasRoute]] of cases.entries()) {
      const workoutId = addWalk(db, 80 + index);

      cloud.online = false;
      app.workoutService.postWorkoutSummaryInBackground(db, { workoutId, shareRoute });
      await settle();
      assert.ok(waiting()[0].snapshot, "the walk was not kept with its post");
      if (mode) disk.set(`fitven:workout-summary-post-mode:${USER_A}`, mode);
      cloud.online = true;
      await app.workoutService.resumeBackgroundWorkoutPosts(db);

      const post = cloud.posts.find((row) => row.source_workout_type_instance_id === 80 + index);

      assert.equal(Math.round(post.payload.distanceMeters), 3420);
      assert.equal(Boolean(post.payload.route), hasRoute, `walk ${index}: route`);
    }
  },

  async "a post deleted since is not put back; hidden exercises stay hidden"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    db.sqlite.exec(`INSERT INTO Exercise (name, cloud_exercise_id) VALUES ('Exercise One', 9)`);
    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    assert.equal(waiting()[0].snapshot.payload.topSets.length, 1);
    cloud.hidden.push({ user_id: USER_A, exercise_id: 9 });
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(cloud.posts[0].payload.topSets.length, 0, "an exercise hidden from posts went out");

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    cloud.posts[0].deleted_at = new Date(Date.now() + 5000).toISOString();
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.ok(cloud.posts[0].deleted_at, "a deleted post came back");
    assert.deepEqual(waiting(), []);
  },
};

(async () => {
  for (const [name, test] of Object.entries(tests)) {
    reset();

    try {
      await test();
    } catch (error) {
      process.stderr.write(`FAILED: ${name}\n`);
      throw error;
    }
  }

  // Nothing here has a picture or a video in it. If a post ever gets one, the
  // file has to be copied to the app's own folder before the post is queued.
  console.log(`Post queue: ${Object.keys(tests).length} cases passed (killed, offline, refused, accounts, two waiting, build 68, cancelled, which workout).`);
  process.exit(0);
})().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`);
  process.exit(1);
});
