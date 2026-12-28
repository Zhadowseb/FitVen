// Import with AI, the app's half: Utils/aiImport.js (what may be sent, what
// comes back, names, units, a program as a program file) and
// Services/importService.js (the call, and saving a program, workouts and
// history into a real SQLite database - all of it or none of it).
//
// The edge function has its own test, scripts/test-ai-import-edge.js. Nothing
// here uses the network.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");

/* ----------------------------------------------------------- the world -- */

const quiet = /sync|cloud|hydrate|classification|table/i;
const consoleError = console.error;
console.error = (...args) => {
  if (typeof args[0] === "string" && quiet.test(args[0])) return;
  consoleError(...args);
};
const consoleWarn = console.warn;
console.warn = (...args) => {
  if (typeof args[0] === "string" && quiet.test(args[0])) return;
  consoleWarn(...args);
};

const calls = { invoke: [] };
let invokeAnswer = { data: null, error: null };
const fakeSupabase = {
  auth: {
    getSession: async () => ({ data: { session: null }, error: null }),
    getUser: async () => ({ data: { user: null }, error: null }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  from() {
    throw new Error("The import reached for a table while signed out");
  },
  rpc: async () => ({ data: null, error: null }),
  functions: {
    invoke: async (name, options) => {
      calls.invoke.push({ name, options });
      return typeof invokeAnswer === "function" ? invokeAnswer(options) : invokeAnswer;
    },
  },
};

loadAppModule.stubModule("@supabase/supabase-js", { createClient: () => fakeSupabase, processLock: () => {} });
loadAppModule.stubModule("react-native", {
  Platform: { OS: "android" },
  AppState: { addEventListener: () => ({ remove() {} }) },
  I18nManager: {},
  NativeModules: {},
});
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, getAllKeys: async () => [], multiRemove: async () => {} },
});
loadAppModule.stubModule("expo-constants", { default: {} });
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});
loadAppModule.stubModule("expo-document-picker", {});
loadAppModule.stubModule("expo-file-system/legacy", { EncodingType: { UTF8: "utf8", Base64: "base64" } });
loadAppModule.stubModule("expo-image-picker", {});
loadAppModule.stubModule("expo-sharing", {});
loadAppModule.stubModule("expo-location", { getForegroundPermissionsAsync: async () => ({ granted: false }) });
loadAppModule.stubModule("expo-notifications", { setNotificationHandler() {}, getPermissionsAsync: async () => ({ status: "denied" }) });

const rules = loadAppModule("src/Utils/aiImport.js");
const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule("src/Database/schema/weightlifting.js");
const { runningSchemaSql } = loadAppModule("src/Database/schema/running.js");
const importService = loadAppModule("src/Services/importService.js");

function createDatabase(name) {
  const sqlite = new DatabaseSync(":memory:");
  const bind = (params) =>
    (Array.isArray(params) ? params : params === undefined ? [] : [params]).map((value) =>
      value === undefined ? null : typeof value === "boolean" ? Number(value) : value
    );

  sqlite.exec(programSchemaSql);
  sqlite.exec(weightliftingSchemaSql);
  sqlite.exec(runningSchemaSql);

  const db = {
    databasePath: name,
    sqlite,
    failOn: null,
    async execAsync(sql) {
      sqlite.exec(sql);
    },
    async runAsync(sql, params) {
      if (db.failOn && db.failOn(sql)) {
        throw new Error("disk full");
      }

      const result = sqlite.prepare(sql).run(...bind(params));

      return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
    },
    async getAllAsync(sql, params) {
      return sqlite.prepare(sql).all(...bind(params)).map((row) => ({ ...row }));
    },
    async getFirstAsync(sql, params) {
      const row = sqlite.prepare(sql).get(...bind(params));
      return row ? { ...row } : null;
    },
    async isInTransactionAsync() {
      return Boolean(sqlite.isTransaction);
    },
  };

  // The catalog, as the phone has it after a download.
  sqlite.exec("DELETE FROM Exercise;");
  for (const [exerciseName, nickname] of [
    ["Bench Press", "Bench"],
    ["Barbell Row", null],
    ["Pull-Up", null],
    ["Dumbbell Shoulder Press", null],
  ]) {
    sqlite.prepare("INSERT INTO Exercise (name, nickname, official) VALUES (?, ?, 1)").run(exerciseName, nickname);
  }

  return db;
}

