// The numbers on Home's small cards, against the app's own schema in an
// in-memory SQLite with made-up training. A card must never disagree with the
// page behind it, so each number is held up against what the app already shows:
// the record against the exercise's page and the workout's records shortcut,
// the weeks in a row against "Your form" on Train, the workouts against its
// Workouts tile. Followers: the count kept on the phone, and what is not known.
const assert = require("assert");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

const consoleWarn = console.warn;
const warnings = [];
console.warn = (...args) => {
  if (/small cards/.test(String(args[0]))) warnings.push(args[0]);
  else if (!/sync|cloud|hydrate|grouping|classification/i.test(String(args[0]))) consoleWarn(...args);
};

const storage = new Map();
// What the cloud answers: { count, rows, profiles }, or null for no connection.
let cloud = null;

function table(name) {
  const answer = () => {
    if (!cloud) return { data: null, count: null, error: new Error("Network request failed") };
    if (name === "user_follows") return { data: cloud.rows, count: cloud.count, error: null };
    if (cloud.profilesFail) return { data: null, error: new Error("no profiles") };

    return { data: cloud.profiles, error: null };
  };
  const query = new Proxy(
    {},
    {
      get: (_, key) =>
        key === "then" ? (done, failed) => Promise.resolve(answer()).then(done, failed) : () => query,
    }
  );

  return query;
}

loadAppModule.stubModule("@supabase/supabase-js", {
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      getUser: async () => ({ data: { user: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: table,
    rpc: async () => ({ data: null, error: null }),
    storage: { from: () => ({ getPublicUrl: (file) => ({ data: { publicUrl: file } }) }) },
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
    getItem: async (key) => (storage.has(key) ? storage.get(key) : null),
    setItem: async (key, value) => void storage.set(key, String(value)),
    removeItem: async (key) => void storage.delete(key),
    getAllKeys: async () => [...storage.keys()],
    multiRemove: async (keys) => keys.forEach((key) => storage.delete(key)),
  },
});
loadAppModule.stubModule("expo-location", {});
loadAppModule.stubModule("expo-notifications", { setNotificationHandler() {} });
loadAppModule.stubModule("expo-constants", { default: {} });
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});

const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule("src/Database/schema/weightlifting.js");
const smallCards = loadAppModule("src/Services/smallCardsService.js");
const trainService = loadAppModule("src/Services/trainService.js");
const weightliftingService = loadAppModule("src/Services/weightliftingService.js");
const { buildRepLadder, normalizeRecordRows } = loadAppModule("src/Utils/recordsInsights.js");
const { buildExerciseChoices } = loadAppModule("src/Utils/exerciseChoices.js");
const { bestOneRepMaxExercise, countFreshFollowers, smallCardContent } = loadAppModule(
  "src/Utils/smallCardNumbers.js"
);

const raw = new DatabaseSync(":memory:");
raw.exec(programSchemaSql);
raw.exec(weightliftingSchemaSql);

const db = {
  getAllAsync: async (sql, params = []) => raw.prepare(sql).all(...params),
  getFirstAsync: async (sql, params = []) => raw.prepare(sql).get(...params) ?? null,
  runAsync: async (sql, params = []) => raw.prepare(sql).run(...params),
  execAsync: async (sql) => raw.exec(sql),
};

// A Thursday, at noon.
const NOW = new Date(2026, 9, 15, 12).getTime();
const daysAgo = (days) => {
  const day = new Date(2026, 9, 15 - days);
  const two = (value) => String(value).padStart(2, "0");

  return { iso: `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`, dotted: `${two(day.getDate())}.${two(day.getMonth() + 1)}.${day.getFullYear()}` };
};

let nextId = 1;

