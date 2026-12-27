// A finished treadmill run becomes a post, and the feed draws it with its own
// card body.
//
// The rules (Utils/treadmillPost.js) are run as they are. The post itself goes
// through the real services against a real SQLite database built from the
// app's own schema, with a fake Supabase that keeps what would have been
// written to social_post - so what this proves is what leaves the phone: the
// numbers of the run, a title the table accepts, no post of zeros for a run
// this phone has no steps of, and a post written again every time. The gates
// that let a treadmill run be posted at all, and the card's use of the body,
// are read from the source.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

console.warn = () => {};
console.info = () => {};

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

/* ------------------------------------------------------------ the rules -- */

const plan = loadAppModule("src/Utils/treadmillPlan.js");
const rules = loadAppModule("src/Utils/treadmillPost.js");

// A plan as the Run table keeps it: warm-up, three intervals with a rest
// before the second and third, cool-down. Pace is "m:ss" per km.
function runRow(id, { type = "WORKING_SET", setNumber = 1, isPause = 0, km, speed, done = 0, actualKm = null, actualSeconds = null }) {
  return {
    Run_id: id,
    type,
    set_number: setNumber,
    is_pause: isPause,
    distance: km,
    pace: plan.paceTextFromSpeed(speed),
    done,
    actual_distance: actualKm,
    actual_duration_seconds: actualSeconds,
  };
}

// Warm-up and two intervals done, the second ended early at 0.25 km; the
// rest before the third and everything after not run.
const rows = [
  runRow(1, { type: "WARMUP", km: 1, speed: 9, done: 1, actualKm: 1, actualSeconds: 400 }),
  runRow(2, { setNumber: 1, km: 0.4, speed: 13, done: 1, actualKm: 0.4, actualSeconds: 110 }),
  runRow(3, { setNumber: 2, isPause: 1, km: 0.2, speed: 8, done: 1, actualKm: 0.2, actualSeconds: 90 }),
  runRow(4, { setNumber: 2, km: 0.4, speed: 13.3, done: 1, actualKm: 0.25, actualSeconds: 70 }),
  runRow(5, { setNumber: 3, isPause: 1, km: 0.2, speed: 8 }),
  runRow(6, { setNumber: 3, km: 0.4, speed: 14 }),
  runRow(7, { type: "COOLDOWN", km: 1, speed: 8 }),
];
const timeline = plan.buildTimeline(rows);

{
  const payload = rules.buildTreadmillPayload(timeline, { elapsedSeconds: 700 });

  assert.deepStrictEqual(
    Object.keys(payload).sort(),
    ["distanceMeters", "durationSeconds", "intervalCount", "plannedIntervalCount", "steps", "version"]
  );
  assert.strictEqual(payload.version, rules.TREADMILL_POST_VERSION);
  assert.strictEqual(payload.intervalCount, 2, "the intervals that were run, the one ended early with them");
  assert.strictEqual(payload.plannedIntervalCount, 3);
  assert.strictEqual(payload.distanceMeters, 1850, "the steps that were done, rests included, the early end at what it ran");
  assert.strictEqual(payload.durationSeconds, 700, "the workout's clock, not the steps' own times");
  assert.deepStrictEqual(payload.steps, [
    { kind: "warmup", number: null, distanceMeters: 1000, speedKmh: 9, seconds: 400 },
    { kind: "interval", number: 1, distanceMeters: 400, speedKmh: 13, seconds: 110 },
    { kind: "pause", number: null, distanceMeters: 200, speedKmh: 8, seconds: 90 },
    { kind: "interval", number: 2, distanceMeters: 250, speedKmh: 13.3, seconds: 70 },
  ]);

  // Without a clock the steps' times are the time.
  assert.strictEqual(rules.buildTreadmillPayload(timeline).durationSeconds, 670);
  // A "summary only" post keeps the numbers and leaves the steps out.
  const summaryOnly = rules.buildTreadmillPayload(timeline, { elapsedSeconds: 700, summaryOnly: true });

  assert.deepStrictEqual(summaryOnly.steps, []);
  assert.strictEqual(summaryOnly.distanceMeters, 1850);

  // Nothing run is no post: never one of zeros.
  assert.strictEqual(rules.buildTreadmillPayload([]), null);
  assert.strictEqual(rules.buildTreadmillPayload(null), null);
  assert.strictEqual(rules.buildTreadmillPayload(plan.buildTimeline(rows.map((row) => ({ ...row, done: 0 })))), null);

  // A step done with nothing written falls back to its plan, as the finish screen does.
  const planned = rules.buildTreadmillPayload(plan.buildTimeline([runRow(1, { km: 0.4, speed: 12, done: 1 })]));

  assert.strictEqual(planned.distanceMeters, 400);
  assert.strictEqual(planned.durationSeconds, 120);
}