const all = (db, sql) => db.sqlite.prepare(sql).all().map((row) => ({ ...row }));
const one = (db, sql) => ({ ...db.sqlite.prepare(sql).get() });

/* ------------------------------------------------------------ fixtures -- */

const set = (overrides = {}) => ({
  count: 3,
  reps: 8,
  weight: 60,
  percent_1rm: null,
  rpe: null,
  warmup: false,
  amrap: false,
  ...overrides,
});
const exercise = (name, sets = [set()], overrides = {}) => ({ name, weight_mode: "total", note: null, sets, ...overrides });
const workout = (label, exercises) => ({ label, exercises });
const push = workout("Push A", [
  exercise("bench press", [set({ count: 1, reps: 10, weight: 40, warmup: true }), set({ count: 4, reps: 6, weight: 80 })]),
  exercise("Shoulder press (dumbbell)", [set({ count: 3, reps: 10, weight: 20 })], { weight_mode: "per_side" }),
]);
const pull = workout("Pull A", [exercise("Pull-ups", [set({ count: 3, reps: null, weight: null, amrap: true })])]);

/* ------------------------------------------------------- the rules -- */

async function testRules() {
  // What may be picked.
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan.PDF", size: 1000 }), { kind: "file", mediaType: "application/pdf" });
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "log.csv", mimeType: "text/csv" }), { kind: "text" });
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "IMG_1.jpg" }), { kind: "file", mediaType: "image/jpeg" });
  // A CSV the phone calls Excel is still a CSV; a real spreadsheet is not.
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "log.csv", mimeType: "application/vnd.ms-excel" }), { kind: "text" });
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "LOG.CSV", mimeType: "application/vnd.ms-excel" }), { kind: "text" });
  assert.deepStrictEqual(
    rules.classifyPickedFile({ name: "log.csv", mimeType: "application/vnd.ms-excel", size: rules.MAX_PDF_BYTES + 1 }),
    { error: "size" }
  );
  for (const [name, mimeType] of [
    ["plan.xls", "application/vnd.ms-excel"],
    ["plan.ods", "application/vnd.oasis.opendocument.spreadsheet"],
    ["plan", "application/vnd.ms-excel"],
  ]) {
    assert.deepStrictEqual(rules.classifyPickedFile({ name, mimeType }), { error: "excel" }, `${name} was not refused as Excel`);
  }
  // Word and Excel, by name or by label; older and other ones say what to do.
  const word = { kind: "file", mediaType: rules.WORD_TYPE };
  const sheet = { kind: "file", mediaType: rules.SHEET_TYPE };
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan.xlsx" }), sheet);
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "Plan.XLSM", mimeType: "application/vnd.ms-excel.sheet.macroEnabled.12" }), sheet);
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan", mimeType: rules.SHEET_TYPE }), sheet);
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan.docx", mimeType: "application/zip" }), word);
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "content", mimeType: rules.WORD_TYPE }), word);
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "log.csv", mimeType: rules.SHEET_TYPE }), { kind: "text" });
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan.docx", size: rules.MAX_OFFICE_BYTES + 1 }), { error: "size" });
  for (const [name, mimeType] of [["plan.doc", "application/msword"], ["plan.odt", ""], ["plan.rtf", "text/rtf"], ["plan.pages", ""], ["plan", "application/msword"]]) {
    assert.deepStrictEqual(rules.classifyPickedFile({ name, mimeType }), { error: "word" }, `${name} was not refused as a document`);
  }
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan.zip", mimeType: "application/zip" }), { error: "type" });
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "plan.pdf", size: rules.MAX_PDF_BYTES + 1 }), { error: "size" });
  assert.deepStrictEqual(rules.classifyPickedFile({ name: "a.png", size: rules.MAX_IMAGE_BYTES + 1 }), { error: "size" });
  assert.strictEqual(rules.base64Bytes("AAAA"), 3);
  assert.strictEqual(rules.base64Bytes("AA=="), 1);

  // The limits are the function's.
  const edgeRequest = fs.readFileSync(path.join(root, "supabase/functions/import-fitven/request.ts"), "utf8");
  const edgeImport = fs.readFileSync(path.join(root, "supabase/functions/import-fitven/import.ts"), "utf8");
  assert.ok(edgeRequest.includes("MAX_OFFICE_BYTES = 5 * 1024 * 1024") && rules.MAX_OFFICE_BYTES === 5 * 1024 * 1024);
  assert.ok(edgeRequest.includes(`"${rules.WORD_TYPE}"`) && edgeRequest.includes(`"${rules.SHEET_TYPE}"`));
  const edgeSource = fs.readFileSync(path.join(root, "supabase/functions/import-fitven/source.ts"), "utf8");
  for (const [, code] of /export type SourceCode =([^;]*);/.exec(edgeSource)[1].matchAll(/"(\w+)"/g)) {
    assert.ok(rules.IMPORT_ERROR_CODES.includes(code), `the app does not know ${code}`);
    assert.ok(code === "unreadable" || rules.importMessageFor(code).messageKey !== "aiImport.error.generic", `${code} says nothing`);
  }
  assert.ok(edgeRequest.includes(`MAX_TEXT_LENGTH = ${rules.MAX_TEXT_LENGTH.toLocaleString("en").replace(/,/g, "_")}`));
  const budget = Number(/TOTAL_BUDGET_MS = ([\d_]+)/.exec(edgeImport)[1].replace(/_/g, ""));
  assert.ok(rules.PARSE_TIMEOUT_MS > budget + 10000, "the app gives up before the function does, and an import is lost");

  // The request.
  const body = rules.buildParseBody({ input: { kind: "text", text: "  Bench 3x8  " }, now: new Date(2026, 11, 21, 23, 30), language: "da" });
  assert.deepStrictEqual(body, {
    action: "parse",
    input: { kind: "text", text: "Bench 3x8" },
    context: { localDate: "2026-12-21", language: "da" },
  });
  assert.strictEqual(rules.buildParseBody({ input: { kind: "text", text: "  " } }), null);

  // An address on its own is a link; with anything beside it, it is a text.
  for (const [text, url] of [
    ["https://example.dk/program?uge=1", "https://example.dk/program?uge=1"],
    [" <https://example.dk/> \n", "https://example.dk/"],
    ["http://example.dk/a", "https://example.dk/a"],
    ["HTTPS://Example.dk", "https://Example.dk"],
    ["www.example.dk/a", "https://www.example.dk/a"],
    ["example.dk", null],
    ["Squat", null],
    ["5x5", null],
    ["Se https://example.dk/", null],
    ["https://example.dk/\nhttps://example.dk/b", null],
    ["ftp://example.dk/a", null],
    ["https://localhost", null],
    [`https://example.dk/${"a".repeat(2000)}`, null],
    [null, null],
  ]) {
    assert.strictEqual(rules.linkOf(text), url, String(text).slice(0, 60));
  }
  assert.deepStrictEqual(rules.buildParseBody({ input: { kind: "text", text: " www.example.dk/a " } }).input, { kind: "link", url: "https://www.example.dk/a" });
  assert.strictEqual(rules.normalizeImportSource("example.dk/a"), "example.dk/a");
  assert.strictEqual(rules.normalizeImportSource({}), null);

  // The month's money used up is told as no imports left.
  assert.strictEqual(rules.normalizeImportUsage({ month: "2026-12", used: 1, limit: 3, available: false }).left, 0);
  assert.strictEqual(rules.normalizeImportUsage({ month: "2026-12", used: 1, limit: 3, available: true }).left, 2);

  // Failures.
  assert.deepStrictEqual(rules.classifyImportFailure({ status: 422, body: { error: "too_long" } }), { code: "too_long" });
  assert.deepStrictEqual(rules.classifyImportFailure({ status: 422, body: null }), { code: "unreadable" });
  assert.deepStrictEqual(rules.classifyImportFailure({ status: 429, body: { error: "quota_exceeded", usage: { month: "2026-12", used: 3, limit: 3 } } }), {
    code: "quota_exceeded",
    usage: { month: "2026-12", used: 3, limit: 3, left: 0 },
  });
  assert.deepStrictEqual(rules.classifyImportFailure({ status: 500, body: { error: "something new" } }), { code: "error" });
  for (const code of rules.IMPORT_ERROR_CODES) {
    assert.ok(rules.importMessageFor(code).messageKey.startsWith("aiImport.error."));
  }

  // Names: the catalog's spelling, case, hyphens, plurals and nicknames aside.
  const match = rules.createCatalogMatcher([
    { exercise_name: "Bench Press", nickname: "Bench" },
    { exercise_name: "Pull-Up", nickname: null },
  ]);
  assert.deepStrictEqual(match("bench press"), { name: "Bench Press", known: true });
  assert.deepStrictEqual(match("Bench"), { name: "Bench Press", known: true });
  assert.deepStrictEqual(match("Pull-ups"), { name: "Pull-Up", known: true });
  assert.deepStrictEqual(match("Pull Up"), { name: "Pull-Up", known: true });
  assert.deepStrictEqual(match(" Zercher Squat "), { name: "Zercher Squat", known: false });

  // Units.
  assert.strictEqual(rules.toKilograms(80, "kg"), 80);
  assert.strictEqual(rules.toKilograms(102.5, "kg"), 102.5);
  assert.strictEqual(rules.toKilograms(225, "lb"), 102);
  assert.strictEqual(rules.toKilograms(50, "lb"), 22.75);
  assert.strictEqual(rules.toKilograms(null, "lb"), null);

  // Sets, one row each.
  const rows = rules.expandImportSets(
    [set({ count: 1, warmup: true, weight: 40 }), set({ count: 2, reps: 5, amrap: true, percent_1rm: 77.5, weight: null, rpe: 8.5 })],
    "kg"
  );
  assert.deepStrictEqual(rows, [
    { set_number: 1, reps: 8, weight: 40, rm_percentage: null, rpe: null, set_type: "warmup", amrap: 0 },
    { set_number: 2, reps: 5, weight: null, rm_percentage: 78, rpe: 8.5, set_type: "amrap", amrap: 1 },
    { set_number: 3, reps: 5, weight: null, rm_percentage: 78, rpe: 8.5, set_type: "amrap", amrap: 1 },
  ]);
  assert.deepStrictEqual(JSON.parse(rules.visibleColumnsFor(rows)), {
    note: false, rest: true, set: true, reps: true, rpe: true, rm_percentage: true, weight: true, done: true,
  });
  assert.strictEqual(JSON.parse(rules.visibleColumnsFor(rows.slice(0, 1))).rpe, false);

  // A draft program starts on a Monday.
  assert.strictEqual(rules.nextMonday(new Date(2026, 11, 21)).getDate(), 21, "a Monday is its own next Monday");
  assert.strictEqual(rules.nextMonday(new Date(2026, 11, 22)).getDate(), 28);
  assert.strictEqual(rules.nextMonday(new Date(2026, 11, 27)).getDate(), 28);
  assert.strictEqual(rules.isoToAppDate("2026-03-04"), "04.03.2026");

  // What comes back is made safe to draw.
  assert.strictEqual(rules.normalizeImportResult({ kind: "poem" }), null);
  assert.strictEqual(rules.normalizeImportResult({ kind: "workouts", workouts: [{ label: "A", exercises: [] }] }), null);
  const odd = rules.normalizeImportResult({
    kind: "workouts",
    title: 7,
    unit: "stone",
    warnings: ["ok", 3, ""],
    workouts: [{ label: "", exercises: [{ name: "Row", sets: [{ count: 99, reps: "8" }] }] }],
  });
  assert.strictEqual(odd.unit, "kg");
  assert.deepStrictEqual(odd.warnings, ["ok"]);
  assert.strictEqual(odd.workouts[0].label, "Workout");
  assert.strictEqual(odd.workouts[0].exercises[0].sets[0].count, 20);
  assert.strictEqual(odd.workouts[0].exercises[0].sets[0].reps, null);

  // The numbers the preview shows.
  const program = {
    kind: "program",
    unit: "kg",
    program: {
      name: "Strength",
      blocks: [
        { focus: "Base", weeks: [{ repeat: 3, days: [{ weekday: "Monday", workouts: [push] }, { weekday: "Thursday", workouts: [pull] }] }] },
        { focus: null, weeks: [{ repeat: 1, days: [{ weekday: "Wednesday", workouts: [push] }] }] },
      ],
    },
  };
  assert.deepStrictEqual(rules.describeImport(program), { weeks: 4, workouts: 7, exercises: 11, sets: 41, firstDate: null, lastDate: null });

  // A program as a program file: seven days a week, repeats written out.
  const payload = rules.buildProgramPayload(program, {
    startDate: new Date(2026, 11, 28),
    matchName: match,
  });
  const tables = payload.tables;
  assert.strictEqual(payload.export_type, "fitapp_program");
  assert.deepStrictEqual(tables.Program, [{ id: 1, program_name: "Strength", start_date: "28.12.2026", status: "NOT_STARTED" }]);
  assert.deepStrictEqual(tables.Mesocycle.map((row) => [row.weeks, row.focus]), [[3, "Base"], [1, null]]);
  assert.strictEqual(tables.Microcycle.length, 4);
  assert.deepStrictEqual(tables.Microcycle.map((row) => [row.mesocycle_id, row.microcycle_number]), [[1, 1], [1, 2], [1, 3], [2, 1]]);
  assert.strictEqual(tables.Day.length, 28);
  assert.strictEqual(tables.Day[0].date, "28.12.2026");
  assert.strictEqual(tables.Day[27].date, "24.01.2027");
  assert.strictEqual(tables.workout_type_instance.length, 7);
  assert.deepStrictEqual(
    tables.workout_type_instance.slice(0, 2).map((row) => [row.label, row.date, row.workout_type]),
    [["Push A", "28.12.2026", "Resistance"], ["Pull A", "31.12.2026", "Resistance"]]
  );
  assert.strictEqual(tables.workout_type_instance[6].date, "20.01.2027", "the second block's Wednesday");
  assert.strictEqual(tables.exercise_instance[0].exercise_name, "Bench Press");
  assert.strictEqual(tables.set.length, 41);
}

