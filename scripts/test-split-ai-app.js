// Split recognition's app half: the sets read from the phone's own database,
// what is sent (and what is not), how an answer is read, and that everything
// that goes wrong ends in the simple guess. The function's own check runs on
// what the app really sends.
const assert = require("assert");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const { pathToFileURL } = require("url");
const loadAppModule = require("./lib/loadAppModule");
const { tuning, heldOut } = require("./lib/splitHistories");

let invoke = null;
const sent = [];
const none = async () => ({ data: null, error: null });

loadAppModule.stubModule("@supabase/supabase-js", {
  processLock: () => {},
  createClient: () => ({
    auth: { getSession: none, getUser: none, onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    rpc: none,
    functions: {
      invoke: async (name, options) => {
        sent.push({ name, body: options.body });
        return invoke(options.body);
      },
    },
  }),
});
loadAppModule.stubModule("react-native", { Platform: { OS: "android" }, AppState: { addEventListener: () => ({ remove() {} }) }, I18nManager: {}, NativeModules: {} });
loadAppModule.stubModule("@react-native-async-storage/async-storage", { __esModule: true, default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, getAllKeys: async () => [] } });
loadAppModule.stubModule("expo-location", {});
loadAppModule.stubModule("expo-notifications", { setNotificationHandler() {} });
loadAppModule.stubModule("expo-constants", { default: {} });
for (const name of ["react-native-url-polyfill/auto", "expo-sqlite/localStorage/install", "expo-secure-store"]) loadAppModule.stubModule(name, {});

const { suggestSplit } = loadAppModule("src/Services/splitSuggestionService.js");
const { getSplitHistory, getSplitGroups } = loadAppModule("src/Services/workoutService.js");
const { buildSplitRequest, readSplitAnswer, SPLIT_REQUEST_LIMITS } = loadAppModule("src/Utils/splitRequest.js");
const { guessSplitGroups } = loadAppModule("src/Utils/splitGuess.js");
const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule("src/Database/schema/weightlifting.js");

// A history in a real database, with sets that must not count beside it.
function phone(history) {
  const raw = new DatabaseSync(":memory:");

  raw.exec(programSchemaSql);
  raw.exec(weightliftingSchemaSql);

  const insertWorkout = raw.prepare("INSERT INTO Workout_Type_Instance (workout_id, workout_type, label, date, day_id, done) VALUES (?, ?, ?, ?, 1, 1)");
  const insertExercise = raw.prepare("INSERT INTO Exercise_Instance (workout_type_instance_id, exercise_name, exercise_order, sets, weight_mode, note) VALUES (?, ?, ?, ?, ?, 'a private note')");
  const insertSet = raw.prepare('INSERT INTO "Set" (exercise_instance_id, set_number, reps, weight, done, failed, set_type, note) VALUES (?, ?, ?, ?, ?, ?, ?, \'a private note\')');

  for (const workout of history.workouts) {
    const date = new Date(workout.at);
    const iso = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, "0")).join("-");

    insertWorkout.run(workout.workoutId, workout.workoutType, workout.name, iso);
    workout.exercises.forEach((exercise, order) => {
      const id = insertExercise.run(workout.workoutId, exercise.name, order, 3, exercise.weightMode === "total" ? null : exercise.weightMode).lastInsertRowid;
      let number = 1;

      insertSet.run(id, number++, 5, 500, 1, 0, "warmup");
      for (const set of exercise.sets) for (let i = 0; i < set.count; i += 1) insertSet.run(id, number++, set.reps, set.weight, 1, 0, "working");
      insertSet.run(id, number++, 1, 600, 1, 1, "working");
      insertSet.run(id, number, 1, 700, 0, 0, "working");
    });
  }

  return {
    getAllAsync: async (sql, params = []) => raw.prepare(sql).all(...params).map((row) => ({ ...row })),
    getFirstAsync: async (sql, params = []) => raw.prepare(sql).get(...params) ?? null,
  };
}