{
  const stats = rules.treadmillPostStats(rules.buildTreadmillPayload(timeline, { elapsedSeconds: 700 }));

  assert.strictEqual(stats.distanceMeters, 1850);
  assert.strictEqual(stats.seconds, 700);
  assert.strictEqual(stats.intervals, 2);
  assert.strictEqual(stats.plannedIntervals, 3);
  assert.ok(Math.abs(stats.avgSpeedKmh - 9.514) < 0.001, `distance over the clock: ${stats.avgSpeedKmh}`);
  assert.ok(Math.abs(stats.paceSecondsPerKm - 378.38) < 0.01, `the same, as a pace: ${stats.paceSecondsPerKm}`);
  assert.strictEqual(stats.topSpeedKmh, 13.3, "the fastest interval, not a rest or the warm-up");
  assert.strictEqual(rules.formatIntervalCount(stats), "2/3");
  assert.strictEqual(rules.formatIntervalCount({ intervals: 3, plannedIntervals: 3 }), "3");

  // Never a zero or Infinity drawn: what cannot be worked out is null.
  for (const payload of [null, {}, { durationSeconds: 600 }, { distanceMeters: 2000 }, { distanceMeters: 0, durationSeconds: 0, steps: "x" }]) {
    const empty = rules.treadmillPostStats(payload);

    for (const key of ["avgSpeedKmh", "paceSecondsPerKm"]) {
      assert.ok(payload?.distanceMeters > 0 && payload?.durationSeconds > 0 ? empty[key] > 0 : empty[key] === null, `${key} of ${JSON.stringify(payload)}`);
    }

    assert.strictEqual(empty.topSpeedKmh, null, "no steps, no top speed");
    assert.ok(Number.isFinite(empty.intervals) && Number.isFinite(empty.plannedIntervals));
  }

  // The profile: one bar a step, as wide as it took and as tall as its speed from zero.
  const profile = rules.treadmillSpeedProfile(rules.buildTreadmillPayload(timeline, { elapsedSeconds: 700 }));

  assert.deepStrictEqual(profile.map((bar) => bar.kind), ["warmup", "interval", "pause", "interval"]);
  assert.deepStrictEqual(profile.map((bar) => bar.weight), [400, 110, 90, 70]);
  assert.strictEqual(profile[3].ratio, 1);
  assert.ok(Math.abs(profile[2].ratio - 8 / 13.3) < 1e-9);
  assert.deepStrictEqual(rules.treadmillSpeedProfile({ steps: [] }), [], "a summary-only post has no profile");
  assert.deepStrictEqual(rules.treadmillSpeedProfile({ steps: [{ kind: "interval", seconds: 60, speedKmh: 12 }] }), [], "one step has no shape");
}

/* ---------------------------------------------------- the post itself -- */

const storage = new Map();
const upserts = [];
let existingPost = null;
let signedIn = true;

function table(name) {
  const state = { name, op: null, row: null };
  const builder = {
    select: () => builder,
    eq: () => builder,
    is: () => builder,
    in: () => builder,
    order: () => builder,
    limit: () => builder,
    upsert: (row) => {
      state.op = "upsert";
      state.row = row;
      upserts.push({ table: name, row });

      return builder;
    },
    update: () => builder,
    maybeSingle: async () => {
      if (name === "profiles") {
        return {
          data: { id: "user-1", username: "runner#1", username_base: "runner", username_code: "1", display_name: "Runner", bio: "", avatar_path: null, updated_at: null },
          error: null,
        };
      }

      return { data: existingPost, error: null };
    },
    single: async () => {
      if (state.op !== "upsert") {
        return { data: null, error: null };
      }

      return {
        data: {
          id: 601,
          author_id: "user-1",
          post_type: "workout_summary",
          ...state.row,
          created_at: state.row.completed_at,
          author: { id: "user-1", username: "runner#1", display_name: "Runner", avatar_path: null, updated_at: null },
        },
        error: null,
      };
    },
    then: (resolve) => resolve({ data: [], error: null }),
  };

  return builder;
}

