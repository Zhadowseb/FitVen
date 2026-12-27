#!/usr/bin/env node
// A delete takes only its own rows with it, on this phone, on the person's
// other phone and in the cloud - and an ordinary delete still goes completely.
//
// The damage it guards against: an older build let a newer workout take over an
// older one's cloud row. The older one's exercises and sets still lie under
// that row, so "everything under the deleted row" was the older workout too.
//
// Real services, one SQLite database per phone and one in-memory cloud
// (lib/syncPhones.js). All names, dates and numbers are made up.

const assert = require("assert");
const {
  WATCHERS, cloud, cloudRow, enqueueSync, failNextWrite, fullSync, load,
  localExercises, localNames, startPhone, programService, requestCount, rows,
  seedWorkout, settle, usePhone, weightliftingService,
} = require("./lib/syncPhones");
const { isConfirmedCloudDelete } = load("src/Utils/syncUtils.js");

console.info = console.warn = () => {};

const OLD = 11;
const RECENT = 12;
const OLD_EXERCISES = ["Exercise B 10", "Exercise C 5"];
const now = () => Math.floor(Date.now() / 1000);

async function sync(name, db, times = 1) {
  usePhone(name);
  for (let round = 0; round < times; round += 1) {
    await fullSync(db);
    await settle();
  }
}