/* ------------------------------------------------------- the call -- */

async function testCall() {
  invokeAnswer = { data: { result: { kind: "workouts", title: "Push", summary: "", unit: "kg", warnings: [], program: null, workouts: [push], history: [] }, usage: { month: "2026-12", used: 1, limit: 3 } }, error: null };
  const parsed = await importService.parseImport({ kind: "text", text: "Push day" }, { language: "da", now: new Date(2026, 11, 21) });

  assert.strictEqual(parsed.result.kind, "workouts");
  assert.deepStrictEqual(parsed.usage, { month: "2026-12", used: 1, limit: 3, left: 2 });
  assert.strictEqual(calls.invoke.at(-1).name, "import-fitven");
  assert.strictEqual(calls.invoke.at(-1).options.body.input.text, "Push day");

  const failing = (status, body) => ({
    data: null,
    error: { name: "FunctionsHttpError", context: { status, text: async () => JSON.stringify(body) } },
  });

  invokeAnswer = failing(422, { error: "too_long" });
  assert.deepStrictEqual(await importService.parseImport({ kind: "text", text: "x" }), { code: "too_long" });

  invokeAnswer = failing(403, { error: "consent_required" });
  assert.deepStrictEqual(await importService.parseImport({ kind: "text", text: "x" }), { code: "consent_required" });

  invokeAnswer = { data: { result: { kind: "program", program: { blocks: [] } } }, error: null };
  assert.deepStrictEqual(await importService.parseImport({ kind: "text", text: "x" }), { code: "unreadable" });

  invokeAnswer = () => {
    throw Object.assign(new Error("Network request failed"), { name: "TypeError" });
  };
  assert.deepStrictEqual(await importService.parseImport({ kind: "text", text: "x" }), { code: "offline" });

  invokeAnswer = { data: { usage: { month: "2026-12", used: 3, limit: 3 } }, error: null };
  assert.deepStrictEqual(await importService.getImportUsage(), { usage: { month: "2026-12", used: 3, limit: 3, left: 0 } });
}