loadAppModule.stubModule("@supabase/supabase-js", {
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: signedIn ? { user: { id: "user-1" } } : null }, error: null }),
      getUser: async () => ({ data: { user: signedIn ? { id: "user-1" } : null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: table,
    storage: { from: () => ({ createSignedUrls: async () => ({ data: [], error: null }) }) },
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
  Vibration: { vibrate() {} },
});
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: {
    getItem: async (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: async (key, value) => storage.set(key, String(value)),
    removeItem: async (key) => storage.delete(key),
    getAllKeys: async () => [...storage.keys()],
    multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
  },
});
loadAppModule.stubModule("expo-location", {});
loadAppModule.stubModule("expo-sensors", {});
loadAppModule.stubModule("expo-notifications", {
  setNotificationHandler() {},
  getPermissionsAsync: async () => ({ status: "granted" }),
  scheduleNotificationAsync: async () => "n1",
  cancelScheduledNotificationAsync: async () => {},
  setNotificationChannelAsync: async () => {},
  SchedulableTriggerInputTypes: { DATE: "date" },
  AndroidImportance: { HIGH: 4 },
});
loadAppModule.stubModule("expo-constants", { default: {} });
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});

const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule("src/Database/schema/weightlifting.js");
const { runningSchemaSql } = loadAppModule("src/Database/schema/running.js");
const { locationSchemaSql } = loadAppModule("src/Database/schema/location.js");