const local = (db, sql, ...params) => db.sqlite.prepare(sql).all(...params);
const workoutBy = (db, syncId) =>
  local(db, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE sync_id = ?", syncId)[0]?.id;
const oldNames = (db) => (workoutBy(db, `w${OLD}`) ? localNames(db, workoutBy(db, `w${OLD}`)) : "gone");
const oldInCloud = () =>
  [21, 22, 101, 102].every((id, index) => {
    const row = cloudRow(index < 2 ? "exercise_instance" : "set", id);
    return row && !row.is_deleting && !row.deleted_at;
  });

/** Two phones with the old and the recent workout. */
async function twoPhones() {
  cloud.tables = {};
  seedWorkout({ id: OLD, number: 3, date: "2030-01-01", exercises: [[21, "Exercise B", 10], [22, "Exercise C", 5]] });
  seedWorkout({ id: RECENT, number: 40, date: "2030-01-02", exercises: [[24, "Exercise A", 30], [25, "Exercise B", 20]] });
  const A = await startPhone();
  const B = await startPhone();
  await sync("A", A);
  await sync("B", B);
  usePhone("A");
  return { A, B };
}

async function quickStart(db) {
  const { workout_id: id } = await programService.copyWorkoutToStandaloneDate(db, {
    workoutId: workoutBy(db, `w${RECENT}`),
    date: new Date(),
    startedFrom: "recent",
  });
  await settle();
  return id;
}

const cloudIdOf = (db, workoutId) =>
  local(db, "SELECT cloud_workout_type_instance_id AS id FROM Workout_Type_Instance WHERE workout_id = ?", workoutId)[0].id;

/** Today's workout, in the old workout's cloud row (and its day in the old day's), as an older build left it. */
async function takenOver({ day = false } = {}) {
  const phones = await twoPhones();
  const { A } = phones;
  const today = await quickStart(A);
  const own = cloudIdOf(A, today);
  const move = (table, from, to, number, children, key) => {
    const mine = cloudRow(table, from);
    cloud.tables[table] = rows(table).filter((row) => row !== mine);
    const watchers = cloudRow(table, to).local_watchers;
    Object.assign(cloudRow(table, to), mine, { id: to, local_watchers: watchers, ...number });
    rows(children).filter((row) => row[key] === from).forEach((row) => { row[key] = to; });
  };

  if (day) {
    const ownDay = cloudRow("workout_type_instance", own).cloud_day_id;
    move("Day", ownDay, OLD, {}, "workout_type_instance", "cloud_day_id");
    A.sqlite.prepare("UPDATE Day SET cloud_id = NULL, cloud_day_id = ? WHERE cloud_day_id = ?").run(OLD, ownDay);
  }

  move("workout_type_instance", own, OLD, { local_workout_type_instance_id: 3 }, "exercise_instance", "cloud_workout_type_instance_id");
  A.sqlite
    .prepare("UPDATE Workout_Type_Instance SET cloud_id = NULL, cloud_workout_type_instance_id = ?, remote_local_workout_type_instance_id = 3 WHERE workout_id = ?")
    .run(OLD, today);
  return { ...phones, today };
}

/** What a build before this one did to the cloud: the row itself, then everything under it by position. */
function deletedByAnOlderBuild(table, id, { release = [] } = {}) {
  const at = new Date().toISOString();
  const mark = { is_deleting: true, deleted_at: at, delete_requested_at: at, last_updated: at };
  const under = {
    workout_type_instance: ["exercise_instance", "cloud_workout_type_instance_id"],
    exercise_instance: ["set", "cloud_exercise_instance_id"],
  };
  const walk = (parentTable, parentId) => {
    const [child, key] = under[parentTable] ?? [];
    for (const row of child ? rows(child).filter((candidate) => candidate[key] === parentId) : []) {
      Object.assign(row, mark);
      walk(child, row.id);
      drop(child, row.id);
    }
  };
  const drop = (entity, entityId) => {
    cloud.tables[WATCHERS] = rows(WATCHERS).filter(
      (row) => !(row.entity_table === entity && String(row.entity_id) === String(entityId) && release.includes(row.device_id))
    );
    const row = cloudRow(entity, entityId);
    row.local_watchers = rows(WATCHERS).filter((watcher) => watcher.entity_table === entity && String(watcher.entity_id) === String(entityId)).length;
  };

  Object.assign(cloudRow(table, id), mark, { sync_version: now() });
  walk(table, id);
  drop(table, id);
}

const underWorkout = (cloudId) => {
  const exercises = rows("exercise_instance").filter((row) => row.cloud_workout_type_instance_id === cloudId).map((row) => row.id);
  const sets = rows("set").filter((row) => exercises.includes(row.cloud_exercise_instance_id)).map((row) => row.id);
  return [["workout_type_instance", [cloudId]], ["exercise_instance", exercises], ["set", sets]];
};
// A day's delete has no queue here (ownDeletes.js), so its row stays, and the
// ones above it stay marked as deleted: no phone shows any of them.
const ABOVE_A_DAY = ["Program", "Mesocycle", "Microcycle"];
function assertGoneFromCloud(entities, message) {
  for (const [table, ids] of entities) {
    for (const id of ids) {
      if (table === "Day") continue;
      if (ABOVE_A_DAY.includes(table)) {
        assert.ok(cloudRow(table, id)?.is_deleting !== false, `${message}: ${table} is not deleted in the cloud`);
        continue;
      }
      assert.ok(!cloudRow(table, id), `${message}: ${table} is still in the cloud`);
      assert.ok(
        !rows(WATCHERS).some((row) => row.entity_table === table && String(row.entity_id) === String(id)),
        `${message}: a phone still holds on to a ${table}`
      );
    }
  }
}

const PROGRAM_TABLES = ["Program", "Mesocycle", "Microcycle", "Day", "workout_type_instance", "exercise_instance", "set"];

/** Two phones that also have a program: `weeks` weeks with `perWeek` workouts of two exercises. */
async function withProgram({ weeks = 2, perWeek = 1 } = {}) {
  const phones = await twoPhones();
  const { A, B } = phones;
  const before = Object.fromEntries(PROGRAM_TABLES.map((table) => [table, new Set(rows(table).map((row) => row.id))]));
  await programService.createProgram(A, { programName: "Program X", startDate: "07.01.2030", status: "ACTIVE" });
  const programId = local(A, "SELECT program_id AS id FROM Program")[0].id;
  await programService.createMesocycle(A, { programId, weeks, focus: "Focus X", startDate: "07.01.2030" });
  for (const week of local(A, "SELECT microcycle_id AS id FROM Microcycle")) {
    const days = local(A, "SELECT day_id AS id, date FROM Day WHERE microcycle_id = ? ORDER BY day_id LIMIT ?", week.id, perWeek);
    for (const day of days) {
      await programService.createWorkoutForDay(A, { date: day.date, dayId: day.id, workoutType: "Resistance", label: "Workout X" });
      const workout = local(A, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE day_id = ?", day.id)[0].id;
      await weightliftingService.addExerciseToWorkout(A, { workoutId: workout, exerciseName: "Exercise A" });
      await weightliftingService.addExerciseToWorkout(A, { workoutId: workout, exerciseName: "Exercise B" });
    }
  }
  await settle();
  await sync("A", A, 2);
  await sync("B", B);
  usePhone("A");
  const entities = PROGRAM_TABLES.map((table) => [table, rows(table).filter((row) => !before[table].has(row.id)).map((row) => row.id)]);
  assert.ok(entities.every(([, ids]) => ids.length), `the program did not reach the cloud: ${JSON.stringify(entities)}`);
  assert.strictEqual(local(B, "SELECT 1 FROM Program").length, 1);
  return { ...phones, programId, entities };
}

async function bothPhones({ A, B }, times = 3) {
  for (let round = 0; round < times; round += 1) {
    await sync("A", A);
    await sync("B", B);
  }
}

const programRows = (db) =>
  ["Program", "Mesocycle", "Microcycle"].reduce((sum, table) => sum + local(db, `SELECT 1 FROM ${table}`).length, 0);

const tests = {
  async "an ordinary program, block and week go completely and stay gone"() {
    for (const level of ["Program", "Mesocycle", "Microcycle"]) {
      const phones = await withProgram();
      const { A, B } = phones;
      const key = level.toLowerCase();
      const id = local(A, `SELECT ${key}_id AS id FROM ${level} ORDER BY 1 LIMIT 1`)[0].id;
      const gone = level === "Program" ? phones.entities
        : level === "Mesocycle" ? phones.entities.slice(1)
        : phones.entities.slice(2).map(([table, ids]) => [table, ids.slice(0, ids.length / 2)]);
      await programService[`delete${level}`](A, id);
      await settle();
      await bothPhones(phones);
      assertGoneFromCloud(gone, `an ordinary ${key}`);
      for (const db of [A, B]) {
        assert.strictEqual(programRows(db), { Program: 0, Mesocycle: 1, Microcycle: 3 }[level]);
        assert.deepStrictEqual(oldNames(db), OLD_EXERCISES);
      }
    }
  },

  async "deleting a program leaves an old workout whose cloud row and day it had taken over"() {
    for (const level of ["Program", "Mesocycle", "Microcycle"]) {
      const phones = await withProgram();
      const { A, B } = phones;
      const [{ id: workout, day_id: day }] = local(A, "SELECT workout_id AS id, day_id FROM Workout_Type_Instance WHERE label = 'Workout X' ORDER BY 1 LIMIT 1");
      const own = cloudIdOf(A, workout);
      const ownDay = local(A, "SELECT cloud_day_id AS id FROM Day WHERE day_id = ?", day)[0].id;
      const replace = (table, from, to, child, childKey) => {
        const mine = cloudRow(table, from);
        cloud.tables[table] = rows(table).filter((row) => row !== mine);
        Object.assign(cloudRow(table, to), mine, { id: to, local_watchers: cloudRow(table, to).local_watchers });
        rows(child).filter((row) => row[childKey] === from).forEach((row) => { row[childKey] = to; });
      };
      replace("Day", ownDay, OLD, "workout_type_instance", "cloud_day_id");
      replace("workout_type_instance", own, OLD, "exercise_instance", "cloud_workout_type_instance_id");
      // A second old workout still lies as itself under the taken-over day.
      cloudRow("workout_type_instance", RECENT).cloud_day_id = OLD;
      A.sqlite.prepare("UPDATE Day SET cloud_id = NULL, cloud_day_id = ? WHERE day_id = ?").run(OLD, day);
      A.sqlite.prepare("UPDATE Workout_Type_Instance SET cloud_id = NULL, cloud_workout_type_instance_id = ? WHERE workout_id = ?").run(OLD, workout);
      const recent = localNames(A, workoutBy(A, `w${RECENT}`));
      await programService[`delete${level}`](A, local(A, `SELECT ${level.toLowerCase()}_id AS id FROM ${level} ORDER BY 1 LIMIT 1`)[0].id);
      await settle();
      await bothPhones(phones);
      for (const db of [A, B]) {
        assert.deepStrictEqual(oldNames(db), OLD_EXERCISES);
        assert.deepStrictEqual(localNames(db, workoutBy(db, `w${RECENT}`)), recent);
      }
      assert.ok(oldInCloud(), "the old workout's rows went with the program");
      assert.ok(!cloudRow("workout_type_instance", RECENT).is_deleting, "a workout under the taken-over day went with the program");
    }
  },

  async "a new phone sees nothing of a deleted program, block or week"() {
    for (const level of ["Program", "Mesocycle", "Microcycle"]) {
      const phones = await withProgram();
      const key = level.toLowerCase();
      await programService[`delete${level}`](phones.A, local(phones.A, `SELECT ${key}_id AS id FROM ${level} ORDER BY 1 LIMIT 1`)[0].id);
      await settle();
      await bothPhones(phones);
      const C = await startPhone();
      await sync("C", C, 3);
      for (const table of ["Program", "Mesocycle", "Microcycle", "Day", "Workout_Type_Instance", "Exercise_Instance", "Set"]) {
        const names = (db) => local(db, `SELECT sync_id FROM "${table}" ORDER BY 1`).map((row) => row.sync_id);
        assert.deepStrictEqual(names(C), names(phones.A), `${table} after a deleted ${key}`);
      }
    }
  },

  async "a workout on a date of a deleted week gets one day, also on a new phone"() {
    const phones = await withProgram();
    const { A, B } = phones;
    const [{ date }] = local(A, "SELECT date FROM Day WHERE microcycle_id = 1 ORDER BY day_id LIMIT 1");
    await programService.deleteMicrocycle(A, 1);
    await settle();
    await bothPhones(phones);
    usePhone("A");
    const [day, month, year] = date.split(".").map(Number);
    await programService.createQuickWorkout(A, { date: new Date(year, month - 1, day), workoutType: "Resistance", label: "After" });
    const [{ id }] = local(A, "SELECT max(workout_id) AS id FROM Workout_Type_Instance");
    await weightliftingService.addExerciseToWorkout(A, { workoutId: id, exerciseName: "Exercise D" });
    await settle();
    await bothPhones(phones);
    const C = await startPhone();
    await sync("C", C, 3);
    for (const db of [A, B, C]) {
      assert.strictEqual(local(db, "SELECT 1 FROM Day WHERE date = ?", date).length, 1, "more than one day");
      const [found] = local(db, "SELECT w.workout_id AS id, d.microcycle_id FROM Workout_Type_Instance w JOIN Day d USING (day_id) WHERE d.date = ?", date);
      assert.strictEqual(found.microcycle_id, null);
      assert.strictEqual(localNames(db, found.id).length, 1, "the workout is not whole");
    }
  },

  async "a program delete cut off halfway finishes later"() {
    for (const failAt of [1, 4, 9, 20, 45, 70]) {
      const phones = await withProgram();
      const error = console.error;
      console.error = () => {};
      failNextWrite(failAt);
      await programService.deleteProgram(phones.A, phones.programId);
      await settle();
      failNextWrite(0);
      await sync("B", phones.B);
      console.error = error;
      await bothPhones(phones);
      assertGoneFromCloud(phones.entities, `cut off at write ${failAt}`);
      assert.strictEqual(programRows(phones.B), 0);
      assert.ok(oldInCloud());
    }
  },

  async "a program another phone changed after the delete comes back whole"() {
    const phones = await withProgram();
    const { A, B, programId } = phones;
    const names = () => local(B, "SELECT sync_id FROM Exercise_Instance ORDER BY sync_id").map((row) => row.sync_id);
    const before = names();
    const cloudProgram = rows("Program")[0];
    cloudProgram.sync_version = now() + 3600;
    cloudProgram.last_updated = new Date(Date.now() + 3600e3).toISOString();
    await programService.deleteProgram(A, programId);
    await settle();
    await bothPhones(phones);
    assert.strictEqual(local(B, "SELECT 1 FROM Program").length, 1);
    assert.deepStrictEqual(names(), before, "the program stayed but its workouts were emptied");
    assert.strictEqual(local(A, "SELECT 1 FROM Exercise_Instance").length, before.length, "the program came back empty");
  },

  async "a large program goes with a bounded number of requests for each row"() {
    const phones = await withProgram({ weeks: 6, perWeek: 3 });
    const count = phones.entities.reduce((sum, [, ids]) => sum + ids.length, 0);
    const start = requestCount();
    await programService.deleteProgram(phones.A, phones.programId);
    await settle();
    const perRow = (requestCount() - start) / count;
    if (process.env.SHOW) console.log(`${count} rows, ${perRow.toFixed(1)} requests for each`);
    assert.ok(perRow < 9, `${perRow} requests for each row`);
    for (const table of ["Program", "Mesocycle", "Microcycle", "Workout_Type_Instance", "Exercise_Instance", "Set"]) {
      assert.strictEqual(local(phones.A, `SELECT 1 FROM ${table}_Sync_Delete`).length, 0, `${table} deletes are still queued`);
    }
  },

  async "deleting the newer workout leaves the old one, on both phones and in the cloud"() {
    for (const day of [false, true]) {
      const { A, B, today } = await takenOver({ day });
      await programService.deleteWorkout(A, today);
      await settle();
      await sync("A", A, 2);
      await sync("B", B, 2);
      await sync("A", A);
      assert.deepStrictEqual(oldNames(A), OLD_EXERCISES, "the old workout lost its exercises on the phone that deleted");
      assert.deepStrictEqual(oldNames(B), OLD_EXERCISES, "the old workout lost its exercises on the other phone");
      assert.ok(oldInCloud(), "the old workout's rows were deleted in the cloud");
      assert.ok(!local(A, "SELECT 1 FROM Workout_Type_Instance WHERE workout_id = ?", today).length);
      // The old workout has a cloud row of its own by now, with its exercises in
      // it. So nothing holds on to the row the newer one had, and it is gone
      // once both phones have heard of the delete.
      const emptied = cloudRow("workout_type_instance", OLD);
      assert.ok(!emptied || emptied.is_deleting, "the newer workout should be deleted");
      assert.strictEqual(underWorkout(OLD)[1][1].length, 0, "something still lies under the newer workout");
      const own = rows("workout_type_instance").filter((row) => row.sync_id === `w${OLD}`);
      assert.strictEqual(own.length, 1, "the old workout has one row of its own");
      assert.ok(!own[0].is_deleting && !own[0].deleted_at);
      assert.deepStrictEqual(underWorkout(own[0].id)[1][1], [21, 22]);
    }
  },

  async "deleting the old workout leaves the newer one"() {
    const { A, today } = await takenOver();
    const names = localNames(A, today);
    await programService.deleteWorkout(A, workoutBy(A, `w${OLD}`));
    await settle();
    await sync("A", A, 2);
    assert.deepStrictEqual(localNames(A, today), names);
    assert.ok(!cloudRow("workout_type_instance", OLD).is_deleting, "the newer workout was deleted with the old one");
    assert.ok(!cloudRow("exercise_instance", 21) || isConfirmedCloudDelete(cloudRow("exercise_instance", 21)));
  },

  async "deleting both while offline deletes both"() {
    const { A, B, today } = await takenOver();
    const entities = underWorkout(OLD);
    const error = console.error;
    console.error = () => {};
    failNextWrite(1);
    await programService.deleteWorkout(A, today);
    await programService.deleteWorkout(A, workoutBy(A, `w${OLD}`));
    await settle();
    failNextWrite(0);
    console.error = error;
    await bothPhones({ A, B });
    assert.strictEqual(entities[1][1].length, 4);
    assertGoneFromCloud(entities.slice(1), "deleted offline");
    assert.ok(!cloudRow("exercise_instance", 24).is_deleting, "a third workout went with them");
  },

  async "two queued deletes with one cloud id and number are both kept"() {
    const { A } = await takenOver();
    const newer = cloudRow("workout_type_instance", OLD).sync_id;
    const queue = load("src/Repository/index.js").programRepository;
    const at = new Date().toISOString();
    await queue.queueWorkoutTypeInstanceDeleteSync(A, { cloudWorkoutTypeInstanceId: OLD, remoteLocalWorkoutTypeInstanceId: 3, syncId: `w${OLD}`, syncVersion: now(), deletedAt: at });
    await queue.queueWorkoutTypeInstanceDeleteSync(A, { cloudWorkoutTypeInstanceId: OLD, remoteLocalWorkoutTypeInstanceId: 3, syncId: newer, syncVersion: now() + 5, deletedAt: at });
    await queue.queueWorkoutTypeInstanceDeleteSync(A, { cloudWorkoutTypeInstanceId: OLD, remoteLocalWorkoutTypeInstanceId: 3, syncId: newer, syncVersion: now() + 5, deletedAt: at });
    assert.deepStrictEqual(local(A, "SELECT sync_id FROM Workout_Type_Instance_Sync_Delete").map((row) => row.sync_id), [`w${OLD}`, newer]);
  },

  async "an exercise the deleting phone never saw does not land in the old workout"() {
    const { A, today } = await takenOver();
    rows("exercise_instance").push({ ...cloudRow("exercise_instance", 24), id: 77, sync_id: "from-B", local_exercise_instance_id: 777, cloud_workout_type_instance_id: OLD });
    await programService.deleteWorkout(A, today);
    await settle();
    await sync("A", A, 2);
    assert.deepStrictEqual(oldNames(A), OLD_EXERCISES);
    await weightliftingService.hydrateStrengthWorkoutDataForWorkout(A, workoutBy(A, `w${OLD}`), { forceTargetedHydration: true });
    assert.deepStrictEqual(oldNames(A), OLD_EXERCISES, "opening the old workout put the newer one's exercise in it");
  },

  async "an older build's delete of the newer workout does not take the old one here"() {
    const { A, B, today } = await takenOver();
    deletedByAnOlderBuild("workout_type_instance", OLD);
    await sync("A", A, 3);
    await sync("B", B, 3);
    assert.deepStrictEqual(oldNames(A), OLD_EXERCISES, "the phone obeyed a mark that was only inherited");
    assert.deepStrictEqual(oldNames(B), OLD_EXERCISES);
    assert.ok(!local(A, "SELECT 1 FROM Workout_Type_Instance WHERE workout_id = ?", today).length, "the newer workout should be gone");
    assert.ok(cloudRow("exercise_instance", 21) && cloudRow("set", 101), "the old workout's rows were let go of");
    await weightliftingService.hydrateStrengthWorkoutDataForWorkout(A, workoutBy(A, `w${OLD}`), { forceTargetedHydration: true });
    assert.deepStrictEqual(oldNames(A), OLD_EXERCISES, "opening the old workout obeyed an inherited mark");
  },

  async "edits made before and after an inherited mark both go up, and the row is alive again"() {
    for (const editFirst of [true, false]) {
      const { A } = await takenOver();
      const old = workoutBy(A, `w${OLD}`);
      const setId = local(A, 'SELECT sets_id AS id FROM "Set" WHERE sync_id = ?', "s21")[0].id;
      const edit = () =>
        A.sqlite
          .prepare('UPDATE "Set" SET weight = 11, needs_sync = 1, sync_version = ?, last_updated = ? WHERE sets_id = ?')
          .run(now() - 3600, now() - 3600, setId);
      if (editFirst) edit();
      deletedByAnOlderBuild("workout_type_instance", OLD);
      if (!editFirst) await weightliftingService.updateSetWeight(A, { setId, weight: 11 });
      await settle();
      await sync("A", A, 3);
      assert.deepStrictEqual(localNames(A, old), ["Exercise B 11", "Exercise C 5"]);
      const set = cloudRow("set", 101);
      assert.ok(set.weight === 11 && !set.is_deleting && !set.deleted_at, `an edit made ${editFirst ? "before" : "after"} the mark lost to it`);
      assert.ok(!cloudRow("exercise_instance", 21).is_deleting);
    }
  },

  async "an offline edit does not bring back a set of a workout that really was deleted"() {
    const { B } = await twoPhones();
    const entities = underWorkout(RECENT);
    const setId = local(B, 'SELECT sets_id AS id FROM "Set" WHERE sync_id = ?', "s25")[0].id;
    B.sqlite.prepare('UPDATE "Set" SET weight = 21, needs_sync = 1, sync_version = ?, last_updated = ? WHERE sets_id = ?').run(now() - 60, now() - 60, setId);
    deletedByAnOlderBuild("workout_type_instance", RECENT, { release: ["A"] });
    usePhone("B");
    await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(B));
    await settle();
    await sync("B", B, 3);
    assert.strictEqual(workoutBy(B, `w${RECENT}`), undefined);
    assertGoneFromCloud(entities, "edited offline");
  },

  async "deleting a row that was only marked by its parent is a delete of its own"() {
    const { A, B } = await takenOver();
    deletedByAnOlderBuild("workout_type_instance", OLD);
    await sync("A", A);
    await sync("B", B);
    const exercise = local(A, "SELECT exercise_instance_id AS id FROM Exercise_Instance WHERE sync_id = ?", "e21")[0].id;
    usePhone("A");
    await weightliftingService.deleteExercise(A, exercise);
    await settle();
    assert.ok(isConfirmedCloudDelete(cloudRow("exercise_instance", 21)), "the delete stayed an inherited mark");
    await sync("A", A, 2);
    await sync("B", B, 2);
    assert.deepStrictEqual(oldNames(B), ["Exercise C 5"], "the other phone kept an exercise that was deleted");
    assert.ok(!cloudRow("exercise_instance", 21) && !cloudRow("set", 101));
  },

  async "an ordinary workout, exercise and set go completely and stay gone"() {
    for (const byOlderBuild of [false, true]) {
      const { A, B } = await twoPhones();
      const entities = underWorkout(RECENT);
      if (byOlderBuild) {
        deletedByAnOlderBuild("workout_type_instance", RECENT, { release: ["A"] });
        await sync("B", B, 3);
      } else {
        await programService.deleteWorkout(A, workoutBy(A, `w${RECENT}`));
        await settle();
        for (let round = 0; round < 3; round += 1) {
          await sync("A", A);
          await sync("B", B);
        }
        assert.strictEqual(workoutBy(A, `w${RECENT}`), undefined);
      }
      assert.strictEqual(workoutBy(B, `w${RECENT}`), undefined, "the workout is still on the other phone");
      assertGoneFromCloud(entities, `an ordinary workout${byOlderBuild ? " deleted by an older build" : ""}`);
      assert.ok(oldInCloud());
    }

    const { A, B } = await twoPhones();
    const [exercise] = localExercises(A, workoutBy(A, `w${RECENT}`));
    await weightliftingService.deleteExercise(A, exercise.id);
    await settle();
    const setId = local(A, 'SELECT sets_id AS id FROM "Set" WHERE sync_id = ?', "s25")[0].id;
    await weightliftingService.deleteSet(A, setId);
    await settle();
    for (let round = 0; round < 3; round += 1) {
      await sync("A", A);
      await sync("B", B);
    }
    for (const db of [A, B]) {
      assert.deepStrictEqual(localNames(db, workoutBy(db, `w${RECENT}`)), ["Exercise B null"]);
    }
    assertGoneFromCloud([["exercise_instance", [24]], ["set", [104, 105]]], "an ordinary exercise and set");
  },

  async "a workout made on this phone goes from the cloud too"() {
    const { A, B } = await twoPhones();
    const today = await quickStart(A);
    await sync("B", B);
    const entities = underWorkout(cloudIdOf(A, today));
    assert.strictEqual(entities[2][1].length, 2);
    usePhone("A");
    await programService.deleteWorkout(A, today);
    await settle();
    for (let round = 0; round < 3; round += 1) {
      await sync("A", A);
      await sync("B", B);
    }
    assertGoneFromCloud(entities, "a quick start");
  },

  async "the other phone pulls while the delete is halfway"() {
    for (const failAt of [1, 2, 3, 4, 5, 6]) {
      const { A, B } = await twoPhones();
      const entities = underWorkout(RECENT);
      failNextWrite(failAt);
      const error = console.error;
      console.error = () => {};
      await programService.deleteWorkout(A, workoutBy(A, `w${RECENT}`));
      await settle();
      failNextWrite(0);
      await sync("B", B);
      console.error = error;
      for (let round = 0; round < 3; round += 1) {
        await sync("A", A);
        await sync("B", B);
      }
      assert.strictEqual(workoutBy(B, `w${RECENT}`), undefined);
      assertGoneFromCloud(entities, `cut off at write ${failAt}`);
      assert.deepStrictEqual(oldNames(B), OLD_EXERCISES);
    }
  },

  // Planned ahead, its exercises are older than its day - and so are an old
  // workout's that ended up in it. The doubt leaves them in the cloud, where no
  // phone shows them.
  async "a quick start planned ahead is gone from both phones, whatever the cloud keeps"() {
    const phones = await twoPhones();
    const { A, B } = phones;
    const { workout_id: id } = await programService.copyWorkoutToStandaloneDate(A, { workoutId: workoutBy(A, `w${RECENT}`), date: "02.01.2031", startedFrom: "recent" });
    await settle();
    const syncId = local(A, "SELECT sync_id FROM Workout_Type_Instance WHERE workout_id = ?", id)[0].sync_id;
    const cloudId = cloudIdOf(A, id);
    await sync("B", B);
    assert.ok(workoutBy(B, syncId));
    usePhone("A");
    await programService.deleteWorkout(A, id);
    await settle();
    await bothPhones(phones);
    assert.ok(isConfirmedCloudDelete(cloudRow("workout_type_instance", cloudId)));
    const fresh = await startPhone();
    await sync("C", fresh, 2);
    for (const db of [A, B, fresh]) {
      assert.strictEqual(workoutBy(db, syncId), undefined);
      assert.strictEqual(local(db, "SELECT 1 FROM Exercise_Instance WHERE workout_type_instance_id NOT IN (SELECT workout_id FROM Workout_Type_Instance)").length, 0);
      assert.deepStrictEqual(localNames(db, workoutBy(db, `w${RECENT}`)), ["Exercise A 30", "Exercise B 20"]);
    }
  },

  // The damage on the phone itself: an older build moved the old workout's
  // exercises INTO today's. Deleting today's then deletes rows with the old
  // workout's own sync ids, as any phone would obey. This phone loses them with
  // today's workout; the cloud and the other phones keep them.
  async "an old exercise that lies in the newer workout is not deleted in the cloud with it"() {
    for (const [startedFrom, setOnly] of [["recent", false], ["other", false], ["recent", true]]) {
      const { A, B, today } = await takenOver();
      A.sqlite.prepare("UPDATE Workout_Type_Instance SET started_from = ? WHERE workout_id = ?").run(startedFrom, today);
      const own = localExercises(A, today)[1].id;
      if (setOnly) {
        A.sqlite.prepare(`UPDATE "Set" SET exercise_instance_id = ? WHERE sync_id IN ('s21', 's22')`).run(own);
        await weightliftingService.deleteExercise(A, own);
      } else {
        A.sqlite.prepare("UPDATE Exercise_Instance SET workout_type_instance_id = ? WHERE sync_id IN ('e21', 'e22')").run(today);
        await programService.deleteWorkout(A, today);
      }
      await settle();
      await sync("A", A, 2);
      await sync("B", B, 2);
      assert.ok(oldInCloud(), "an old exercise in the newer workout was deleted for every phone");
      if (!setOnly) assert.deepStrictEqual(oldNames(B), OLD_EXERCISES);
    }
  },

  async "a row without a sync id in the cloud is found by its cloud id, never by number alone"() {
    const { A } = await twoPhones();
    for (const [table, id] of [["workout_type_instance", RECENT], ["exercise_instance", 24], ["set", 104]]) cloudRow(table, id).sync_id = null;
    const workout = workoutBy(A, `w${RECENT}`);
    // A workout of this phone's own, never uploaded, with the old workout's number and no cloud id.
    cloudRow("workout_type_instance", OLD).sync_id = null;
    await programService.deleteWorkout(A, workout);
    const queue = load("src/Repository/index.js").programRepository;
    await queue.queueWorkoutTypeInstanceDeleteSync(A, { remoteLocalWorkoutTypeInstanceId: 3, syncId: "never-uploaded", syncVersion: now(), deletedAt: new Date().toISOString() });
    await settle();
    await sync("A", A, 2);
    assert.ok(isConfirmedCloudDelete(cloudRow("workout_type_instance", RECENT)));
    assert.ok(isConfirmedCloudDelete(cloudRow("exercise_instance", 24)));
    assert.ok(!cloudRow("workout_type_instance", OLD).is_deleting, "a number alone deleted another workout");
  },
};

async function main() {
  const failures = [];
  const only = process.argv[2];

  for (const [name, run] of Object.entries(tests)) {
    if (only && !name.includes(only)) continue;
    try {
      await run();
    } catch (error) {
      failures.push(name);
      console.error(`FAILED: ${name}\n${error.stack}\n`);
    }
  }

  if (failures.length) process.exit(1);
  console.log(`A delete takes only its own rows with it: ${Object.keys(tests).length} cases.`);
}

main();
