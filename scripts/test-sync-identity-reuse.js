// Covers a phone whose database started over, and the cloud rows it took over.
//
// "Quick start adds a lot of extra sets." A phone that lost its database (a
// reinstall, the account on a new phone) numbers its rows 1, 2, 3 again. The
// cloud already holds the old phone's rows, and each one remembers the local
// id it had there (local_set_id, local_exercise_instance_id, ...). An upload
// looks for its cloud row by cloud id, then by sync id, and last by that local
// id - and the last step took the old phone's row with the same number,
// whatever its sync id. So every new exercise and set written after the reset
// overwrote an old one from months before: the old workouts lost their
// exercises, and the old sets still hanging on a taken-over exercise came
// into the new workout the next time it was opened or repeated. A queued
// delete looked its row up the same way, and could delete an old one.
//
// A match on a local id now counts only when the sync ids agree, or one of
// them is unknown (a row from before rows had sync ids). This runs the real
// upload and delete against a small in-memory cloud, and checks that every
// pull-side match on a local id is held to the same rule.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");

/* ------------------------------------------------------------ the cloud -- */

const USER_ID = "user-identity-reuse";

const sameValue = (left, right) =>
  left === right ||
  (left !== null &&
    left !== undefined &&
    right !== null &&
    right !== undefined &&
    String(left) === String(right));

// The cloud's unique indexes on a person's local numbers, as the live
// database has them (pg_indexes, 22 Dec 2026). "set" has none.
const UNIQUE_LOCAL_NUMBER = {
  workout_type_instance: ["local_workout_type_instance_id", "workout_user_local_unique"],
  exercise_instance: ["local_exercise_instance_id", "exercise_instance_user_local_unique"],
  Day: ["local_day_id", "day_user_local_unique"],
};

