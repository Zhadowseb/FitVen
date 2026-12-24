// A workout post survives the app being closed: the real queue, the real
// services and the app's own SQLite schema, against a fake Supabase that keeps
// one post per (author, type, cloud workout) as the table does. "Killing" the
// app stops everything the old process could still do - its answers and its
// writes never arrive - and loads the modules anew over the same phone.

const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

console.warn = process.env.LOUD ? console.log : () => {};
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
  days: [],
  watchers: [],
  writes: [],
  online: true,
  // null, or what happens to the next post that is written:
  // "lost" (never arrives), "answer-lost" (written, no answer), "no-text"
  // (written without its text), an error.
  onWrite: null,
  // Runs once, after a post is written and before it is read back.
  afterWrite: null,
  // How often a post was read back by its own id.
  readBacks: 0,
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
  const rows = { social_post: cloud.posts, workout_type_instance: cloud.workouts, social_post_hidden_exercise: cloud.hidden, Day: cloud.days, sync_local_watchers: cloud.watchers }[table] ?? [];
  const run = async () => {
    if (!lifeline.alive) return never();
    if (!cloud.online) return { data: null, error: { message: "TypeError: Network request failed", code: "" } };

    if (table === "profiles") {
      return { data: [{ id: signedInUser, username: "me#1", username_base: "me", username_code: "1", display_name: "Me", bio: "", avatar_path: null }], error: null };
    }

    if (query.op === "select") {
      if (query.filters.some(([column]) => column === "payload->>clientPostId")) cloud.readBacks += 1;

      return { data: rows.filter((row) => query.filters.every((filter) => matches(row, filter))), error: null };
    }

    if (query.op === "delete") {
      const found = rows.filter((row) => query.filters.every((filter) => matches(row, filter)));

      found.forEach((row) => rows.splice(rows.indexOf(row), 1));

      return { data: found, error: null };
    }

    if (query.op === "update") {
      const found = rows.filter((row) => query.filters.every((filter) => matches(row, filter)));

      found.forEach((row) => Object.assign(row, query.row));

      return { data: found, error: null };
    }

    // A workout that gets a row of its own, and the day it is under.
    if (table === "Day" || table === "workout_type_instance" || table === "sync_local_watchers") {
      const row = { deleted_at: null, ...query.row, id: 1000 + rows.length };

      rows.push(row);

      return { data: [row], error: null };
    }

    assert.equal(table, "social_post", `an unexpected write to ${table}`);

    const outcome = cloud.onWrite;

    cloud.onWrite = null;

    if (outcome === "lost") return never();
    if (outcome && typeof outcome !== "string") return { data: null, error: outcome };

    const existing = cloud.posts.find(
      (post) =>
        post.author_id === query.row.author_id &&
        post.post_type === query.row.post_type &&
        post.source_workout_type_instance_id === query.row.source_workout_type_instance_id
    );
    const stored = existing ?? { id: nextPostId++, created_at: new Date().toISOString() };

    Object.assign(stored, JSON.parse(JSON.stringify(query.row)));
    if (!existing) cloud.posts.push(stored);
    if (outcome === "no-text") stored.body = "";
    cloud.writes.push(existing ? "update" : "insert");

    const after = cloud.afterWrite;

    cloud.afterWrite = null;
    after?.();

    return outcome === "answer-lost" ? never() : { data: [stored], error: null };
  };
  const one = () => run().then(({ data, error }) => ({ data: data?.[0] ?? null, error }));
  const builder = {
    upsert: (row) => ((query.op = "upsert"), (query.row = row), builder),
    insert: (row) => ((query.op = "insert"), (query.row = row), builder),
    update: (row) => ((query.op = "update"), (query.row = row), builder),
    delete: () => ((query.op = "delete"), builder),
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
    createClient: (url, key, options) => ({
      fetchUsed: (lifeline.fetch = options.global.fetch),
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
    fetch: (...args) => lifeline.fetch(...args),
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

  if (cloudId && !cloud.workouts.some(({ id }) => id === cloudId)) {
    cloud.workouts.push({ id: cloudId, user_id: /datab-user-(.+)\.db$/.exec(db.databasePath)[1], local_workout_type_instance_id: workoutId, sync_id: syncId, sync_version: 0, deleted_at: null });
  }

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
  Object.assign(cloud, { posts: [], workouts: [], hidden: [], days: [], watchers: [], writes: [], online: true, onWrite: null, afterWrite: null, readBacks: 0 });
  signedInUser = USER_A;
}

// Of the workouts paired with an old one's row, how many got one of their own.
let ownRows = 0;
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
    assert.equal(cloud.readBacks, 1, "the post was not read back");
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

  async "a cloud that keeps failing: tried until it is up, further and further apart"() {
    const db = databaseOf(USER_A);
    const down = { code: "57014", message: "canceling statement due to statement timeout" };
    let app = openApp();

    cloud.onWrite = down;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Mine" });
    await settle();

    for (const delay of [15000, 30000, 60000, 120000, 300000, 900000, 900000, 900000]) {
      assert.equal(app.state(), "posting");
      cloud.onWrite = down;
      assert.equal(fireTimers(delay), 1, `no new try after ${delay} ms`);
      await settle();
    }

    // Also when the cloud says no for a reason that can pass, and after a restart.
    cloud.onWrite = { code: "42501", message: "new row violates row-level security policy" };
    app = openApp();
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.state(), "posting");
    assert.equal(waiting()[0].note, "Mine");
    assert.equal(fireTimers(15000), 1);
    await settle();
    assert.equal(app.state(), "posted");
    assert.equal(cloud.posts[0].body, "Mine");
    assert.deepEqual(cloud.writes, ["insert"]);
  },

  async "offline for days, the app closed and opened again and again"() {
    const db = databaseOf(USER_A);
    let app = openApp();

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Days ago" });
    await settle();

    for (let day = 0; day < 12; day += 1) {
      app = openApp();
      await app.workoutService.resumeBackgroundWorkoutPosts(db);
      assert.equal(app.state(), "posting");
      assert.equal(waiting().length, 1);
    }

    cloud.online = true;
    app = openApp();
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.state(), "posted");
    assert.equal(cloud.posts[0].body, "Days ago");
    assert.deepEqual(cloud.writes, ["insert"]);
  },

  async "the connection comes back: goes out then, not at the next long wait"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const realFetch = globalThis.fetch;

    try {
      // The app's real fetch wrapper, which every request to the cloud goes through.
      globalThis.fetch = async () => {
        if (!cloud.online) throw new TypeError("Network request failed");

        return { ok: false, status: 500 };
      };
      cloud.online = false;
      app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }) });
      await settle();
      await assert.rejects(app.fetch("https://cloud.test/anything"), /Network request failed/);
      assert.equal(fireTimers(2000), 0);
      cloud.online = true;
      await app.fetch("https://cloud.test/anything");
      await app.fetch("https://cloud.test/anything");
      assert.equal(fireTimers(2000), 1, "the connection coming back was not noticed, or more than once");
      await settle();
      assert.equal(app.state(), "posted");
      assert.equal(fireTimers(15000), 0, "the old timer is still there");
    } finally {
      globalThis.fetch = realFetch;
    }
  },

  async "it can never go out: says so, keeps the text, and only the cross lets go of it"() {
    const db = databaseOf(USER_A);
    let app = openApp();

    // The filter on words, as the table's trigger answers.
    cloud.onWrite = { code: "23514", message: "This post cannot be published." };
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Mine" });
    await settle();
    assert.equal(app.state(), "failed");
    assert.equal(app.error(), "refused");
    app = openApp();
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.state(), "failed");
    assert.equal(cloud.posts.length, 0);
    assert.equal(waiting()[0].note, "Mine");
    assert.ok(waiting()[0].snapshot);
    app.workoutService.dismissBackgroundWorkoutPost();
    await settle();
    assert.equal(app.state(), null);
    assert.deepEqual(waiting(), []);

    // The workout is deleted while its post waits.
    const workoutId = addWorkout(db, { cloudId: 78 });

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    db.sqlite.prepare(`UPDATE Workout_Type_Instance SET deleted_at = '2026-01-16' WHERE workout_id = ?`).run(workoutId);
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.error(), "workout_missing");
  },

  async "a post on its way cannot be stopped from the bar"() {
    const db = databaseOf(USER_A);
    const app = openApp();

    cloud.online = false;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }) });
    await settle();
    app.workoutService.dismissBackgroundWorkoutPost();
    await settle();
    assert.equal(app.state(), "posting");
    assert.equal(waiting().length, 1);
  },

  async "killed between the write and the reading back: only read back"() {
    const db = databaseOf(USER_A);
    const first = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    cloud.afterWrite = () => (cloud.online = false);
    first.workoutService.postWorkoutSummaryInBackground(db, { workoutId, note: "Once" });
    await settle();
    assert.equal(first.state(), "posting", "called posted without having been read back");
    assert.equal(waiting()[0].written, true);

    // Whatever has become of the workout since, the post is out.
    db.sqlite.prepare(`UPDATE Workout_Type_Instance SET deleted_at = '2026-01-16' WHERE workout_id = ?`).run(workoutId);
    cloud.online = true;

    const second = openApp();

    await second.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(second.state(), "posted");
    assert.deepEqual(cloud.writes, ["insert"]);
    assert.deepEqual(waiting(), []);
  },

  async "signed out, or another account, between the write and the reading back: kept"() {
    const db = databaseOf(USER_A);
    const app = openApp();

    cloud.afterWrite = () => (signedInUser = null);
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }) });
    await settle();

    for (const user of [null, USER_B]) {
      signedInUser = user;
      await app.workoutService.resumeBackgroundWorkoutPosts(db);
      assert.equal(waiting().length, 1, "dropped without having been read back");
    }

    signedInUser = USER_A;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(app.state(), "posted");
    assert.deepEqual(cloud.writes, ["insert"]);
  },

  async "read back without its text: written again; a good post never is"() {
    const db = databaseOf(USER_A);
    const app = openApp();

    cloud.onWrite = "no-text";
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }), note: "Kept" });
    await settle();
    assert.equal(app.state(), "posting");
    assert.equal(fireTimers(15000), 1);
    await settle();
    assert.equal(app.state(), "posted");
    assert.equal(cloud.posts[0].body, "Kept");
    assert.deepEqual(cloud.writes, ["insert", "update"]);

    for (const [index, note] of ["   ", "  long \n\n".repeat(400), null].entries()) {
      cloud.writes.length = 0;
      app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 90 + index }), note });
      await settle();
      await app.workoutService.resumeBackgroundWorkoutPosts(db);
      assert.deepEqual(cloud.writes, ["insert"]);
      assert.deepEqual(waiting(), []);
    }
  },

  async "the person deletes the post right after it went up: not posted again"() {
    const db = databaseOf(USER_A);

    // On this phone, from the feed, while the answer is lost.
    let app = openApp();

    cloud.onWrite = "answer-lost";
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 77 }) });
    await settle();
    app = openApp();
    await loadAppModule("src/Services/socialPostService.js").deleteWorkoutSummaryPost({ user: { id: USER_A }, postId: cloud.posts[0].id });
    assert.equal(cloud.posts.length, 0);
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(cloud.posts.length, 0, "a deleted post came back");
    assert.deepEqual(waiting(), []);

    // The other way to delete, from the list of workouts, keeps the row.
    const workoutId = addWorkout(db, { cloudId: 79 });

    cloud.onWrite = "answer-lost";
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    app = openApp();
    await loadAppModule("src/Services/socialPostService.js").deleteWorkoutSummaryPostForWorkout(db, { workoutId });
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.ok(cloud.posts[0].deleted_at, "a deleted post came back");
    assert.deepEqual(waiting(), []);

    // From another phone, before this one has read it back.
    cloud.afterWrite = () => (cloud.online = false);
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId: addWorkout(db, { cloudId: 78 }) });
    await settle();
    cloud.posts.length = 0;
    cloud.online = true;
    await app.workoutService.resumeBackgroundWorkoutPosts(db);
    assert.equal(cloud.posts.length, 0, "a deleted post came back");
    assert.equal(app.state(), null);
    assert.deepEqual(waiting(), []);
  },

  async "a post that says more than this one: keeps it, takes the new text, and is done"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId, note: "First" });
    await settle();
    cloud.posts[0].payload.exerciseCount = 5;

    for (const [note, body] of [["Second", "Second"], ["", "Second"]]) {
      app.workoutService.postWorkoutSummaryInBackground(db, { workoutId, note });
      await settle();
      assert.equal(app.state(), "posted");
      assert.equal(cloud.posts[0].payload.exerciseCount, 5);
      assert.equal(cloud.posts[0].body, body);
      assert.deepEqual(waiting(), []);
    }
  },

  async "the workout's cloud row has another number by now: found, and one post"() {
    const db = databaseOf(USER_A);
    const app = openApp();
    const workoutId = addWorkout(db, { cloudId: 77 });

    cloud.workouts[0].id = 99;
    app.workoutService.postWorkoutSummaryInBackground(db, { workoutId });
    await settle();
    assert.equal(app.state(), "posted");
    assert.deepEqual(cloud.posts.map((post) => post.source_workout_type_instance_id), [99]);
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

  async "the one kept by build 68 goes on by itself, whatever it had failed with"() {
    const db = databaseOf(USER_A);
    const workoutId = addWorkout(db, { cloudId: 77 });

    for (const error of ["interrupted", "permission denied"]) {
      cloud.posts.length = 0;
      // As build 68 wrote it, before an update moved the app's folder.
      disk.set("fitven.pendingWorkoutPost", JSON.stringify({ database: "/var/old-folder/SQLite/datab-user-user-a.db", workoutId, note: "From 68", shareRoute: null, state: "failed", error }));

      const app = openApp();

      await app.workoutService.resumeBackgroundWorkoutPosts(db);
      assert.equal(cloud.posts.length, 1);
      assert.equal(cloud.posts[0].body, "From 68");
      assert.ok(!app.seen.includes("failed"));
      assert.equal(disk.has("fitven.pendingWorkoutPost"), false);
    }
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

  async "a workout given an old one's cloud row: the old post is left alone, whatever becomes of the new one"() {
    const old = { id: 900, author_id: USER_A, post_type: "workout_summary", source_workout_type_instance_id: 5, visibility: "following", body: "Old", payload: {}, deleted_at: null };

    // Paired by the number on the phone (it numbers from 1 again, and the cloud
    // has a 1 from the old phone), or pointing straight at the old one's row;
    // the old workout with a post of long ago, of today, or without one.
    for (const cloudId of [null, 5]) {
      for (const createdAt of ["2025-06-01T10:00:00.000Z", new Date().toISOString(), null]) {
        reset();

        const db = databaseOf(USER_A);
        const app = openApp();

        cloud.workouts.push({ id: 5, user_id: USER_A, local_workout_type_instance_id: 1, sync_id: "old", sync_version: 1, deleted_at: null });
        if (createdAt) cloud.posts.push({ ...old, created_at: createdAt });

        const before = JSON.stringify(cloud.posts);
        const workoutId = addWorkout(db, { cloudId, syncId: "new" });

        assert.equal(workoutId, 1);
        app.workoutService.postWorkoutSummaryInBackground(db, { workoutId, note: "New" });
        await settle();

        const onOldRow = cloud.posts.filter((post) => post.source_workout_type_instance_id === 5);
        const others = cloud.posts.filter((post) => post.source_workout_type_instance_id !== 5);

        assert.equal(JSON.stringify(onOldRow), before, "the old workout's post was touched, or the new one tied to its row");
        assert.equal(cloud.workouts[0].sync_id, "old");

        // Whether it can get a row of its own is the sync's to say
        // (prepareWorkoutForSummaryPost). With one it is posted on that, and
        // without it is stopped, with the reason.
        if (cloud.workouts.length > 1) {
          assert.equal(app.state(), "posted");
          assert.equal(cloud.workouts[1].sync_id, "new");
          assert.deepEqual(others.map((post) => [post.body, post.source_workout_type_instance_id]), [["New", cloud.workouts[1].id]]);
          assert.deepEqual(waiting(), []);
          ownRows += 1;
        } else {
          assert.equal(app.state(), "failed");
          assert.equal(app.error(), "another_workouts_post");
          assert.deepEqual(others, []);
        }
      }
    }
  },

  async "a workout whose sync id the cloud does not know is posted"() {
    const db = databaseOf(USER_A);
    const app = openApp();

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
  console.log(`Post queue: ${Object.keys(tests).length} cases passed (killed, offline, read back, refused, accounts, two waiting, build 68, deleted, which workout; ${ownRows} of 6 mixed-up workouts got a cloud row of their own).`);
  process.exit(0);
})().catch((error) => {
  process.stderr.write(`${error?.stack ?? error}\n`);
  process.exit(1);
});