function createDatabase() {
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
    sqlite,
    async execAsync(sql) {
      sqlite.exec(sql);
    },
    async runAsync(sql, params) {
      const result = sqlite.prepare(sql).run(...bind(params));

      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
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

const posts = loadAppModule("src/Services/socialPostService.js");
const treadmillPostService = loadAppModule("src/Services/treadmillPostService.js");
const running = loadAppModule("src/Repository/runningRepository.js");
const user = { id: "user-1" };

// A finished treadmill run on the phone, written the way treadmillService
// writes one: the plan's rows, the steps that were run completed, the clock
// banked on the workout.
async function makeRun(db, { label = null, cloudId = 88, withSteps = true, elapsed = 700 } = {}) {
  db.sqlite.prepare(`INSERT INTO Day (Weekday, date) VALUES ('Sun', '2026-12-20')`).run();

  const dayId = Number(db.sqlite.prepare(`SELECT MAX(day_id) AS id FROM Day`).get().id);

  db.sqlite
    .prepare(
      `INSERT INTO Workout_Type_Instance (day_id, workout_type, label, date, done, cloud_workout_type_instance_id, elapsed_time) VALUES (?, 'Treadmill', ?, '2026-12-20', 1, ?, ?)`
    )
    .run(dayId, label, cloudId, elapsed);

  const workoutId = Number(db.sqlite.prepare(`SELECT MAX(workout_id) AS id FROM Workout_Type_Instance`).get().id);

  if (!withSteps) {
    return workoutId;
  }

  for (const row of rows) {
    const { lastInsertRowId } = await running.createRunSet(db, {
      workoutId,
      type: row.type,
      setNumber: row.set_number,
      isPause: row.is_pause,
      distance: row.distance,
      pace: row.pace,
      time: null,
    });

    if (row.done) {
      await running.completeRunSet(db, {
        runId: lastInsertRowId,
        actualDistanceKm: row.actual_distance,
        actualDurationSeconds: row.actual_duration_seconds,
        actualPaceMinutes: null,
      });
    }
  }

  return workoutId;
}

async function postFlow() {
  const db = createDatabase();
  const workoutId = await makeRun(db);

  // The run as the post reads it.
  const read = await treadmillPostService.readTreadmillForPost(db, workoutId);

  assert.strictEqual(read.elapsedSeconds, 700);
  assert.strictEqual(read.timeline.length, 7);
  assert.deepStrictEqual(await treadmillPostService.getTreadmillPostOffer(db, workoutId), { canPost: true });

  // Posted, with a note.
  const post = await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId, source: "manual", note: "Legs gone" });

  assert.strictEqual(upserts.length, 1);

  const sent = upserts[0].row;

  assert.strictEqual(upserts[0].table, "social_post");
  assert.strictEqual(sent.workout_type, "Treadmill");
  assert.strictEqual(sent.title, "Treadmill", "a run nobody named is titled with its type - the table does not accept a blank title");
  assert.strictEqual(sent.body, "Legs gone");
  assert.strictEqual(sent.source_workout_type_instance_id, 88);
  assert.deepStrictEqual(
    Object.keys(sent.payload).sort(),
    ["distanceMeters", "durationSeconds", "intervalCount", "plannedIntervalCount", "postMode", "steps", "version"]
  );
  assert.deepStrictEqual(
    [sent.payload.intervalCount, sent.payload.plannedIntervalCount, sent.payload.distanceMeters, sent.payload.durationSeconds, sent.payload.steps.length, sent.payload.postMode],
    [2, 3, 1850, 700, 4, "full_info"]
  );
  assert.ok(!("topSets" in sent.payload) && !("setsCount" in sent.payload), "nothing a strength card would read as sets");
  assert.strictEqual(post.workoutType, "Treadmill");

  // Shared again from the finish screen, with no note: the post is written
  // again - not kept as it was - and keeps the note it has.
  existingPost = { id: 601, payload: sent.payload, deleted_at: null, visibility: "following", body: "Legs gone" };
  upserts.length = 0;
  await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId, source: "manual", note: null });
  assert.strictEqual(upserts.length, 1, "a treadmill run's post is written again every time");
  assert.strictEqual(upserts[0].row.body, "Legs gone");
  existingPost = null;

  // "Summary only": the numbers, not the steps.
  storage.set(`fitven:workout-summary-post-mode:${user.id}`, "summary_only");
  upserts.length = 0;
  await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId, source: "manual" });
  assert.deepStrictEqual(upserts[0].row.payload.steps, []);
  assert.strictEqual(upserts[0].row.payload.postMode, "summary_only");
  assert.strictEqual(upserts[0].row.payload.distanceMeters, 1850);
  storage.delete(`fitven:workout-summary-post-mode:${user.id}`);

  // Posts turned off: an automatic one is not made.
  storage.set(`fitven:workout-summary-post-mode:${user.id}`, "off");
  upserts.length = 0;
  assert.deepStrictEqual(await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId }), { skipped: true, reason: "automatic_posts_disabled" });
  assert.strictEqual(upserts.length, 0);
  storage.delete(`fitven:workout-summary-post-mode:${user.id}`);

  // A run the person named keeps its name as the title.
  const named = await makeRun(db, { label: "Tuesday sprints", cloudId: 89 });

  upserts.length = 0;
  await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId: named, source: "manual" });
  assert.strictEqual(upserts[0].row.title, "Tuesday sprints");
  assert.strictEqual(treadmillPostService.treadmillPostTitle({ label: "treadmill", workout_type: "Treadmill" }), "Treadmill", "the type spelt back is not a name");
  assert.strictEqual(treadmillPostService.treadmillPostTitle({ label: "  ", workout_type: "Treadmill" }), "Treadmill");

  // A run that has not reached the cloud yet (until the catalog migration is
  // run, none has): skipped with the reason, so the caller can say so.
  const notInCloud = await makeRun(db, { cloudId: null });

  upserts.length = 0;
  assert.deepStrictEqual(
    await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId: notInCloud, source: "manual" }),
    { skipped: true, reason: "missing_cloud_workout_id" }
  );
  assert.strictEqual(upserts.length, 0);

  // A run this phone has no steps of (done on another phone, its steps not
  // here): no post, and a post that is out is not touched.
  const foreign = await makeRun(db, { withSteps: false, cloudId: 90 });

  existingPost = { id: 9, payload: sent.payload, deleted_at: null, visibility: "following", body: "" };
  upserts.length = 0;
  assert.deepStrictEqual(
    await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId: foreign, source: "manual" }),
    { skipped: true, reason: "nothing_recorded" }
  );
  assert.strictEqual(upserts.length, 0, "a good post is never overwritten with zeros");
  assert.deepStrictEqual(await treadmillPostService.getTreadmillPostOffer(db, foreign), { canPost: false });
  existingPost = null;

  // Signed out: nothing is posted.
  signedIn = false;
  assert.deepStrictEqual(await posts.createWorkoutSummaryPostForCompletedWorkout(db, { workoutId, source: "manual" }), { skipped: true, reason: "signed_out" });
  signedIn = true;

  // On "Your posts": the card is built from the run on this phone, and a run
  // this phone has no steps of has none.
  const local = await posts.buildLocalWorkoutSummaryPost(db, {
    workout: { workout_id: workoutId, workout_type: "Treadmill", label: null, cloud_workout_type_instance_id: 88, date: "2026-12-20" },
    author: { id: "user-1", displayName: "Runner" },
  });

  assert.strictEqual(local.workoutType, "Treadmill");
  assert.strictEqual(local.title, "Treadmill");
  assert.strictEqual(local.payload.distanceMeters, 1850);
  assert.strictEqual(local.payload.steps.length, 4);
  assert.strictEqual(
    await posts.buildLocalWorkoutSummaryPost(db, {
      workout: { workout_id: foreign, workout_type: "Treadmill", label: null, cloud_workout_type_instance_id: 90, date: "2026-12-20" },
      author: { id: "user-1" },
    }),
    null
  );
}