/* ------------------------------------------------------- the saving -- */

async function testSaving() {
  // A program: a draft, on a Monday, as the Programs page knows them.
  {
    const db = createDatabase("ai-import-program");
    const result = rules.normalizeImportResult({
      kind: "program",
      title: "Strength",
      unit: "lb",
      warnings: [],
      program: {
        name: "Strength",
        blocks: [{ focus: "Base", weeks: [{ repeat: 2, days: [{ weekday: "Monday", workouts: [push] }, { weekday: "Thursday", workouts: [pull] }] }] }],
      },
      workouts: [],
      history: [],
    });
    const saved = await importService.saveImport(db, result, { startDate: new Date(2026, 11, 28) });

    assert.strictEqual(saved.kind, "program");
    assert.deepStrictEqual(one(db, "SELECT program_name, start_date, status FROM Program"), {
      program_name: "Strength",
      start_date: "28.12.2026",
      status: "NOT_STARTED",
    });
    assert.deepStrictEqual(one(db, "SELECT COUNT(*) AS n FROM Day"), { n: 14 });
    assert.deepStrictEqual(
      all(db, "SELECT label, started_from, done FROM Workout_Type_Instance ORDER BY workout_id"),
      [
        { label: "Push A", started_from: "program", done: 0 },
        { label: "Pull A", started_from: "program", done: 0 },
        { label: "Push A", started_from: "program", done: 0 },
        { label: "Pull A", started_from: "program", done: 0 },
      ]
    );
    assert.deepStrictEqual(
      all(db, "SELECT DISTINCT exercise_name, weight_mode FROM Exercise_Instance ORDER BY exercise_name"),
      [
        { exercise_name: "Bench Press", weight_mode: "total" },
        { exercise_name: "Pull-Up", weight_mode: "total" },
        { exercise_name: "Shoulder press (dumbbell)", weight_mode: "per_side" },
      ]
    );
    // 80 lb is 36.25 kg and 40 lb 18.25 (to the nearest quarter); the warm-up is a warm-up.
    assert.deepStrictEqual(
      all(db, `SELECT s.set_number, s.weight, s.reps, s.set_type FROM "Set" s JOIN Exercise_Instance e ON e.exercise_instance_id = s.exercise_instance_id WHERE e.exercise_name = 'Bench Press' AND e.workout_type_instance_id = 1 ORDER BY s.set_number`),
      [
        { set_number: 1, weight: 18.25, reps: 10, set_type: "warmup" },
        { set_number: 2, weight: 36.25, reps: 6, set_type: "working" },
        { set_number: 3, weight: 36.25, reps: 6, set_type: "working" },
        { set_number: 4, weight: 36.25, reps: 6, set_type: "working" },
        { set_number: 5, weight: 36.25, reps: 6, set_type: "working" },
      ]
    );
    assert.ok(all(db, "SELECT needs_sync FROM Workout_Type_Instance").every((row) => row.needs_sync === 1), "the program would not reach the cloud");
  }

  // Workouts to do: on today, not done, with every set waiting.
  {
    const db = createDatabase("ai-import-workouts");
    const result = rules.normalizeImportResult({ kind: "workouts", title: "", unit: "kg", warnings: [], workouts: [push, pull] });
    const saved = await importService.saveImport(db, result, { now: new Date(2026, 11, 21, 9) });

    assert.deepStrictEqual(saved, { kind: "workouts", count: 2 });
    assert.deepStrictEqual(all(db, "SELECT date, Weekday, program_id FROM Day"), [{ date: "21.12.2026", Weekday: "Monday", program_id: null }]);
    assert.deepStrictEqual(
      all(db, "SELECT label, workout_type, date, done, started_from FROM Workout_Type_Instance ORDER BY workout_id"),
      [
        { label: "Push A", workout_type: "Resistance", date: "21.12.2026", done: 0, started_from: "other" },
        { label: "Pull A", workout_type: "Resistance", date: "21.12.2026", done: 0, started_from: "other" },
      ]
    );
    assert.deepStrictEqual(one(db, `SELECT COUNT(*) AS n, SUM(done) AS done FROM "Set"`), { n: 11, done: 0 });

    // Not started: no clock, so no "has started a workout" push to followers
    // (send-workout-started-notification fires on a workout with a clock).
    assert.ok(
      all(db, "SELECT is_active, timer_start FROM Workout_Type_Instance").every((row) => !row.is_active && row.timer_start == null),
      "an imported workout looks started"
    );

    // And the Train tab's library lists them, where they are started from.
    const programRepository = loadAppModule("src/Repository/programRepository.js");
    const library = await programRepository.getWorkoutLibrary(db);
    assert.deepStrictEqual(library.map((row) => row.label).sort(), ["Pull A", "Push A"]);
  }

  // History: done, each on its own day, set by set.
  {
    const db = createDatabase("ai-import-history");
    const result = rules.normalizeImportResult({
      kind: "history",
      title: "",
      unit: "kg",
      warnings: [],
      history: [
        { date: "2026-11-30", workout: push },
        { date: "2026-12-03", workout: pull },
        { date: "2026-12-03", workout: push },
      ],
    });
    const saved = await importService.saveImport(db, result);

    assert.deepStrictEqual(saved, { kind: "history", count: 3 });
    assert.deepStrictEqual(all(db, "SELECT date, Weekday, done FROM Day ORDER BY day_id"), [
      { date: "30.11.2026", Weekday: "Monday", done: 1 },
      { date: "03.12.2026", Weekday: "Thursday", done: 1 },
    ]);
    assert.ok(all(db, "SELECT done FROM Workout_Type_Instance").every((row) => row.done === 1));
    assert.deepStrictEqual(one(db, `SELECT COUNT(*) AS n, SUM(done) AS done, SUM(personal_record) AS records FROM "Set"`), { n: 19, done: 19, records: 0 });
    assert.ok(all(db, "SELECT done FROM Exercise_Instance").every((row) => row.done === 1));
  }

  // A failure half way leaves nothing behind.
  {
    const db = createDatabase("ai-import-rollback");
    let sets = 0;
    db.failOn = (sql) => /INSERT INTO "Set"/.test(sql) && ++sets === 6;
    const result = rules.normalizeImportResult({
      kind: "history",
      title: "",
      unit: "kg",
      warnings: [],
      history: [{ date: "2026-11-30", workout: push }, { date: "2026-12-03", workout: pull }],
    });

    await assert.rejects(importService.saveImport(db, result), /disk full/);
    assert.deepStrictEqual(one(db, "SELECT COUNT(*) AS n FROM Workout_Type_Instance"), { n: 0 });
    assert.deepStrictEqual(one(db, "SELECT COUNT(*) AS n FROM Day"), { n: 0 });
    assert.deepStrictEqual(one(db, `SELECT COUNT(*) AS n FROM "Set"`), { n: 0 });
  }
}