/** Supabase's query builder over plain arrays, as much of it as the upload uses. */
function createCloud() {
  const tables = new Map();
  let nextId = 1000;
  const writes = [];
  const refusal = [];

  // Postgres' answer when a write would give two of a person's rows one number.
  function clash(table, row, exceptId = null) {
    const [column, index] = UNIQUE_LOCAL_NUMBER[table] ?? [];

    if (!column || row[column] === null || row[column] === undefined) return null;

    const taken = rowsOf(table).some(
      (other) =>
        other.id !== exceptId &&
        other.user_id === row.user_id &&
        other[column] !== null &&
        sameValue(other[column], row[column])
    );

    return taken
      ? {
          code: "23505",
          message: `duplicate key value violates unique constraint "${index}"`,
          details: `Key (user_id, ${column})=(${row.user_id}, ${row[column]}) already exists.`,
        }
      : null;
  }

  const rowsOf = (table) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table);
  };

  async function execute(table, state) {
    const matches = (row) => state.filters.every((test) => test(row));
    let result = [];

    if (state.op === "insert" || state.op === "update") {
      writes.push({ table, op: state.op, payload: { ...state.payload } });
    }

    if (state.op === "insert") {
      const error =
        refusal.shift() ?? [].concat(state.payload).map((payload) => clash(table, payload)).find(Boolean);
      if (error) return { data: null, error };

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
      const error = result.map((row) => clash(table, { ...row, ...state.payload }, row.id)).find(Boolean);
      if (error) return { data: null, error };
      result.forEach((row) => Object.assign(row, state.payload));
    } else if (state.op === "upsert") {
      result = [];
    } else {
      result = rowsOf(table).filter(matches);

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
    const state = { op: "select", filters: [], orders: [], limit: null, single: null, payload: null };
    const builder = {
      select: () => builder,
      eq(column, value) {
        state.filters.push((row) => sameValue(row[column], value));
        return builder;
      },
      in(column, values) {
        state.filters.push((row) => values.some((value) => sameValue(row[column], value)));
        return builder;
      },
      is(column, value) {
        state.filters.push((row) => (row[column] ?? null) === value);
        return builder;
      },
      gt(column, value) {
        state.filters.push((row) => row[column] > value);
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
      upsert(payload) {
        Object.assign(state, { op: "upsert", payload });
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
    seed(table, row) {
      rowsOf(table).push({
        is_deleting: false,
        delete_requested_at: null,
        deleted_at: null,
        local_watchers: 0,
        user_id: USER_ID,
        ...row,
      });
    },
    rows: (table) => rowsOf(table).map((row) => ({ ...row })),
    writes: () => writes.map((write) => ({ ...write })),
    refuseNextInsert: (error) => refusal.push(error),
    reset: () => {
      tables.clear();
      writes.length = 0;
      refusal.length = 0;
    },
  };
}

const cloud = createCloud();

loadAppModule.stubModule("@supabase/supabase-js", {
  createClient: () => ({
    auth: {
      getSession: async () => ({ data: { session: { user: { id: USER_ID } } }, error: null }),
      getUser: async () => ({ data: { user: { id: USER_ID } }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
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

loadAppModule.stubModule("expo-notifications", { setNotificationHandler() {}, getPermissionsAsync: async () => ({ status: "denied" }) });
loadAppModule.stubModule("expo-location", { getForegroundPermissionsAsync: async () => ({ granted: false }) });

const { syncIdsAllowSameRecord } = loadAppModule("src/Utils/syncUtils.js");
const { acceptNumberMatch } = loadAppModule("src/Services/cloudSync/takenCloudRows.js");
const { syncDirtyLocalRowToCloud, applyQueuedCloudDelete, SET_CLOUD_SYNC_SELECT } =
  loadAppModule("src/Services/cloudSync/cloudSyncShared.js");
const WORKOUT_SELECT =
  "id, local_workout_type_instance_id, sync_id, sync_version, deleted_at, label";

/* ----------------------------------------------------------- the rule -- */

assert.strictEqual(syncIdsAllowSameRecord("a", "a"), true, "the same sync id is the same record");
assert.strictEqual(syncIdsAllowSameRecord("a", "b"), false, "two sync ids are two records");
assert.strictEqual(syncIdsAllowSameRecord("a", null), true, "an unknown sync id does not rule a match out");
assert.strictEqual(syncIdsAllowSameRecord(null, "b"), true, "an unknown sync id does not rule a match out");
assert.strictEqual(syncIdsAllowSameRecord(" a ", "a"), true, "sync ids are compared trimmed");
assert.strictEqual(syncIdsAllowSameRecord("", "b"), true, "an empty sync id is an unknown one");

// By its number a pull finds only a row nothing else is known about.
const matches = (localRow, cloudRow) => acceptNumberMatch(localRow, cloudRow, "set") === localRow;
assert.ok(matches({ sync_id: "a" }, { id: 1, sync_id: "a" }));
assert.ok(!matches({ sync_id: "a" }, { id: 1, sync_id: "b" }));
assert.ok(!matches({ sync_id: "a" }, { id: 1, sync_id: null }), "an old row without a sync id is not known to be this one");
assert.ok(matches({ sync_id: null }, { id: 1, sync_id: "a" }));
assert.ok(matches({ sync_id: null, cloud_set_id: 1 }, { id: 1, sync_id: null }));
assert.ok(!matches({ sync_id: null, cloud_set_id: 2 }, { id: 1, sync_id: null }), "it came from another cloud row");
assert.strictEqual(acceptNumberMatch(undefined, { id: 1, sync_id: "a" }, "set"), null);

/* ------------------------------------------------------------ uploads -- */

const OLD_SET = {
  id: 2469,
  local_set_id: 7,
  sync_id: "old-phone-set",
  sync_version: 1782950000,
  cloud_exercise_instance_id: 10949,
  set_number: 1,
  weight: 92.5,
  reps: 5,
  done: 0,
};

function uploadNewSet({ syncId = "new-phone-set", localSetId = 7, weight = 100 } = {}) {
  return syncDirtyLocalRowToCloud({
    tableName: "set",
    selectColumns: SET_CLOUD_SYNC_SELECT,
    userId: USER_ID,
    localEntity: { sync_version: 1797000000 },
    payload: {
      user_id: USER_ID,
      local_set_id: localSetId,
      sync_id: syncId,
      sync_version: 1797000000,
      cloud_exercise_instance_id: 11500,
      set_number: 1,
      weight,
      reps: 3,
      done: 1,
    },
    cloudId: null,
    syncId,
    legacyLocalId: localSetId,
    legacyLocalIdColumn: "local_set_id",
  });
}

async function run() {
  // A new set whose local id the old phone also used: a row of its own.
  cloud.reset();
  cloud.seed("set", OLD_SET);
  {
    const result = await uploadNewSet();
    const rows = cloud.rows("set");
    const old = rows.find((entry) => entry.id === OLD_SET.id);

    assert.strictEqual(result.uploaded, true);
    assert.notStrictEqual(result.cloudRecord.id, OLD_SET.id, "the new set took over the old phone's set");
    assert.strictEqual(rows.length, 2, "the new set was not added next to the old one");
    assert.strictEqual(old.sync_id, "old-phone-set", "the old set's sync id was overwritten");
    assert.strictEqual(old.weight, 92.5, "the old set's weight was overwritten");
    assert.strictEqual(old.cloud_exercise_instance_id, 10949, "the old set was moved to the new exercise");
  }

  // The same set uploaded again finds its own row by sync id, not a new one.
  {
    const result = await uploadNewSet({ weight: 102.5 });

    assert.strictEqual(cloud.rows("set").length, 2, "an upload of a set that is already up added another row");
    assert.strictEqual(result.cloudRecord.weight, 102.5);
  }

  // An old row in the cloud without a sync id is not known to be this one, since
  // every phone counts from one. This expected the opposite until a phone that
  // started over wrote new sets over the old ones that way.
  cloud.reset();
  cloud.seed("set", { ...OLD_SET, sync_id: null });
  {
    const result = await uploadNewSet();
    const old = cloud.rows("set").find((entry) => entry.id === OLD_SET.id);

    assert.strictEqual(cloud.rows("set").length, 2, "a new set took over an old one without a sync id");
    assert.notStrictEqual(result.cloudRecord.id, OLD_SET.id);
    assert.strictEqual(old.weight, 92.5);
  }

  // Only when this phone's own row has none either is the number all there is.
  cloud.reset();
  cloud.seed("set", { ...OLD_SET, sync_id: null });
  {
    const result = await uploadNewSet({ syncId: null });

    assert.strictEqual(cloud.rows("set").length, 1, "a row from before sync ids was not matched by its local id");
    assert.strictEqual(result.cloudRecord.id, OLD_SET.id);
  }

  // The cloud holds the old phone's row first and this phone's own row after
  // it, both with local id 7: the upload finds its own.
  cloud.reset();
  cloud.seed("set", OLD_SET);
  cloud.seed("set", { ...OLD_SET, id: 4076, sync_id: "new-phone-set", weight: 100 });
  {
    const result = await uploadNewSet({ weight: 105 });
    const old = cloud.rows("set").find((entry) => entry.id === OLD_SET.id);

    assert.strictEqual(cloud.rows("set").length, 2);
    assert.strictEqual(result.cloudRecord.id, 4076);
    assert.strictEqual(old.weight, 92.5, "the old phone's row was written over");
  }

  /* ------------------------------------- the cloud's unique local numbers -- */

  // The live cloud allows one row per person and local number on every table
  // but "set". Before this fix the takeover never inserted, so it never met
  // that rule; now a new row whose number is taken gets a spare one instead of
  // an upload that fails.
  const OLD_WORKOUT = {
    id: 5120,
    local_workout_type_instance_id: 7,
    sync_id: "old-phone-workout",
    sync_version: 1782950000,
    label: "Legs (July)",
  };
  const uploadWorkout = ({ label = "Push", cloudId = null, legacyLocalId = 7, number = 7 } = {}) =>
    syncDirtyLocalRowToCloud({
      tableName: "workout_type_instance",
      selectColumns: WORKOUT_SELECT,
      userId: USER_ID,
      localEntity: { sync_version: 1797000000 },
      payload: {
        user_id: USER_ID,
        local_workout_type_instance_id: number,
        sync_id: "new-phone-workout",
        sync_version: 1797000000,
        label,
      },
      cloudId,
      syncId: "new-phone-workout",
      legacyLocalId,
      legacyLocalIdColumn: "local_workout_type_instance_id",
    });

  cloud.reset();
  cloud.seed("workout_type_instance", OLD_WORKOUT);
  {
    const result = await uploadWorkout();
    const rows = cloud.rows("workout_type_instance");
    const mine = rows.find((entry) => entry.sync_id === "new-phone-workout");
    const old = rows.find((entry) => entry.id === OLD_WORKOUT.id);

    assert.strictEqual(result.uploaded, true, "a new workout whose number is taken did not reach the cloud");
    assert.strictEqual(rows.length, 2);
    assert.ok(mine.local_workout_type_instance_id < 0, "the new workout was not given a spare number");
    assert.strictEqual(old.local_workout_type_instance_id, 7);
    assert.strictEqual(old.label, "Legs (July)", "the old workout was written over");
    assert.strictEqual(
      cloud.writes().filter((write) => write.op === "insert").length,
      1,
      "the lookup saw the number was taken, and still tried it first"
    );
  }

  // The next upload of it finds it by sync id and leaves its number alone:
  // the phone still sends 7, which is the old workout's.
  {
    const result = await uploadWorkout({ label: "Push (edited)" });
    const mine = cloud.rows("workout_type_instance").find((entry) => entry.sync_id === "new-phone-workout");
    const update = cloud.writes().at(-1);

    assert.strictEqual(result.uploaded, true, "an edit of a workout with a spare number failed");
    assert.strictEqual(mine.label, "Push (edited)");
    assert.ok(mine.local_workout_type_instance_id < 0, "the spare number was changed back");
    assert.strictEqual(update.op, "update");
    assert.ok(!("local_workout_type_instance_id" in update.payload), "an update sent the number again");
  }

  // A clash the lookup could not see (another upload got there first) is met
  // with a spare number too.
  cloud.reset();
  cloud.seed("workout_type_instance", OLD_WORKOUT);
  {
    const result = await uploadWorkout({ legacyLocalId: null });
    const inserts = cloud.writes().filter((write) => write.op === "insert");

    assert.strictEqual(result.uploaded, true);
    assert.strictEqual(inserts.length, 2, "the clash was not tried again with a spare number");
    assert.strictEqual(inserts[0].payload.local_workout_type_instance_id, 7);
    assert.ok(inserts[1].payload.local_workout_type_instance_id < 0);
  }

  // A cloud row without a number (from before numbers were kept) is given
  // this phone's - unless that one is taken, and then it is left without.
  cloud.reset();
  cloud.seed("workout_type_instance", OLD_WORKOUT);
  cloud.seed("workout_type_instance", {
    id: 6000,
    local_workout_type_instance_id: null,
    sync_id: "new-phone-workout",
    sync_version: 1,
    label: "Push",
  });
  {
    const result = await uploadWorkout({ label: "Push (edited)" });
    const mine = cloud.rows("workout_type_instance").find((entry) => entry.id === 6000);

    assert.strictEqual(result.uploaded, true, "an edit failed on the number it may not have");
    assert.strictEqual(mine.label, "Push (edited)");
    assert.strictEqual(mine.local_workout_type_instance_id, null);
  }

  // Any other refusal is not a number to replace: it is thrown, as before,
  // and not tried again.
  cloud.reset();
  cloud.refuseNextInsert({
    code: "23505",
    message: 'duplicate key value violates unique constraint "workout_user_sync_unique"',
    details: "Key (user_id, sync_id)=(user-identity-reuse, new-phone-workout) already exists.",
  });
  {
    await assert.rejects(uploadWorkout(), (error) => error.code === "23505", "another refusal was swallowed");
    assert.strictEqual(cloud.writes().filter((write) => write.op === "insert").length, 1, "another refusal was tried again");
  }

  /* ------------------------------------- a pulled block or week, its id -- */

  // A mesocycle or microcycle from the cloud takes the cloud's local number as
  // its id on the phone. With the guard above, a cloud row whose number this
  // phone already uses for another row (a database that started over) is no
  // longer paired with it, and a spare number is negative: both get an id of
  // their own, or the insert fails and with it the whole pull.
  {
    const { DatabaseSync } = require("node:sqlite");
    const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
    const { syncMesocyclesWithCloud } = loadAppModule("src/Services/cloudSync/mesocycleSync.js");
    const { syncMicrocyclesWithCloud } = loadAppModule("src/Services/cloudSync/microcycleSync.js");
    const sqlite = new DatabaseSync(":memory:");
    const bind = (params) => (Array.isArray(params) ? params : params === undefined ? [] : [params]).map((value) => (value === undefined ? null : value));
    const db = {
      databasePath: "sync-identity-pull",
      async execAsync(sql) {
        sqlite.exec(sql);
      },
      async runAsync(sql, params) {
        const result = sqlite.prepare(sql).run(...bind(params));
        return { lastInsertRowId: Number(result.lastInsertRowid), changes: Number(result.changes) };
      },
      async getAllAsync(sql, params) {
        return sqlite.prepare(sql).all(...bind(params)).map((entry) => ({ ...entry }));
      },
      async getFirstAsync(sql, params) {
        const entry = sqlite.prepare(sql).get(...bind(params));
        return entry ? { ...entry } : null;
      },
      async isInTransactionAsync() {
        return Boolean(sqlite.isTransaction);
      },
    };
    sqlite.exec(programSchemaSql);

    // This phone: one program, its own block 3 and week 3, all up already
    // (the block with a spare number, as the upload above gives it).
    sqlite.exec(`
      INSERT INTO Program (program_id, cloud_program_id, remote_local_program_id, sync_id, sync_version, program_name, start_date, status, needs_sync)
        VALUES (1, 50, 1, 'program', 5, 'Strength', '05.01.2026', 'ACTIVE', 0);
      INSERT INTO Mesocycle (mesocycle_id, cloud_mesocycle_id, remote_local_mesocycle_id, sync_id, sync_version, program_id, mesocycle_number, weeks, needs_sync)
        VALUES (3, 900, -5, 'new-block', 5, 1, 1, 1, 0);
      INSERT INTO Microcycle (microcycle_id, cloud_microcycle_id, sync_id, sync_version, mesocycle_id, microcycle_number, needs_sync)
        VALUES (3, 950, 'new-week', 5, 3, 1, 0);
    `);

    cloud.reset();
    cloud.seed("Program", { id: 50, local_program_id: 1, sync_id: "program", sync_version: 5, program_name: "Strength", start_date: "05.01.2026", status: "ACTIVE" });
    const block = (id, number, syncId, mesocycleNumber) => ({
      id, local_mesocycle_id: number, sync_id: syncId, sync_version: 5, cloud_program_id: 50, mesocycle_number: mesocycleNumber, weeks: 1, focus: "Base", done: false,
    });
    cloud.seed("Mesocycle", block(800, 3, "old-phone-block", 2));
    cloud.seed("Mesocycle", block(900, -5, "new-block", 1));
    cloud.seed("Mesocycle", block(901, -77, "other-phone-block", 3));
    const week = (id, number, syncId, cloudMesocycleId) => ({
      id, local_microcycle_id: number, sync_id: syncId, sync_version: 5, cloud_mesocycle_id: cloudMesocycleId, microcycle_number: 1, focus: "Base", done: false,
    });
    cloud.seed("Microcycle", week(950, 3, "new-week", 900));
    cloud.seed("Microcycle", week(960, 3, "old-phone-week", 800));
    cloud.seed("Microcycle", week(961, -41, "other-phone-week", 901));

    await syncMesocyclesWithCloud(db);
    await syncMicrocyclesWithCloud(db);

    const blocks = sqlite.prepare("SELECT mesocycle_id, remote_local_mesocycle_id, sync_id FROM Mesocycle ORDER BY sync_id").all().map((entry) => ({ ...entry }));
    const mine = blocks.find((entry) => entry.sync_id === "new-block");
    const oldBlock = blocks.find((entry) => entry.sync_id === "old-phone-block");
    const otherBlock = blocks.find((entry) => entry.sync_id === "other-phone-block");

    assert.strictEqual(blocks.length, 3, "a block from the cloud did not come down");
    assert.strictEqual(mine.mesocycle_id, 3, "this phone's own block changed id");
    assert.ok(oldBlock.mesocycle_id > 3, "the old phone's block 3 was not given an id of its own");
    assert.strictEqual(oldBlock.remote_local_mesocycle_id, 3, "the old block forgot its cloud number");
    assert.ok(otherBlock.mesocycle_id > 0, "a spare number became an id");
    assert.strictEqual(otherBlock.remote_local_mesocycle_id, -77);

    const weeks = sqlite.prepare("SELECT microcycle_id, mesocycle_id, sync_id FROM Microcycle ORDER BY sync_id").all().map((entry) => ({ ...entry }));
    const oldWeek = weeks.find((entry) => entry.sync_id === "old-phone-week");
    const otherWeek = weeks.find((entry) => entry.sync_id === "other-phone-week");

    assert.strictEqual(weeks.length, 3, "a week from the cloud did not come down");
    assert.strictEqual(weeks.find((entry) => entry.sync_id === "new-week").microcycle_id, 3);
    assert.ok(oldWeek.microcycle_id > 3, "the old phone's week 3 was not given an id of its own");
    assert.strictEqual(oldWeek.mesocycle_id, oldBlock.mesocycle_id, "the old week hangs on the wrong block");
    assert.ok(otherWeek.microcycle_id > 0, "a spare number became an id");
    assert.strictEqual(otherWeek.mesocycle_id, otherBlock.mesocycle_id);
    assert.strictEqual(
      sqlite.prepare("SELECT COUNT(*) AS n FROM Day WHERE microcycle_id = ?").get(oldWeek.microcycle_id).n,
      7,
      "the old week's days hang on another id"
    );
  }

  /* ----------------------------------------------------- queued deletes -- */

  // Deleting this phone's set 7, which never reached the cloud, leaves the old
  // phone's set 7 alone.
  cloud.reset();
  cloud.seed("set", OLD_SET);
  {
    const deleted = await applyQueuedCloudDelete({
      tableName: "set",
      selectColumns: SET_CLOUD_SYNC_SELECT,
      userId: USER_ID,
      cloudId: null,
      syncId: "new-phone-set",
      legacyLocalId: 7,
      legacyLocalIdColumn: "local_set_id",
      deletedAt: "2026-12-21T10:00:00.000Z",
      syncVersion: 1797000000,
    });
    const old = cloud.rows("set")[0];

    assert.strictEqual(deleted, false, "a delete of another phone's set went through");
    assert.strictEqual(old.deleted_at, null, "the old phone's set was deleted");
    assert.strictEqual(old.is_deleting, false, "the old phone's set was marked deleting");
  }

  /* ------------------------------------------------------- the pull side -- */

  // Every match on a local id where a cloud row is paired with a phone row
  // goes through acceptNumberMatch. Checked against the source, since a new
  // `?? localXByLocalId.get(...)` line would bring the bug back silently.
  const pullFiles = [
    ["src", "Services", "cloudSync", "daySync.js"],
    ["src", "Services", "cloudSync", "exerciseInstanceSync.js"],
    ["src", "Services", "cloudSync", "mesocycleSync.js"],
    ["src", "Services", "cloudSync", "microcycleSync.js"],
    ["src", "Services", "cloudSync", "programSync.js"],
    ["src", "Services", "cloudSync", "setSync.js"],
    ["src", "Services", "cloudSync", "workoutTypeInstanceSync.js"],
    ["src", "Services", "weightliftingService.js"],
  ];
  let guardedMatches = 0;

  for (const parts of pullFiles) {
    const source = read(...parts);
    const lines = source.split(/\r?\n/);

    lines.forEach((line, index) => {
      if (!/local\w+By(?:RemoteLocal|Local)Id\.get\(/.test(line)) return;

      const context = [lines[index - 1] ?? "", line].join("\n");

      assert.ok(
        /acceptNumberMatch\(/.test(context),
        `${parts.join("/")}:${index + 1} matches a cloud row to a phone row by local id without checking the sync ids`
      );
      guardedMatches += 1;
    });
  }

  assert.ok(guardedMatches >= 16, `only ${guardedMatches} pull-side local-id matches were found; the check is reading the wrong code`);

  // The workout hydration (opening, quick start, repeat) matches by sync id
  // before any local id, as the sync passes do.
  const weightlifting = read("src", "Services", "weightliftingService.js");
  assert.ok(/localExercisesBySyncId\.get\(cloudExerciseSyncId\)/.test(weightlifting), "the hydration does not match exercises by sync id");
  assert.ok(/localSetsBySyncId\.get\(cloudSetSyncId\)/.test(weightlifting), "the hydration does not match sets by sync id");

  console.log("sync identity reuse: ok");
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