/* ---------------------------------------------------------- the gates -- */

function gates() {
  const social = read("src/Services/socialPostService.js");
  const own = read("src/Services/ownWorkoutPostService.js");
  const page = read("src/Pages/WorkoutPage/WorkoutPage.js");
  const card = read("src/Pages/FeedPage/Components/WorkoutSummaryCard/WorkoutSummaryCard.js");
  const done = read("src/Pages/WorkoutPage/WorkoutTypes/Treadmill/TreadmillDone.js");
  const screen = read("src/Pages/WorkoutPage/WorkoutTypes/Treadmill/Treadmill.js");
  const workout = read("src/Services/workoutService.js");
  const barrel = read("src/Services/index.js");

  assert.match(social, /SUPPORTED_AUTO_POST_WORKOUT_TYPES = new Set\(\[[^\]]*"Treadmill"/, "the publisher refuses a treadmill run");
  assert.match(own, /SUPPORTED_WORKOUT_TYPES = \[[^\]]*"Treadmill"/, "Your posts leaves treadmill runs out");
  assert.match(page, /canRepostWorkoutSummary =[^;]*isTreadmillWorkout/, "the options sheet cannot repost a treadmill run");
  assert.match(barrel, /export \* as treadmillPostService from "\.\/treadmillPostService";/);

  // The card: its own body, and never the strength line - "0 sets across 0
  // exercises" under a run.
  assert.match(card, /isWalk \|\| isTreadmill \? null : \(\s*<View style=\{styles\.statsRow\}>/, "the sets line is drawn on a treadmill card");
  assert.match(card, /<TreadmillSummaryBody/);
  // Android is case-sensitive, and the file is spelt with one l.
  assert.match(card, /from "\.\.\/\.\.\/\.\.\/\.\.\/Resources\/Icons\/WorkoutLabels\/Treadmil";/);
  assert.match(card, /backgroundColor="transparent"/, "the icon's own square would cut into the glow");

  // The finish screen: the run's own id, posts turned off respected, and the
  // post handed to the background, not waited for.
  assert.match(screen, /<TreadmillDone[\s\S]*?workoutId=\{workout_id\}/);
  assert.match(done, /WORKOUT_SUMMARY_POST_MODES\.OFF/);
  assert.match(done, /getTreadmillPostOffer\(db, workoutId\)/);

  const handler = done.slice(done.indexOf("const postRun = "), done.indexOf("return (", done.indexOf("const postRun = ")));

  assert.match(handler, /postWorkoutSummaryInBackground\(db, \{\s*workoutId,/);
  assert.ok(!/await/.test(handler), "the finish screen waits for the post");
  assert.match(handler, /goHome\(navigation\)/);

  // Why a post was skipped is said in the person's language, every language.
  const block = workout.slice(workout.indexOf("const WORKOUT_SUMMARY_REPOST_SKIP_MESSAGES"), workout.indexOf("function getWorkoutSummaryRepostErrorMessage"));
  const keys = [...block.matchAll(/"(workout\.page\.repostSkipped\.\w+)"/g)].map((match) => match[1]);
  const i18n = loadAppModule("src/Localization/i18n.js");

  assert.ok(keys.length >= 7, "the reasons are not locale keys");

  for (const language of i18n.SUPPORTED_LANGUAGES) {
    for (const key of keys) {
      const text = i18n.translate(key, {}, language);

      assert.ok(text !== key && !/Supabase|Resistance and Walk/.test(text), `${language}: ${key} reads "${text}"`);
    }
  }
}

postFlow()
  .then(gates)
  .then(() => {
    console.log(
      "Treadmill post: the payload of what was run, its card's numbers, the post that leaves the phone, summary only, no post of zeros, the gates and the card."
    );
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