/* -------------------------------------------- the screen's words -- */

function testWords() {
  const en = loadAppModule("src/Localization/locales/en/aiImport.js").default;
  const read = (object, key) => key.split(".").reduce((value, part) => value?.[part], object);

  for (const code of rules.IMPORT_ERROR_CODES) {
    const key = rules.importMessageFor(code).messageKey.replace(/^aiImport\./, "");
    assert.ok(typeof read(en, key) === "string", `no words for ${code}`);
  }

  for (const error of ["type", "excel", "size", "tooLong", "read", "permission"]) {
    assert.ok(typeof en.pick[error] === "string", `no words for a picked file's ${error}`);
  }
}

/* --------------------------------------------------- the ways in -- */

function testEntryPoints() {
  const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
  const opens = 'navigation.navigate("ImportPage")';

  assert.ok(read("App.js").includes('name="ImportPage"'), "ImportPage is not a screen");
  assert.ok(
    read("src/Pages/ExerciseLibraryPage/Components/TrainTools/TrainTools.js").includes(opens),
    "the Train tab does not open ImportPage"
  );

  // The plus on Programs: the AI import comes first, closes the sheet before
  // it opens the page, and the row for FitVen's own file is still there.
  const programs = read("src/Pages/ProgramPage/ProgramPage.js");
  const sheet = programs.slice(programs.indexOf("<ThemedBottomSheet\n"));
  const ai = sheet.indexOf(opens);

  assert.ok(ai > 0, "the sheet on Programs does not open ImportPage");
  assert.ok(/setOptionsBottomSheetVisible\(false\);\s*navigation\.navigate\("ImportPage"\)/.test(sheet), "the sheet stays open behind ImportPage");
  assert.ok(ai < sheet.indexOf("handleImportProgram()"), "Import with AI is not the first row");
  assert.ok(sheet.includes('t("programs.list.import")') && sheet.includes('t("programs.list.createNew")'), "a row is gone from the sheet");
}

(async () => {
  await testRules();
  await testCall();
  await testSaving();
  testWords();
  testEntryPoints();
  console.log("Import with AI, the app: picking, the call, names, units, and saving a program, workouts and history (all or nothing) all hold.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