(async () => {
  const request = await import(pathToFileURL(path.join(__dirname, "../supabase/functions/split-fitven/request.ts")).href);
  const { checkAnswer } = await import(pathToFileURL(path.join(__dirname, "../supabase/functions/split-fitven/answer.ts")).href);
  const all = tuning();
  const find = (id) => all.find((history) => history.id === id);
  const history = find("heavy/light same name, plus lower");
  const db = phone(history);

  /* ---------------------------------------------------- off the phone -- */

  const stored = await getSplitHistory(db, { now: history.now });

  assert.deepStrictEqual(
    stored.map((workout) => [workout.workoutId, workout.exercises]),
    history.workouts.map((workout) => [workout.workoutId, workout.exercises]),
    "a warm-up, a failed or an undone set counted, or a set was lost"
  );
  assert.ok((await getSplitGroups(db, { now: history.now })).every((group) => group.load === null), "Home splits heavy from light before it has the words for it");

  /* ------------------------------------------------------ what is sent -- */

  const { body, idByNumber } = buildSplitRequest(stored, { language: "da" });

  assert.deepStrictEqual(Object.keys(body), ["action", "language", "workouts"]);
  assert.deepStrictEqual(Object.keys(body.workouts[0]), ["n", "date", "name", "exercises"]);
  assert.deepStrictEqual(Object.keys(body.workouts[0].exercises[0]), ["name", "weight_mode", "sets"]);
  assert.ok(!/private|1000|workoutId/.test(JSON.stringify(body)), "an id or a note is sent");
  assert.deepStrictEqual([idByNumber.get(1), idByNumber.size], [1000, 24], "1 is the oldest");

  for (const each of [...all, ...heldOut()]) {
    const built = buildSplitRequest(each.workouts);

    if (each.workouts.length < SPLIT_REQUEST_LIMITS.minWorkouts) {
      assert.strictEqual(built, null);
    } else {
      assert.strictEqual(request.parseSplit(built.body).ok, true, each.id);
      assert.ok(each.workouts.every((workout) => workout.name !== "Resistance") || built.body.workouts.some((workout) => workout.name === null));
    }
  }

  // Far too much: the oldest go, and what is left passes the function's check.
  const huge = Array.from({ length: 90 }, (_, i) => ({
    workoutId: 5000 - i, name: "x".repeat(200), workoutType: "Resistance", at: history.now - i * 86400000,
    exercises: Array.from({ length: 20 }, (__, j) => ({ name: `Exercise ${j} ${"y".repeat(80)}`, weightMode: "total", sets: Array.from({ length: 9 }, (___, k) => ({ count: 1, reps: k + 1, weight: 100 + k })) })),
  }));
  const cut = buildSplitRequest(huge);

  assert.ok(request.parseSplit(cut.body).ok, "a very long history is refused");
  assert.strictEqual(cut.idByNumber.get(cut.idByNumber.size), 5000, "the newest was cut");
  assert.deepStrictEqual(request.LIMITS, { ...SPLIT_REQUEST_LIMITS }, "the app and the function disagree on the limits");

  /* ------------------------------------------------------- the answer -- */

  // A model that knows the truth.
  const numberOf = new Map([...idByNumber].map(([n, id]) => [id, n]));
  const session = (key, name, load = null) => ({
    name, load, reason: "Because.",
    workouts: history.workouts.filter((workout) => history.truth[workout.workoutId] === key).map((workout) => numberOf.get(workout.workoutId)),
  });
  const truth = { clear: true, sessions: [session("heavy", "Upper heavy", "heavy"), session("lower", "Lower"), session("light", "Upper light", "light")] };

  invoke = async (received) => {
    const checked = checkAnswer(truth, request.parseSplit(received).workouts.map((workout) => workout.n));

    return { data: { ...checked.answer, usage: null }, error: null };
  };

  const suggested = await suggestSplit(db, { language: "da", now: history.now });

  assert.strictEqual(sent[0].name, "split-fitven");
  assert.strictEqual(suggested.source, "ai");
  assert.deepStrictEqual(suggested.groups.map((group) => [group.name, group.load, group.reason, group.occurrences]), [["Upper heavy", "heavy", "Because.", 8], ["Lower", null, "Because.", 8], ["Upper light", "light", "Because.", 8]]);
  assert.strictEqual(suggested.groups.filter((group) => group.isUpNext).length, 1);
  assert.strictEqual(suggested.groups.find((group) => group.isUpNext).name, "Upper heavy");
  assert.deepStrictEqual(Object.keys(guessSplitGroups(stored, { now: history.now })[0]).every((key) => key in suggested.groups[0]), true, "another shape than the guess");

  /* -------------------------------------- and when it goes wrong -- */

  const guess = guessSplitGroups(stored, { now: history.now });
  const failure = (status, error) => async () => ({ data: null, error: { name: "FunctionsHttpError", context: { status, text: async () => JSON.stringify({ error }) } } });
  const twice = { ...truth, sessions: [truth.sessions[0], { ...truth.sessions[1], workouts: truth.sessions[0].workouts }] };

  for (const [reply, code] of [
    [failure(403, "consent_required"), "consent_required"],
    [failure(429, "quota_exceeded"), "quota_exceeded"],
    [failure(422, "no_answer"), "no_answer"],
    [failure(503, "unavailable"), "unavailable"],
    [async () => ({ data: null, error: { name: "FunctionsFetchError" } }), "offline"],
    [async () => { throw new Error("Network request failed"); }, "offline"],
    [async () => ({ data: twice, error: null }), "no_answer"],
    [async () => ({ data: null, error: null }), "no_answer"],
    [async () => ({ data: { clear: true, sessions: [truth.sessions[0]] }, error: null }), "no_answer"],
    [async () => ({ data: { clear: true, sessions: [truth.sessions[0], { name: "Ghost", workouts: [999] }] }, error: null }), "no_answer"],
  ]) {
    invoke = reply;
    assert.deepStrictEqual(await suggestSplit(db, { now: history.now }), { source: "guess", groups: guess, code });
  }

  invoke = async () => ({ data: { clear: false, sessions: [] }, error: null });
  assert.deepStrictEqual(await suggestSplit(db, { now: history.now }), { source: "ai", groups: [], code: null }, "no clear split is an answer");

  const few = find("few workouts");

  sent.length = 0;
  assert.deepStrictEqual(await suggestSplit(phone(few), { now: few.now }), { source: "guess", groups: [], code: "too_few" });
  assert.strictEqual(sent.length, 0, "too few workouts were sent all the same");
  assert.strictEqual(readSplitAnswer(undefined, { history: stored, idByNumber, now: history.now }), null);

  console.log("Split recognition in the app: the sets, what is sent, the answer and every way back to the simple guess passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