function workout(days, { type = "Resistance", done = 1, deleted = null, exercises = {}, dotted = false } = {}) {
  const id = nextId++;
  const date = daysAgo(days)[dotted ? "dotted" : "iso"];

  raw.prepare("INSERT INTO Day (day_id, date, Weekday) VALUES (?, ?, 'Monday')").run(id, date);
  raw
    .prepare(
      "INSERT INTO Workout_Type_Instance (workout_id, day_id, date, done, workout_type, deleted_at) VALUES (?, ?, ?, ?, ?, ?)"
    )
    .run(id, id, date, done, type, deleted);

  for (const [name, sets] of Object.entries(exercises)) {
    const { lastInsertRowid: exercise } = raw
      .prepare("INSERT INTO Exercise_Instance (workout_type_instance_id, exercise_name) VALUES (?, ?)")
      .run(id, name);

    sets.forEach(([weight, reps, extra = {}], index) => {
      raw
        .prepare(
          `INSERT INTO "Set" (exercise_instance_id, set_number, weight, reps, done, failed, set_type)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        )
        .run(exercise, index + 1, weight, reps, extra.done ?? 1, extra.failed ?? 0, extra.type ?? "working");
    });
  }
}

const contentOf = (numbers, kind, exercise) => smallCardContent({ kind, exercise }, numbers);

/** Every number on the cards against the one the app shows elsewhere. */
async function compareWithTheApp(what) {
  const numbers = await smallCards.getSmallCardNumbers(db, { now: NOW });
  const library = await trainService.getLibraryOverview(db, { now: NOW });
  const { rows } = await weightliftingService.getRecordsSourceData(db);
  const sets = normalizeRecordRows(rows);

  assert.strictEqual(numbers.total.count, library.workouts.total, `${what}: workouts in all`);
  assert.strictEqual(numbers.streak.weeks, library.form.streak, `${what}: weeks in a row`);
  assert.strictEqual(numbers.streak.goal, library.form.minWorkouts, `${what}: the week's goal`);
  assert.strictEqual(numbers.streak.thisWeek, library.workouts.thisWeek, `${what}: this week`);

  for (const { name, record } of numbers.exercises.values()) {
    const [atOne] = buildRepLadder(sets, { name, now: NOW, days: null });
    const heaviest = await weightliftingService.getHeaviestLift(db, name);

    assert.strictEqual(record, atOne.weight, `${what}: ${name} on its own page`);
    assert.strictEqual(record, heaviest?.weight ?? null, `${what}: ${name} in the workout`);
  }

  return numbers;
}

(async () => {
  /* ---------------------------------------------------- a new person -- */
  let numbers = await compareWithTheApp("nobody has trained");

  assert.deepStrictEqual(contentOf(numbers, "total"), { state: "empty", data: { count: 0 } });
  assert.deepStrictEqual(contentOf(numbers, "streak"), {
    state: "empty",
    data: { weeks: 0, thisWeek: 0, goal: 2 },
  });
  assert.deepStrictEqual(contentOf(numbers, "pr", "Bench Press"), {
    state: "empty",
    data: { exercise: "Bench Press", weight: null },
  });
  assert.deepStrictEqual(contentOf(numbers, "orm", "Bench Press"), {
    state: "empty",
    data: { exercise: "Bench Press", value: null, set: null, trainedBefore: false },
  });
  assert.deepStrictEqual(contentOf(numbers, "pr", null), { state: "choose", data: null });
  assert.strictEqual(bestOneRepMaxExercise(numbers.exercises), null);

  /* ----------------------------------------------------- made-up weeks -- */
  // Two a week for six weeks back, one of them a run; one so far this week.
  for (let week = 1; week <= 6; week += 1) {
    workout(week * 7, {
      dotted: week % 2 === 0,
      exercises: {
        "Bench Press": [
          [60, 10, { type: "warmup" }],
          [80 + (6 - week) * 2.5, 5],
        ],
      },
    });
    workout(week * 7 + 2, { type: "Run" });
  }

  workout(1, {
    exercises: {
      "Bench Press": [
        [130, 1, { failed: 1 }],
        [140, 1, { done: 0 }],
        [150, 2, { type: "warmup" }],
        [145, 3, { type: "drop" }],
        [90, 6],
      ],
      // Heavier for more reps than an estimate is made from: still the record.
      Squat: [
        [100, 5],
        [120, 15],
      ],
    },
  });
  // A set ticked in a workout still going is a record at once, as everywhere in
  // the app; the workout itself counts when it is finished.
  workout(0, { done: 0, exercises: { "Overhead Press": [[50, 5]] } });
  workout(0, { deleted: "2026-10-15T10:00:00Z" });
  // Long ago, and nothing since.
  workout(200, { exercises: { Deadlift: [[180, 3]] } });

  numbers = await compareWithTheApp("six weeks");

  assert.deepStrictEqual(contentOf(numbers, "total"), { state: "ready", data: { count: 14 } });
  assert.deepStrictEqual(contentOf(numbers, "streak"), {
    state: "ready",
    data: { weeks: 6, thisWeek: 1, goal: 2 },
  });
  assert.deepStrictEqual(contentOf(numbers, "pr", "Bench Press"), {
    state: "ready",
    data: { exercise: "Bench Press", weight: 92.5 },
  });
  assert.strictEqual(contentOf(numbers, "pr", "Squat").data.weight, 120);
  assert.strictEqual(contentOf(numbers, "pr", "Overhead Press").data.weight, 50);
  // The name as somebody typed it, and the translated one on the card.
  assert.deepStrictEqual(
    smallCardContent({ kind: "pr", exercise: "bench press", exerciseName: "Bænkpres" }, numbers).data,
    { exercise: "Bænkpres", weight: 92.5 }
  );

  const oneRepMax = contentOf(numbers, "orm", "Bench Press").data;
  const tools = await trainService.getToolsOverview(db, { now: NOW });

  assert.deepStrictEqual(oneRepMax.set, { weight: 90, reps: 6 }, "not the best set of thirty days");
  assert.strictEqual(
    Math.max(...[...numbers.exercises.values()].map((entry) => entry.oneRepMax?.value ?? 0)),
    tools.oneRepMax.value,
    "the best estimated 1RM is not the one on Train's calculator"
  );
  assert.strictEqual(bestOneRepMaxExercise(numbers.exercises), "Squat");
  assert.deepStrictEqual(contentOf(numbers, "orm", "Deadlift"), {
    state: "empty",
    data: { exercise: "Deadlift", value: null, set: null, trainedBefore: true },
  });
  assert.strictEqual(contentOf(numbers, "pr", "Deadlift").data.weight, 180);

  /* -------------------------------------------------- this week, and sick -- */
  workout(0);
  numbers = await compareWithTheApp("this week reached");
  assert.strictEqual(numbers.streak.weeks, 7);

  workout(57);
  workout(58);
  raw
    .prepare("INSERT INTO Sickness (start_date, end_date) VALUES (?, ?)")
    .run(daysAgo(50).iso, daysAgo(48).iso);
  numbers = await compareWithTheApp("a sick week in between");
  assert.strictEqual(numbers.streak.weeks, 8, "a sick week broke the run, or counted in it");

  /* ------------------------------------------------- choosing an exercise -- */
  const catalog = ["Squat", "Bench Press", "Biceps Curl", "Deadlift"].map((exercise_name) => ({
    exercise_name,
  }));
  const choose = (more) =>
    buildExerciseChoices({ kind: "pr", exercises: numbers.exercises, catalog, ...more });
  const statuses = ({ withRecord }) =>
    Object.fromEntries(withRecord.map((row) => [row.name, row.status]));
  const all = choose({
    chosen: "bench press",
    onHome: [
      { kind: "pr", exercise: "Bench Press" },
      { kind: "pr", exercise: "Squat" },
      { kind: "orm", exercise: "Deadlift" },
    ],
  });

  assert.deepStrictEqual(statuses(all), {
    "Bench Press": "chosen",
    Deadlift: "free",
    // Trained, but not in the catalog: still there to choose.
    "Overhead Press": "free",
    Squat: "onHome",
  });
  assert.deepStrictEqual(
    all.withoutRecord.map((row) => [row.name, row.status]),
    [["Biceps Curl", "noRecord"]]
  );
  // Several of each, and a record does not stand in the way of a 1RM of the same lift.
  assert.deepStrictEqual(
    statuses(choose({ kind: "orm", onHome: [{ kind: "orm", exercise: " squat" }, { kind: "orm", exercise: "Deadlift" }], chosen: "Deadlift" })),
    { "Bench Press": "free", Deadlift: "chosen", "Overhead Press": "free", Squat: "onHome" }
  );
  assert.strictEqual(
    statuses(choose({ kind: "orm", onHome: [{ kind: "pr", exercise: "Squat" }] })).Squat,
    "free"
  );
  // Found by the name shown and by the stored one, which is the one handed on.
  const nameOf = (name) => (name === "Bench Press" ? "Bænkpres" : name);

  for (const query of ["bænk", " BENCH "]) {
    const found = choose({ query, nameOf });

    assert.deepStrictEqual(
      [found.withRecord.map((row) => [row.name, row.label]), found.withoutRecord],
      [[["Bench Press", "Bænkpres"]], []]
    );
  }

  // Nothing trained, or the numbers not read yet: everything waits for a record.
  assert.strictEqual(choose({ exercises: null }).withRecord.length, 0);
  assert.strictEqual(choose({ exercises: null }).withoutRecord.length, 4);

  /* ---------------------------------------------------- one part fails -- */
  const broken = {
    ...db,
    getAllAsync: async (sql, params) => {
      if (/FROM Sickness/.test(sql)) throw new Error("no such table");
      return db.getAllAsync(sql, params);
    },
  };
  const partial = await smallCards.getSmallCardNumbers(broken, { now: NOW });

  assert.strictEqual(partial.streak, null);
  assert.strictEqual(partial.total.count, numbers.total.count, "one failed part took the others");
  assert.strictEqual(partial.exercises.size, numbers.exercises.size);
  assert.deepStrictEqual(contentOf(partial, "streak"), { state: "loading", data: null });
  assert.strictEqual(warnings.length, 1);

  const nothing = await smallCards.getSmallCardNumbers(
    { getAllAsync: async () => { throw new Error("closed"); } },
    { now: NOW }
  );

  assert.deepStrictEqual(nothing, { exercises: null, streak: null, total: null });
  assert.deepStrictEqual(contentOf(null, "total"), { state: "loading", data: null });

  /* ------------------------------------------------------------ followers -- */
  const DAY = 24 * 60 * 60 * 1000;
  const at = (days) => new Date(NOW - days * DAY).toISOString();
  const follow = (id, days) => ({ follower_id: id, created_at: days === null ? null : at(days) });
  const profile = (id) => ({ id, username: `made-up-${id}`, avatar_url: null });

  assert.deepStrictEqual(await smallCards.getKeptFollowersCard("me"), { state: "loading", data: null });
  assert.deepStrictEqual(await smallCards.getFollowersCard({ userId: "me", now: NOW }), {
    state: "offline",
    data: null,
  });

  cloud = {
    count: 14,
    rows: [follow("a", 1), follow("b", 6.9), follow("c", 7.1)],
    profiles: [profile("c"), profile("a"), profile("b")],
  };

  const online = await smallCards.getFollowersCard({ userId: "me", now: NOW });

  assert.strictEqual(online.state, "ready");
  assert.strictEqual(online.data.count, 14);
  assert.strictEqual(online.data.fresh, 2);
  assert.deepStrictEqual(
    online.data.people.map((person) => person.id),
    ["a", "b", "c"],
    "the newest follower is not first"
  );

  cloud.profilesFail = true;
  assert.strictEqual((await smallCards.getFollowersCard({ userId: "me", now: NOW })).data.count, 14);

  cloud = null;
  assert.deepStrictEqual(await smallCards.getFollowersCard({ userId: "me", now: NOW }), {
    state: "ready",
    data: { count: 14, fresh: null, people: [] },
  });
  assert.strictEqual(
    (await smallCards.getKeptFollowersCard("somebody-else")).state,
    "loading",
    "one account sees another's count"
  );

  await smallCards.forgetFollowersCard("me");
  assert.strictEqual(storage.size, 0, "a deleted account's count is still on the phone");

  cloud = { count: 0, rows: [], profiles: [] };
  assert.deepStrictEqual(await smallCards.getFollowersCard({ userId: "me", now: NOW }), {
    state: "empty",
    data: { count: 0, fresh: null, people: [] },
  });

  assert.strictEqual(countFreshFollowers([{ followedAt: at(1) }, { followedAt: null }], { now: NOW }), null);
  assert.strictEqual(countFreshFollowers([{ followedAt: at(8) }], { now: NOW }), 0);

  console.log("Small card numbers: the same as the app shows elsewhere.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
