#!/usr/bin/env node
// Two phones, and a cloud row that changed hands between them.
//
// An older build could let a new record take over an old one's cloud row. The
// other phone still has the old record whole, and points at that row. It must
// not lose it there, nor write it over the newer one: the old record keeps its
// sync id, gets a cloud row of its own, and takes what lies under it along. The
// same rule for every synced table (cloudSync/takenCloudRows.js).
//
// Real services, a database per phone from the app's own start-up, one
// in-memory cloud (lib/syncPhones.js). Everything in it is made up.

const assert = require("assert");
const {
  USER, WATCHERS, breakStorage, capAnswers, cloud, cloudRow, enqueueSync, expireSession, failNextWrite, fullSync, load, localNames, openWorkout, programService,
  rows, seedWorkout, settle, signIn, stored, startPhone, usePhone, watchRequests, weightliftingService,
  writeCount,
} = require("./lib/syncPhones");
const { initializeDatabase } = load("src/Database/db.js");

console.info = console.warn = console.error = () => {};

// Ahead of every version the app has handed out: those count on from the last one.
let clock = Math.floor(Date.now() / 1000) + 100000;
const now = () => (clock += 100);
const local = (db, sql, ...params) => db.sqlite.prepare(sql).all(...params);
const run = (db, sql, ...params) => db.sqlite.prepare(sql).run(...params);

// Parent before child. `taken` is what the newer record holds, `edit` what the
// person changes on the other phone.
const LEVELS = [
  { cloud: "Program", local: "Program", id: "program_id", cloudId: "cloud_program_id", taken: { program_name: "Newer" }, edit: ["program_name", "Edited"] },
  { cloud: "Mesocycle", local: "Mesocycle", id: "mesocycle_id", cloudId: "cloud_mesocycle_id", taken: { focus: "Newer" }, edit: ["focus", "Edited"] },
  { cloud: "Microcycle", local: "Microcycle", id: "microcycle_id", cloudId: "cloud_microcycle_id", taken: { focus: "Newer" }, edit: ["focus", "Edited"] },
  { cloud: "Day", local: "Day", id: "day_id", cloudId: "cloud_day_id", taken: { date: "2031-05-05", cloud_microcycle_id: null }, edit: ["done", 1], pick: "day_id IN (SELECT day_id FROM Workout_Type_Instance WHERE label = 'Workout X')" },
  { cloud: "workout_type_instance", local: "Workout_Type_Instance", id: "workout_id", cloudId: "cloud_workout_type_instance_id", taken: { label: "Newer", date: "2031-05-05" }, edit: ["label", "Edited"], pick: "label = 'Workout X'" },
  { cloud: "exercise_instance", local: "Exercise_Instance", id: "exercise_instance_id", cloudId: "cloud_exercise_instance_id", taken: { exercise_name: "Exercise F" }, edit: ["note", "Edited"], pick: "exercise_name = 'Exercise A' AND workout_type_instance_id IN (SELECT workout_id FROM Workout_Type_Instance WHERE label = 'Workout X')" },
  { cloud: "set", local: "Set", id: "sets_id", cloudId: "cloud_set_id", taken: { weight: 999, set_number: 7 }, edit: ["reps", 7], pick: "exercise_instance_id IN (SELECT e.exercise_instance_id FROM Exercise_Instance e JOIN Workout_Type_Instance w ON w.workout_id = e.workout_type_instance_id WHERE w.label = 'Workout X')" },
];
const childOf = (level) => LEVELS[LEVELS.indexOf(level) + 1] ?? null;
const SYNC_COLUMNS = ["cloud_id", "needs_sync", "last_updated", "sync_version"];

async function sync(name, db, times = 1) {
  usePhone(name);
  for (let round = 0; round < times; round += 1) {
    await fullSync(db).catch((error) => {
      if (!error.message.includes("no connection")) throw error;
    });
    await settle();
  }
}

/** What is on the phone, without the bookkeeping of the sync. */
function contentOf(db, level, syncId) {
  const [row] = local(db, `SELECT * FROM "${level.local}" WHERE sync_id = ?`, syncId);
  if (!row) return null;
  const { [level.cloudId]: _cloudId, ...content } = row;
  for (const column of Object.keys(content)) {
    if (SYNC_COLUMNS.includes(column) || column.startsWith("remote_local_")) delete content[column];
  }
  return content;
}

/** A row with everything under it: [{ level, sync_id, parent }], from the phone. */
function treeOf(db, level, row) {
  const tree = [];
  const walk = (current, parent) => {
    const child = childOf(current);
    if (!child) return;
    for (const found of local(db, `SELECT * FROM "${child.local}" WHERE ${child.local === "Exercise_Instance" ? "workout_type_instance_id" : current.id} = ?`, parent[current.id])) {
      tree.push({ level: child, sync_id: found.sync_id, parent: parent.sync_id, content: contentOf(db, child, found.sync_id) });
      walk(child, found);
    }
  };
  walk(level, row);
  return tree;
}

/** Everything on the phone is in the cloud: once, under the parent it has here. */
function assertInCloud(db, message) {
  LEVELS.forEach((level, index) => {
    const parent = LEVELS[index - 1];
    for (const row of local(db, `SELECT * FROM "${level.local}"`)) {
      const found = rows(level.cloud).filter((candidate) => candidate.sync_id === row.sync_id);
      assert.strictEqual(found.length, 1, `${message}: a ${level.local} is ${found.length} times in the cloud`);
      assert.strictEqual(row.cloud_id, found[0].id, `${message}: a ${level.local} points at another cloud row`);
      assert.strictEqual(row[level.cloudId], found[0].id, `${message}: the two columns of a ${level.local} differ`);
      const parentId = parent && row[parent.local === "Workout_Type_Instance" ? "workout_type_instance_id" : parent.id];
      if (parentId == null) continue;
      const [above] = local(db, `SELECT sync_id FROM "${parent.local}" WHERE ${parent.id} = ?`, parentId);
      assert.strictEqual(
        rows(parent.cloud).find((candidate) => candidate.id === found[0][parent.cloudId])?.sync_id,
        above.sync_id,
        `${message}: a ${level.local} lies under another ${parent.local} in the cloud`
      );
    }
  });
}

/** Nothing waits, and a round on every phone writes nothing. */
async function assertAtRest(phones, message) {
  const before = writeCount();
  for (const [name, db] of Object.entries(phones)) await sync(name, db, 2);
  assert.strictEqual(writeCount() - before, 0, `${message}: the phones keep writing`);
  for (const [name, db] of Object.entries(phones)) {
    for (const level of LEVELS) {
      assert.strictEqual(local(db, `SELECT 1 FROM "${level.local}" WHERE needs_sync = 1`).length, 0, `${message}: a ${level.local} still waits on phone ${name}`);
    }
  }
}

/** Two phones with the same program: one workout of two exercises, and a loose workout. */
async function twoPhones() {
  cloud.tables = {};
  failNextWrite(0);
  signIn(USER);
  capAnswers(Infinity);
  watchRequests(null);
  seedWorkout({ id: 11, number: 3, date: "2030-01-01", exercises: [[21, "Exercise B", 10], [22, "Exercise C", 5]] });
  const A = await startPhone();
  const B = await startPhone();
  await sync("A", A);
  await programService.createProgram(A, { programName: "Program X", startDate: "07.01.2030", status: "ACTIVE" });
  const programId = local(A, "SELECT program_id AS id FROM Program")[0].id;
  await programService.createMesocycle(A, { programId, weeks: 1, focus: "Focus X", startDate: "07.01.2030" });
  const [day] = local(A, "SELECT day_id AS id, date FROM Day WHERE microcycle_id IS NOT NULL ORDER BY day_id LIMIT 1");
  await programService.createWorkoutForDay(A, { date: day.date, dayId: day.id, workoutType: "Resistance", label: "Workout X" });
  const workoutId = local(A, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = 'Workout X'")[0].id;
  await weightliftingService.addExerciseToWorkout(A, { workoutId, exerciseName: "Exercise A" });
  await weightliftingService.addExerciseToWorkout(A, { workoutId, exerciseName: "Exercise B" });
  await settle();
  await sync("A", A, 2);
  await sync("B", B, 2);
  await assertAtRest({ A, B }, "before anything is taken over");
  return { A, B };
}

const pick = (db, level) => local(db, `SELECT * FROM "${level.local}" WHERE ${level.pick ?? "1 = 1"} LIMIT 1`)[0];

/** The cloud row of `row` is now a newer record's, as the older build left it. */
function takeOver(level, row) {
  const id = row[level.cloudId];
  Object.assign(cloudRow(level.cloud, id), { ...level.taken, sync_id: `newer-${level.cloud}`, sync_version: now(), last_updated: new Date(clock * 1000).toISOString() });
  return { id, image: takenImage(level, id) };
}
function takenImage(level, id) {
  const { local_watchers: _watchers, ...row } = cloudRow(level.cloud, id);
  return JSON.stringify(row);
}

function editOn(db, level, row, version = now() + 60) {
  const [column, value] = level.edit;
  run(db, `UPDATE "${level.local}" SET ${column} = ?, needs_sync = 1, sync_version = ? WHERE ${level.id} = ?`, value, version, row[level.id]);
}

const cases = {};

for (const level of LEVELS) {
  for (const edited of [false, true]) {
    cases[`${level.local} taken over, ${edited ? "edited" : "untouched"} on the other phone`] = async () => {
      const { B } = await twoPhones();
      const row = pick(B, level);
      const newer = takeOver(level, row);
      if (edited) editOn(B, level, row);
      const content = contentOf(B, level, row.sync_id);
      const tree = treeOf(B, level, row);

      for (let round = 1; round <= 3; round += 1) {
        await sync("B", B);
        assert.deepStrictEqual(contentOf(B, level, row.sync_id), content, `round ${round}: the old record changed`);
        assert.deepStrictEqual(treeOf(B, level, row), tree, `round ${round}: what lies under it changed`);
        assert.strictEqual(takenImage(level, newer.id), newer.image, `round ${round}: the newer record was written to`);
      }
      assertInCloud(B, "after three rounds");
      await assertAtRest({ B }, "after three rounds");
    };
  }
}

// The row's own parent gets a cloud row of its own, while the cloud has a newer
// copy of the row itself. It can be an edit from a third phone, or a new row an
// older build gave the old one's sync id: nothing says which. Both are kept.
for (const level of LEVELS.filter(childOf)) {
  const child = childOf(level);

  cases[`${child.local} edited elsewhere while its ${level.local} was taken over`] = async () => {
    const { B } = await twoPhones();
    const row = pick(B, level);
    const under = local(B, `SELECT * FROM "${child.local}" WHERE ${level.local === "Workout_Type_Instance" ? "workout_type_instance_id" : level.id} = ?`, row[level.id])[0];
    const newer = takeOver(level, row);
    const [column, value] = child.edit;
    Object.assign(cloudRow(child.cloud, under[child.cloudId]), {
      [column]: typeof under[column] === "number" && value === 1 ? true : value,
      sync_version: now() + 30,
      last_updated: new Date((clock + 30) * 1000).toISOString(),
    });
    const contents = () => treeOf(B, level, row).map(({ content: { sync_id: _syncId, ...content } }) => content);
    const before = contents();
    const elsewhere = takenImage(child, under[child.cloudId]);

    await sync("B", B, 4);
    assert.deepStrictEqual(contents(), before, "what lies under it changed");
    assert.strictEqual(takenImage(child, under[child.cloudId]), elsewhere, "the cloud's newer copy was written to");
    assert.ok(contentOf(B, child, under.sync_id), "the cloud's newer copy did not arrive");
    assert.strictEqual(takenImage(level, newer.id), newer.image);
    assertInCloud(B, "after the edit");
    await assertAtRest({ B }, "after the edit");
  };
}

// Start-up gives a row without a sync id one it makes up, and two phones make
// up two. That is not another record, even after one of them has edited it.
for (const level of LEVELS) {
  for (const empty of ["phone", "cloud", "both"]) {
    cases[`${level.local} without a sync id: ${empty}`] = async () => {
      const { A, B } = await twoPhones();
      const row = pick(B, level);
      const count = rows(level.cloud).length;
      if (empty !== "cloud") run(B, `UPDATE "${level.local}" SET sync_id = NULL WHERE ${level.id} = ?`, row[level.id]);
      if (empty !== "phone") cloudRow(level.cloud, row[level.cloudId]).sync_id = null;
      const inB = local(B, `SELECT 1 FROM "${level.local}"`).length;
      await sync("B", B, 2);
      await sync("A", A, 2);
      assert.strictEqual(rows(level.cloud).length, count, "doubled in the cloud");
      assert.strictEqual(local(B, `SELECT 1 FROM "${level.local}"`).length, inB, "doubled on the phone");
    };
  }

  cases[`${level.local} with a made-up sync id on each phone, edited on one`] = async () => {
    const { A, B } = await twoPhones();
    const row = pick(B, level);
    const inA = pick(A, level);
    const before = LEVELS.map((each) => [rows(each.cloud).length, local(B, `SELECT 1 FROM "${each.local}"`).length]);
    cloudRow(level.cloud, row[level.cloudId]).sync_id = null;
    cloudRow(level.cloud, row[level.cloudId]).sync_version = 0;
    run(A, `UPDATE "${level.local}" SET sync_id = 'made-up-on-a', sync_version = 1 WHERE ${level.id} = ?`, inA[level.id]);
    run(B, `UPDATE "${level.local}" SET sync_id = 'made-up-on-b', sync_version = 1 WHERE ${level.id} = ?`, row[level.id]);
    editOn(A, level, inA);
    await sync("A", A, 2);
    await sync("B", B, 2);
    await sync("A", A, 2);
    assert.deepStrictEqual(LEVELS.map((each) => [rows(each.cloud).length, local(B, `SELECT 1 FROM "${each.local}"`).length]), before, "doubled");
    const [column, value] = level.edit;
    assert.strictEqual(String(contentOf(B, level, "made-up-on-a")?.[column]), String(value), "the edit did not arrive");
    await assertAtRest({ A, B }, "made-up ids");
  };
}

// Edited before the first full sync, so that its version no longer says so.
for (const level of LEVELS) {
  for (const first of ["an upload", "a full sync", "a restart"]) {
    cases[`${level.local} with a sync id start-up made up, edited here, then ${first}`] = async () => {
      const { A, B } = await twoPhones();
      const row = pick(B, level);
      const before = LEVELS.map((each) => [rows(each.cloud).length, local(B, `SELECT 1 FROM "${each.local}"`).length]);
      run(B, `UPDATE "${level.local}" SET sync_id = NULL, sync_version = 0 WHERE ${level.id} = ?`, row[level.id]);
      await initializeDatabase(B);
      editOn(B, level, row);
      if (first === "a restart") await initializeDatabase(B);
      usePhone("B");
      if (first === "an upload") await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(B));
      await settle();
      await sync("B", B, 2);
      await sync("A", A, 2);
      assert.deepStrictEqual(LEVELS.map((each) => [rows(each.cloud).length, local(B, `SELECT 1 FROM "${each.local}"`).length]), before, "doubled");
      const [column, value] = level.edit;
      assert.strictEqual(String(contentOf(A, level, row.sync_id)?.[column]), String(value), "the edit did not arrive");
      await assertAtRest({ A, B }, "an edited made-up id");
    };
  }
}

// The list of made-up ids lies in the phone's storage, beside the database.
// Without it an edited row can end up twice. Nothing may be lost or left behind.
const LIST = "fitapp.made-up-sync-ids";
const listKeys = () => Object.keys(stored).filter((key) => key.startsWith(LIST));
const LISTS = {
  "is lost": () => listKeys().forEach((key) => delete stored[key]),
  "is cut off half way": () => listKeys().forEach((key) => { stored[key] = stored[key].slice(0, 5); }),
  "is not a list": () => listKeys().forEach((key) => { stored[key] = "{\"a\":[1,2"; }),
  "has no prints": () => listKeys().forEach((key) => { stored[key] = stored[key].replace(/:[^ ]*/g, ""); }),
  "has its prints cut off": () => listKeys().forEach((key) => { stored[key] = stored[key].replace(/:([^ ]{3})[^ ]*/g, ":$1"); }),
  "is another account's": () => listKeys().forEach((key) => { stored[`${LIST}.other`] = stored[key]; delete stored[key]; }),
  "cannot be written": () => breakStorage(true),
};
for (const [name, happens] of Object.entries(LISTS)) {
  for (const level of LEVELS.slice(4)) {
    cases[`${level.local} with a made-up sync id is edited, and the list ${name}`] = async () => {
      const { A, B } = await twoPhones();
      const row = pick(B, level);
      const things = (db) => local(db, "SELECT label FROM Workout_Type_Instance").map((each) => each.label);
      const names = (db) => local(db, "SELECT workout_id AS id FROM Workout_Type_Instance ORDER BY 1").flatMap(({ id }) => localNames(db, id));
      const [workouts, content] = [things(B), names(B)];
      if (name === "cannot be written") happens();
      run(B, `UPDATE "${level.local}" SET sync_id = NULL, sync_version = 0 WHERE ${level.id} = ?`, row[level.id]);
      await initializeDatabase(B);
      editOn(B, level, row);
      happens();
      load("src/Services/cloudSync/madeUpSyncIds.js").forgetMadeUpSyncIds();
      await initializeDatabase(B);
      await sync("B", B, 3);
      await sync("A", A, 2);
      breakStorage(false);
      for (const db of [A, B]) {
        for (const label of workouts) assert.ok(things(db).includes(level.edit[0] === "label" && label === "Workout X" ? "Edited" : label), "a workout is lost");
        if (level.local !== "Set") for (const each of content) assert.ok(names(db).includes(each), "content is lost");
        assertInCloud(db, "without the list");
      }
      await assertAtRest({ A, B }, "without the list");
    };
  }
}

cases["the app stops between start-up and writing the list down: the next start does it"] = async () => {
  const { A, B } = await twoPhones();
  const level = LEVELS[5];
  const row = pick(B, level);
  const before = counts();
  run(B, `UPDATE "${level.local}" SET sync_id = NULL, sync_version = 0 WHERE ${level.id} = ?`, row[level.id]);
  breakStorage(true);
  await initializeDatabase(B);
  breakStorage(false);
  load("src/Services/cloudSync/madeUpSyncIds.js").forgetMadeUpSyncIds();
  await initializeDatabase(B);
  editOn(B, level, row);
  await sync("B", B, 2);
  await sync("A", A, 2);
  assert.deepStrictEqual(counts(), before);
  await assertAtRest({ A, B }, "written down at the second start");
};

// Two workouts of one date and type: an old one without a sync id, and one that
// took its cloud row over. The old one is edited here after start-up.
for (const editedLast of ["the phone's", "the cloud's"]) {
  cases[`a workout with a made-up id is edited, its cloud row is another's of the same date and type, and ${editedLast} is the newest`] = async () => {
    const { A, B } = await twoPhones();
    const id = await looseWorkout("B", B, "Mine", new Date(2030, 5, 6));
    await sync("B", B, 2);
    const [mine] = local(B, "SELECT * FROM Workout_Type_Instance WHERE workout_id = ?", id);
    const names = localNames(B, id);
    run(B, "UPDATE Workout_Type_Instance SET sync_id = NULL, sync_version = 0 WHERE workout_id = ?", id);
    await initializeDatabase(B);
    const place = cloudRow("workout_type_instance", mine.cloud_id);
    Object.assign(place, { sync_id: "theirs", label: "Theirs", sync_version: now(), local_workout_type_instance_id: 900 });
    run(B, "UPDATE Workout_Type_Instance SET note = NULL, label = 'Mine, edited', needs_sync = 1, sync_version = ? WHERE workout_id = ?".replace("note = NULL, ", ""), now(), id);
    if (editedLast === "the cloud's") place.sync_version = now();
    await sync("B", B, 3);
    await sync("A", A, 2);
    for (const db of [A, B]) {
      const labels = local(db, "SELECT label FROM Workout_Type_Instance").map((row) => row.label);
      assert.ok(labels.includes("Mine, edited"), "the phone's was written over");
      assert.ok(labels.includes("Theirs"), "the cloud's was written over");
      const [found] = local(db, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = 'Mine, edited'");
      assert.deepStrictEqual(localNames(db, found.id), names, "its exercises");
      assertInCloud(db, "two of one date");
    }
    await assertAtRest({ A, B }, "two of one date");
  };
}

cases["two phones made a loose day for the same date: a new phone gets the workouts of both"] = async () => {
  const { A, B } = await twoPhones();
  const date = new Date(2030, 5, 6);
  await looseWorkout("A", A, "First", date);
  await sync("A", A, 2);
  const [first] = local(A, "SELECT d.* FROM Day d JOIN Workout_Type_Instance w ON w.day_id = d.day_id WHERE w.label = 'First'");
  // An older build uploaded the second as a day of its own.
  const id = await looseWorkout("A", A, "Second", date);
  await sync("A", A, 2);
  const [workout] = local(A, "SELECT * FROM Workout_Type_Instance WHERE workout_id = ?", id);
  rows("Day").push({ ...cloudRow("Day", first.cloud_id), id: 9999, sync_id: "day-two", local_day_id: 901 });
  Object.assign(cloudRow("workout_type_instance", workout.cloud_id), { cloud_day_id: 9999, sync_version: workout.sync_version + 1 });
  const C = await startPhone();
  await sync("C", C, 2);
  await sync("B", B, 2);
  for (const db of [C, B]) {
    const labels = local(db, "SELECT label FROM Workout_Type_Instance WHERE date = '06.06.2030' ORDER BY 1").map((row) => row.label);
    assert.deepStrictEqual(labels, ["First", "Second"]);
  }
  assert.strictEqual(rows("Day").filter((day) => day.date === cloudRow("Day", first.cloud_id).date && !day.is_deleting).length, 2, "a day was removed");
  await sync("A", A, 2);
  await sync("B", B);
  await assertAtRest({ A, B, C }, "two days of one date");
};

// Every phone counts from one, so two cloud rows can carry the same number, and
// one from before sync ids has nothing else to tell it by.
for (const idless of ["the first", "the second", "every row"]) {
  cases[`rows with the same numbers in the cloud, ${idless} without a sync id: a new phone gets both`] = async () => {
    await twoPhones();
    seedWorkout({ id: 31, number: 7, date: "2030-02-01", exercises: [[41, "Exercise G", 11], [42, "Exercise H", 12]] });
    seedWorkout({ id: 51, number: 7, date: "2030-02-02", exercises: [[61, "Exercise I", 13], [62, "Exercise J", 14]] });
    for (const level of LEVELS) {
      rows(level.cloud).forEach((row, index) => {
        const date = level.cloud === "Day" || level.cloud === "workout_type_instance" ? row.date : null;
        const isFirst = date === "2030-02-01" || [41, 42].includes(row.id) || [41, 42].includes(row.cloud_exercise_instance_id);
        const isSecond = date === "2030-02-02" || [61, 62].includes(row.id) || [61, 62].includes(row.cloud_exercise_instance_id);
        const number = Object.keys(row).find((key) => key.startsWith("local_") && key !== "local_watchers");
        if (level.cloud === "exercise_instance" || level.cloud === "set") row[number] = 1 + (index % 2);
        if (idless === "every row" || (idless === "the first" ? isFirst : isSecond)) Object.assign(row, { sync_id: null, sync_version: 1 });
      });
    }
    const C = await startPhone();
    await sync("C", C, 3);
    const D = await startPhone();
    await sync("D", D, 3);
    for (const db of [C, D]) {
      const found = local(db, "SELECT workout_id AS id, date FROM Workout_Type_Instance ORDER BY date");
      const names = (date) => localNames(db, found.find((row) => row.date === date).id);
      assert.deepStrictEqual(names("01.02.2030"), ["Exercise G 11", "Exercise H 12"]);
      assert.deepStrictEqual(names("02.02.2030"), ["Exercise I 13", "Exercise J 14"]);
      assert.strictEqual(found.length, rows("workout_type_instance").length);
    }
    await assertAtRest({ C, D }, "the same numbers");
  };
}

cases["a new workout gets the numbers of an old one the cloud holds without sync ids: it is not written over it"] = async () => {
  const { A, B } = await twoPhones();
  seedWorkout({ id: 31, number: 7, date: "2030-02-01", exercises: [[41, "Exercise G", 11], [42, "Exercise H", 12]] });
  const old = [["Day", [31]], ["workout_type_instance", [31]], ["exercise_instance", [41, 42]], ["set", rows("set").filter((row) => [41, 42].includes(row.cloud_exercise_instance_id)).map((row) => row.id)]];
  for (const [table, ids] of old) {
    const level = LEVELS.find((each) => each.cloud === table);
    const next = local(B, `SELECT MAX(${level.id}) AS id FROM "${level.local}"`)[0].id + 1;
    ids.forEach((id, index) => {
      const row = cloudRow(table, id);
      const number = Object.keys(row).find((key) => key.startsWith("local_") && key !== "local_watchers");
      Object.assign(row, { sync_id: null, sync_version: 1, [number]: next + index });
    });
  }
  const id = await looseWorkout("B", B, "New", new Date(2030, 5, 6));
  const names = localNames(B, id);
  await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(B));
  await settle();
  await sync("B", B, 2);
  await sync("A", A, 2);
  const C = await startPhone();
  await sync("C", C, 2);
  for (const db of [A, B, C]) {
    const find = (date) => local(db, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE date = ?", date).map((row) => localNames(db, row.id));
    assert.deepStrictEqual(find("01.02.2030"), [["Exercise G 11", "Exercise H 12"]], "the old one");
    assert.deepStrictEqual(find("06.06.2030"), [names], "the new one");
  }
  await assertAtRest({ A, B, C }, "a new workout with old numbers");
};

// An older build put a new exercise in an old one's row and place, and gave it the
// old one's sync id. Nothing renames an exercise, so two names are two exercises.
for (const [edited, sameVersion] of [[false, false], [true, false], [false, true], [true, true]]) {
  cases[`an exercise with the sync id of this one but another name is another, ${edited ? "also when this one is edited" : "this one untouched"}${sameVersion ? ", at the same version" : ""}`] = async () => {
    const { A, B } = await twoPhones();
    const level = LEVELS[5];
    const row = pick(B, level);
    const names = localNames(B, row.workout_type_instance_id);
    // Phone A holds the new one: it is what A sees in that place.
    const taken = cloudRow("exercise_instance", row.cloud_exercise_instance_id);
    const version = now();
    Object.assign(taken, { exercise_name: "Exercise F", sync_version: version });
    run(A, "UPDATE Exercise_Instance SET exercise_name = 'Exercise F', sync_version = ? WHERE sync_id = ?", version, row.sync_id);
    if (edited) editOn(B, level, row);
    // Its set too: with the same sync id, but another weight.
    const [set] = local(B, 'SELECT * FROM "Set" WHERE exercise_instance_id = ?', row.exercise_instance_id);
    Object.assign(cloudRow("set", set.cloud_id), { weight: 77, sync_version: version });
    run(A, 'UPDATE "Set" SET weight = 77, sync_version = ? WHERE sync_id = ?', version, set.sync_id);
    if (sameVersion) {
      const [{ sync_version: mine }] = local(B, "SELECT sync_version FROM Exercise_Instance WHERE exercise_instance_id = ?", row.exercise_instance_id);
      taken.sync_version = mine;
      run(A, "UPDATE Exercise_Instance SET sync_version = ? WHERE sync_id = ?", mine, row.sync_id);
      cloudRow("set", set.cloud_id).sync_version = set.sync_version;
      run(A, 'UPDATE "Set" SET sync_version = ? WHERE sync_id = ?', set.sync_version, set.sync_id);
    }
    if (!sameVersion) {
      for (const each of [taken, cloudRow("set", set.cloud_id)]) each.last_updated = new Date(version * 1000).toISOString();
    }
    await sync("B", B, 2);
    await sync("A", A, 2);
    await sync("B", B, 2);
    for (const db of [A, B]) {
      const [workout] = local(db, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = 'Workout X'");
      const found = localNames(db, workout.id).map((each) => each.replace(/ [^ ]*$/, ""));
      for (const name of [...names.map((each) => each.replace(/ [^ ]*$/, "")), "Exercise F"]) assert.ok(found.includes(name), `${name} is lost`);
      const setsOf = (name) => local(db, 'SELECT s.weight FROM "Set" s JOIN Exercise_Instance e USING (exercise_instance_id) WHERE e.workout_type_instance_id = ? AND e.exercise_name = ?', workout.id, name).map((each) => each.weight);
      assert.deepStrictEqual(setsOf("Exercise F"), [77], "the other one's set");
      assert.deepStrictEqual(setsOf("Exercise A"), [set.weight], "this one's set");
      assertInCloud(db, "two names");
    }
    await assertAtRest({ A, B }, "two names");
  };
}

cases["a name corrected in the catalogue does not double the exercise"] = async () => {
  const { A, B } = await twoPhones();
  const before = counts();
  const row = pick(B, LEVELS[5]);
  cloudRow("exercise_instance", row.cloud_exercise_instance_id).exercise_name = "Exercise AA";
  await sync("B", B, 2);
  await sync("A", A, 2);
  assert.deepStrictEqual(counts(), before);
};

// A delete carries only ids, and an older build could give a new record the ids
// of an old one. Deleted here before this phone has seen that: only the old goes.
const DELETES = {
  workout: (db, id) => programService.deleteWorkout(db, id),
  exercise: (db, id) => weightliftingService.deleteExercise(db, local(db, "SELECT exercise_instance_id AS id FROM Exercise_Instance WHERE workout_type_instance_id = ?", id)[0].id),
  set: (db, id) => weightliftingService.deleteSet(db, local(db, 'SELECT s.sets_id AS id FROM "Set" s JOIN Exercise_Instance e USING (exercise_instance_id) WHERE e.workout_type_instance_id = ?', id)[0].id),
};
const pushOn = async (name, db) => {
  usePhone(name);
  await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(db)).catch(() => {});
  await settle();
};
/** A loose workout on both phones, with its cloud rows. */
async function sharedWorkout({ inProgram = false } = {}) {
  const { A, B } = await twoPhones();
  if (!inProgram) {
    await looseWorkout("A", A, "Loose", new Date(2030, 5, 6));
    await sync("A", A, 2);
    await sync("B", B, 2);
  }
  const [workout] = local(B, "SELECT * FROM Workout_Type_Instance WHERE label = ?", inProgram ? "Workout X" : "Loose");
  await openWorkout(B, workout.workout_id).catch(() => {});
  await settle();
  const exercise = rows("exercise_instance").find((row) => row.cloud_workout_type_instance_id === workout.cloud_id);
  const set = rows("set").find((row) => row.cloud_exercise_instance_id === exercise.id);
  return { A, B, id: workout.workout_id, cloudIds: { workout: workout.cloud_id, exercise: exercise.id, set: set.id } };
}
const TABLE_OF = { workout: "workout_type_instance", exercise: "exercise_instance", set: "set" };
const isLive = (level, id) => { const row = cloudRow(TABLE_OF[level], id); return Boolean(row) && !row.is_deleting && !row.deleted_at; };

for (const [level, remove] of Object.entries(DELETES)) {
  for (const first of ["a push", "a full sync"]) {
    cases[`a ${level} is deleted here whose ids are a newer workout's in the cloud, then ${first}: the newer one stays whole`] = async () => {
      const { B, id, cloudIds } = await sharedWorkout();
      // Handed out by the app's own counter, so the delete after it has a higher one.
      const stamp = () => {
        const version = load("src/Utils/syncUtils.js").createNextSyncVersion();
        return { sync_version: version, last_updated: new Date(version * 1000).toISOString() };
      };
      usePhone("B");
      Object.assign(cloudRow("workout_type_instance", cloudIds.workout), { ...stamp(), date: "2031-05-05", label: "Newer" });
      Object.assign(cloudRow("exercise_instance", cloudIds.exercise), stamp());
      Object.assign(cloudRow("set", cloudIds.set), { ...stamp(), weight: 77 });
      if (first === "a push") watchRequests((table, query) => query.op !== "select");
      await remove(B, id);
      await settle();
      watchRequests(null);
      if (first === "a push") await pushOn("B", B);
      await sync("B", B, 2);
      for (const [each, cloudId] of Object.entries(cloudIds)) assert.ok(isLive(each, cloudId), `the newer ${each} was deleted`);
      const C = await startPhone();
      await sync("C", C, 2);
      const [newer] = local(C, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = 'Newer'");
      assert.ok(localNames(C, newer.id).some((name) => name.endsWith(" 77")), "the newer workout is not whole on a new phone");
    };
  }

  for (const inProgram of [false, true]) {
    for (const how of ["", ", offline", ", after the other phone edited it", ", edited here just before"]) {
      cases[`an ordinary ${level} ${inProgram ? "in a program" : "outside programs"} is deleted${how}: it goes on both phones`] = async () => {
        const { A, B, id, cloudIds } = await sharedWorkout({ inProgram });
        if (how.includes("other phone")) {
          for (const [each, cloudId] of Object.entries(cloudIds)) Object.assign(cloudRow(TABLE_OF[each], cloudId), { sync_version: cloudRow(TABLE_OF[each], cloudId).sync_version + 1, note: "x" });
          for (const each of LEVELS.slice(4)) run(B, `UPDATE "${each.local}" SET sync_version = sync_version + 5`);
        }
        usePhone("B");
        if (how.includes("edited here")) for (const each of LEVELS.slice(4)) run(B, `UPDATE "${each.local}" SET needs_sync = 1, sync_version = sync_version + 5`);
        if (how.includes("offline")) watchRequests(() => true);
        await remove(B, id);
        await settle();
        watchRequests(null);
        await pushOn("B", B);
        await sync("B", B, 2);
        await sync("A", A, 2);
        await sync("B", B, 2);
        assert.ok(!isLive(level, cloudIds[level]), `the ${level} is still in the cloud`);
        const [column, table] = { workout: ["workout_id", "Workout_Type_Instance"], exercise: ["exercise_instance_id", "Exercise_Instance"], set: ["sets_id", "Set"] }[level];
        for (const db of [A, B]) assert.strictEqual(local(db, `SELECT ${column} FROM "${table}" WHERE cloud_id = ?`, cloudIds[level]).length, 0, "still on a phone");
        // What the row said is not needed any more, and goes at the next look.
        await load("src/Services/cloudSync/ownDeletes.js").loadQueuedDeletes(B);
        assert.strictEqual(local(B, "SELECT 1 FROM Sync_Outbox").length, 0, "a note was left behind");
      };
    }
  }
}

for (const first of ["a push", "a full sync"]) {
  for (const edited of ["exercise", "set", "exercise and set"]) {
    cases[`the ${edited} of an old workout is edited here, and all its ids are a newer workout's, then ${first}: both stay whole`] = async () => {
      const { A, B, id, cloudIds } = await sharedWorkout();
      const { createNextSyncVersion } = load("src/Utils/syncUtils.js");
      const stamp = () => {
        const version = createNextSyncVersion();
        return { sync_version: version, last_updated: new Date(version * 1000).toISOString() };
      };
      Object.assign(cloudRow("workout_type_instance", cloudIds.workout), { ...stamp(), date: "2031-05-05", label: "Newer" });
      Object.assign(cloudRow("exercise_instance", cloudIds.exercise), stamp());
      Object.assign(cloudRow("set", cloudIds.set), { ...stamp(), weight: 77 });
      if (edited.includes("exercise")) run(B, "UPDATE Exercise_Instance SET note = 'Mine', needs_sync = 1, last_updated = 0, sync_version = ? WHERE workout_type_instance_id = ?", createNextSyncVersion(), id);
      if (edited.includes("set")) run(B, 'UPDATE "Set" SET weight = 55, needs_sync = 1, last_updated = 0, sync_version = ? WHERE exercise_instance_id IN (SELECT exercise_instance_id FROM Exercise_Instance WHERE workout_type_instance_id = ?)', createNextSyncVersion(), id);
      const mine = localNames(B, id);
      if (first === "a push") await pushOn("B", B);
      await sync("B", B, 3);
      await sync("A", A, 2);
      const C = await startPhone();
      await sync("C", C, 2);
      for (const db of [B, C]) {
        const names = (label) => local(db, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = ?", label).flatMap((row) => localNames(db, row.id));
        assert.ok(names("Newer").some((name) => name.endsWith(" 77")), "the newer one lost its set");
        for (const name of mine) assert.ok(names("Loose").includes(name), "the old one is not whole");
      }
    };
  }
}

cases["a delete an older version left waiting says nothing about the row: it is not deleted in the cloud, and comes back"] = async () => {
  const { A, B, id, cloudIds } = await sharedWorkout();
  watchRequests(() => true);
  usePhone("B");
  await DELETES.workout(B, id);
  await settle();
  watchRequests(null);
  run(B, "DELETE FROM Sync_Outbox");
  await pushOn("B", B);
  await sync("B", B, 2);
  await sync("A", A, 2);
  for (const [each, cloudId] of Object.entries(cloudIds)) assert.ok(isLive(each, cloudId), each);
  assert.strictEqual(local(B, "SELECT 1 FROM Workout_Type_Instance WHERE label = 'Loose'").length, 1);
};

const OLD_WORKOUT = "w11";
const OLD_NAMES = ["Exercise B 10", "Exercise C 5"];
const workoutBy = (db, syncId) => local(db, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE sync_id = ?", syncId)[0]?.id;

/** The loose workout's day, workout, first exercise and its set are a newer workout's; its second exercise lies under it still. */
function takeOverWorkout() {
  const stamp = { sync_version: now(), last_updated: new Date(clock * 1000).toISOString() };
  Object.assign(cloudRow("Day", 11), { ...stamp, sync_id: "newer-day", date: "2030-06-06" });
  Object.assign(cloudRow("workout_type_instance", 11), { ...stamp, sync_id: "newer-workout", date: "2030-06-06", label: "Newer" });
  Object.assign(cloudRow("exercise_instance", 21), { ...stamp, sync_id: "newer-exercise", exercise_name: "Exercise F" });
  Object.assign(cloudRow("set", 101), { ...stamp, sync_id: "newer-set", weight: 77 });
}
const newerImage = () => JSON.stringify([["Day", 11], ["workout_type_instance", 11], ["exercise_instance", 21], ["set", 101]].map(([table, id]) => ({ ...cloudRow(table, id), local_watchers: 0 })));

cases["a whole workout: it comes back on every phone, the newer one stays, and the phones come to rest"] = async () => {
  const { A, B } = await twoPhones();
  takeOverWorkout();
  const newer = newerImage();
  // Phone C follows the cloud, so it starts with only the newer one.
  const C = await startPhone();
  await sync("C", C, 2);
  assert.ok(!workoutBy(C, OLD_WORKOUT));

  for (let round = 1; round <= 4; round += 1) {
    for (const [name, db] of [["B", B], ["C", C], ["A", A]]) {
      await sync(name, db);
      if (db !== C) assert.deepStrictEqual(localNames(db, workoutBy(db, OLD_WORKOUT)), OLD_NAMES, `round ${round}: phone ${name} lost it`);
      assert.strictEqual(newerImage(), newer, `round ${round}: phone ${name} wrote to the newer one`);
    }
  }
  for (const [name, db] of [["A", A], ["B", B], ["C", C]]) {
    assert.deepStrictEqual(localNames(db, workoutBy(db, OLD_WORKOUT)), OLD_NAMES, `the old workout on phone ${name}`);
    assert.deepStrictEqual(localNames(db, workoutBy(db, "newer-workout")), ["Exercise F 77"], `the newer workout on phone ${name}`);
    assertInCloud(db, `phone ${name}`);
  }
  await assertAtRest({ A, B, C }, "three phones");
};

cases["an upload without a pull takes along what lies under it"] = async () => {
  const { B } = await twoPhones();
  takeOverWorkout();
  const newer = newerImage();
  usePhone("B");
  for (const [table, column, value] of [["Workout_Type_Instance", "label", "Edited"], ["Exercise_Instance", "note", "Edited"]]) {
    const where = table === "Workout_Type_Instance" ? "sync_id = 'w11'" : "sync_id = 'e21'";
    run(B, `UPDATE ${table} SET ${column} = ?, needs_sync = 1, sync_version = ? WHERE ${where}`, value, now() + 60);
  }
  for (let round = 0; round < 3; round += 1) {
    await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(B));
    await settle();
  }
  assert.strictEqual(newerImage(), newer);
  const own = rows("workout_type_instance").filter((row) => row.sync_id === OLD_WORKOUT);
  assert.strictEqual(own.length, 1);
  const exercises = rows("exercise_instance").filter((row) => row.cloud_workout_type_instance_id === own[0].id);
  assert.deepStrictEqual(exercises.map((row) => row.sync_id).sort(), ["e21", "e22"]);
  assert.strictEqual(rows("set").filter((row) => exercises.some((exercise) => exercise.id === row.cloud_exercise_instance_id)).length, 2);
};

cases["the connection goes at any write: the next syncs finish it"] = async () => {
  let gotThrough = false;
  for (let nth = 1; !gotThrough; nth += 1) {
    assert.ok(nth < 60, "the sync never got through");
    const { B } = await twoPhones();
    takeOverWorkout();
    const newer = newerImage();
    const start = writeCount();
    failNextWrite(nth);
    await sync("B", B);
    gotThrough = writeCount() - start < nth;
    assert.deepStrictEqual(localNames(B, workoutBy(B, OLD_WORKOUT)), OLD_NAMES, `write ${nth}`);
    failNextWrite(0);
    await sync("B", B, 3);
    assert.deepStrictEqual(localNames(B, workoutBy(B, OLD_WORKOUT)), OLD_NAMES, `write ${nth}, after`);
    assert.strictEqual(newerImage(), newer, `write ${nth}: the newer one was written to`);
    assertInCloud(B, `write ${nth}`);
    await assertAtRest({ B }, `write ${nth}`);
  }
};

cases["opening the old workout before a sync leaves it alone"] = async () => {
  const { B } = await twoPhones();
  takeOverWorkout();
  usePhone("B");
  const id = workoutBy(B, OLD_WORKOUT);
  // One set is missing here, which is what makes the screen ask the cloud.
  run(B, "DELETE FROM \"Set\" WHERE sync_id = 's22'");
  await openWorkout(B, id);
  assert.deepStrictEqual(localNames(B, id), OLD_NAMES);
};

// The cloud no longer knows of the delete: the row that said so is the newer
// workout's now. A delete to do again is better than a workout lost.
cases["a workout deleted on one phone, then taken over, comes back from the other"] = async () => {
  const { A, B } = await twoPhones();
  usePhone("A");
  await programService.deleteWorkout(A, workoutBy(A, OLD_WORKOUT));
  await settle();
  await sync("A", A);
  for (const [table, id] of [["Day", 11], ["workout_type_instance", 11], ["exercise_instance", 21], ["set", 101]]) {
    const row = cloudRow(table, id);
    if (row) Object.assign(row, { is_deleting: false, deleted_at: null, delete_requested_at: null });
  }
  takeOverWorkout();
  const newer = newerImage();
  await sync("B", B, 3);
  await sync("A", A, 2);
  await sync("B", B, 2);
  assert.ok(workoutBy(B, OLD_WORKOUT), "it is still on the phone that had it");
  assert.strictEqual(newerImage(), newer);
  await assertAtRest({ A, B }, "after it came back");
};

// A day is a date, not a thing the person made: both phones make one for the
// same date. The phones settle on it, and each workout stays on its date.
cases["two phones that each made a workout on the same new date come to rest"] = async () => {
  const { A, B } = await twoPhones();
  const [recent] = local(A, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE sync_id = 'w11'");
  for (const [name, db] of [["A", A], ["B", B]]) {
    usePhone(name);
    failNextWrite(1);
    await programService.copyWorkoutToStandaloneDate(db, { workoutId: recent.id, date: new Date(2030, 5, 6), startedFrom: "recent" });
    await settle();
  }
  failNextWrite(0);
  for (let round = 0; round < 3; round += 1) {
    await sync("A", A);
    await sync("B", B);
  }
  await assertAtRest({ A, B }, "the same date");
  for (const db of [A, B]) {
    const days = local(db, "SELECT d.date FROM Workout_Type_Instance w JOIN Day d ON d.day_id = w.day_id WHERE w.sync_id != 'w11' AND w.label IS NOT 'Workout X'");
    assert.deepStrictEqual(days.length, 2);
    assert.strictEqual(new Set(days.map((day) => day.date)).size, 1);
  }
};

// An older build gave a new workout the sync id of the old one it took over, so
// the ids say nothing. Outside a program the date does: it never changes.
for (const editedOn of [null, "old phone", "new phone"]) {
  cases[`the same sync id, two dates${editedOn ? `, edited on the ${editedOn}` : ""}`] = async () => {
    const { A, B } = await twoPhones();
    takeOverWorkout();
    for (const [table, id, syncId] of [["Day", 11, "day11"], ["workout_type_instance", 11, "w11"], ["exercise_instance", 21, "e21"], ["set", 101, "s21"]]) {
      cloudRow(table, id).sync_id = syncId;
    }
    // The phone it was made on. The old one's second exercise is not under it there.
    const C = await startPhone();
    await sync("C", C);
    const newest = local(C, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = 'Newer'")[0].id;
    const old = workoutBy(B, OLD_WORKOUT);
    if (editedOn === "old phone") {
      run(B, "UPDATE Workout_Type_Instance SET label = 'Push 2', needs_sync = 1, sync_version = ? WHERE workout_id = ?", now() + 60, old);
      run(B, "UPDATE \"Set\" SET reps = 9, needs_sync = 1, sync_version = ? WHERE sync_id = 's21'", now() + 60);
    }
    if (editedOn === "new phone") run(C, "UPDATE Workout_Type_Instance SET note = NULL, done = 1, needs_sync = 1, sync_version = ? WHERE workout_id = ?".replace("note = NULL, ", ""), now() + 60, newest);

    for (let round = 0; round < 3; round += 1) {
      for (const [name, db] of [["B", B], ["C", C], ["A", A]]) await sync(name, db);
    }
    assert.deepStrictEqual(localNames(B, old), OLD_NAMES, "the old one changed");
    for (const [name, db] of [["A", A], ["B", B], ["C", C]]) {
      const found = local(db, "SELECT workout_id AS id, date FROM Workout_Type_Instance WHERE label = 'Newer'");
      assert.deepStrictEqual(found.map((row) => row.date), ["06.06.2030"], `the newer one on phone ${name}`);
      assert.ok(localNames(db, found[0].id).includes("Exercise F 77"), `the newer one's set on phone ${name}`);
      assertInCloud(db, `phone ${name}`);
    }
    await assertAtRest({ A, B, C }, "two dates");
  };
}

cases["a program that is moved takes its workouts along: not two records"] = async () => {
  const { A, B } = await twoPhones();
  const [day] = local(A, "SELECT d.day_id AS id FROM Day d JOIN Workout_Type_Instance w ON w.day_id = d.day_id WHERE w.label = 'Workout X'");
  const count = rows("workout_type_instance").length;
  run(A, "UPDATE Day SET date = '08.02.2030', needs_sync = 1, sync_version = ? WHERE day_id = ?", now(), day.id);
  run(A, "UPDATE Workout_Type_Instance SET date = '08.02.2030', needs_sync = 1, sync_version = ? WHERE label = 'Workout X'", now());
  await sync("A", A);
  await sync("B", B, 2);
  assert.strictEqual(rows("workout_type_instance").length, count);
  assert.strictEqual(local(B, "SELECT date FROM Workout_Type_Instance WHERE label = 'Workout X'")[0].date, "08.02.2030");
  await assertAtRest({ A, B }, "a moved program");
};

// Two rows on one phone are two records, whatever they share.
for (const level of LEVELS.slice(4)) {
  for (const shares of ["the sync id and the cloud row", "the sync id, and the cloud row is gone"]) {
    cases[`two of ${level.local} on one phone share ${shares}`] = async () => {
      const { B } = await twoPhones();
      const row = pick(B, level);
      const [other] = local(B, `SELECT * FROM "${level.local}" WHERE ${level.id} != ?`, row[level.id]);
      run(B, `UPDATE "${level.local}" SET sync_id = ?, cloud_id = ?, ${level.cloudId} = ? WHERE ${level.id} = ?`, row.sync_id, row.cloud_id, row.cloud_id, other[level.id]);
      // The cloud row it had goes too, or that one comes back as a third.
      removeFromCloud(level, other.cloud_id);
      if (shares.includes("gone")) cloud.tables[level.cloud] = rows(level.cloud).filter((each) => each.id !== row.cloud_id);
      const names = () => local(B, "SELECT workout_id AS id FROM Workout_Type_Instance ORDER BY 1").map(({ id }) => localNames(B, id)[0]);
      const before = names();
      await sync("B", B, 3);
      assert.deepStrictEqual(names().slice(0, before.length), before);
      const both = [row, other].map((each) => local(B, `SELECT * FROM "${level.local}" WHERE ${level.id} = ?`, each[level.id])[0]);
      assert.notStrictEqual(both[0].sync_id, both[1].sync_id);
      assert.notStrictEqual(both[0].cloud_id, both[1].cloud_id);
      for (const each of both) assert.strictEqual(cloudRow(level.cloud, each.cloud_id)?.sync_id, each.sync_id);
      await assertAtRest({ B }, "two rows apart");
    };
  }
}

// What the app does before a full sync must not write into a shared cloud row.
for (const level of LEVELS.slice(4)) {
  for (const path of ["an upload alone", "opening the workout"]) {
    cases[`two of ${level.local} share a cloud row, and first comes ${path}`] = async () => {
      const { B } = await twoPhones();
      const row = pick(B, level);
      const [other] = local(B, `SELECT * FROM "${level.local}" WHERE ${level.id} != ?`, row[level.id]);
      run(B, `UPDATE "${level.local}" SET sync_id = ?, cloud_id = ?, ${level.cloudId} = ? WHERE ${level.id} = ?`, row.sync_id, row.cloud_id, row.cloud_id, other[level.id]);
      removeFromCloud(level, other.cloud_id);
      editOn(B, level, other);
      const image = takenImage(level, row.cloud_id);
      const names = () => local(B, "SELECT workout_id AS id FROM Workout_Type_Instance ORDER BY 1").map(({ id }) => localNames(B, id));
      const before = names();
      usePhone("B");
      if (path === "an upload alone") await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(B));
      else for (const { id } of local(B, "SELECT workout_id AS id FROM Workout_Type_Instance")) await openWorkout(B, id);
      await settle();
      assert.strictEqual(takenImage(level, row.cloud_id), image, "the other's cloud row was written to");
      assert.deepStrictEqual(names(), before);
      await sync("B", B, 3);
      assert.strictEqual(takenImage(level, row.cloud_id), image, "written to by the full sync");
      assert.deepStrictEqual(names(), before);
      assertInCloud(B, "apart");
      await assertAtRest({ B }, "apart");
    };
  }
}

// ---- cloud rows that are gone ----

/** The row and all under it are gone from the cloud, and no phone was told. */
function removeFromCloud(level, id) {
  const child = childOf(level);
  if (child) rows(child.cloud).filter((row) => row[level.cloudId] === id).forEach((row) => removeFromCloud(child, row.id));
  cloud.tables[level.cloud] = rows(level.cloud).filter((row) => row.id !== id);
}
const counts = () => LEVELS.map((level) => rows(level.cloud).length);
const dirty = (db) => LEVELS.reduce((sum, level) => sum + local(db, `SELECT 1 FROM "${level.local}" WHERE needs_sync = 1`).length, 0);

/** The other phone has never told the cloud what it holds. */
const forgetOtherPhones = (name) => { cloud.tables[WATCHERS] = rows(WATCHERS).filter((row) => row.device_id === name); };

for (const level of LEVELS) {
  cases[`${level.local} gone from the cloud, and no other phone: it goes up again with all under it`] = async () => {
    const { A, B } = await twoPhones();
    forgetOtherPhones("B");
    const row = pick(B, level);
    const before = counts();
    const tree = treeOf(B, level, row);
    removeFromCloud(level, row.cloud_id);
    await sync("B", B, 3);
    assert.deepStrictEqual(treeOf(B, level, row), tree);
    assert.deepStrictEqual(counts(), before);
    assertInCloud(B, "after it was gone");
    await sync("A", A, 2);
    assert.deepStrictEqual(counts(), before, "the other phone doubled it");
    await assertAtRest({ A, B }, "after it was gone");
  };
}

/** A loose workout of `name`, with one exercise and one set. -> its id here. */
async function looseWorkout(name, db, label, date) {
  usePhone(name);
  await programService.createQuickWorkout(db, { date, workoutType: "Resistance", label });
  const [{ id }] = local(db, "SELECT max(workout_id) AS id FROM Workout_Type_Instance");
  await weightliftingService.addExerciseToWorkout(db, { workoutId: id, exerciseName: "Exercise D" });
  await settle();
  return id;
}
const LOOSE = {
  Day: "day_id IN (SELECT day_id FROM Workout_Type_Instance WHERE workout_id = ?)",
  Workout_Type_Instance: "workout_id = ?",
  Exercise_Instance: "workout_type_instance_id = ?",
  Set: "exercise_instance_id IN (SELECT exercise_instance_id FROM Exercise_Instance WHERE workout_type_instance_id = ?)",
};

// Another phone in the list may have deleted it. But a phone that started over is
// a new one to the cloud, and its earlier self stands there too. In doubt it goes
// up: a deleted row that comes back is better than a newest one no other phone has.
for (const level of LEVELS.slice(3)) {
  for (const who of ["another phone", "its own earlier self"]) {
    cases[`${level.local} gone from the cloud, with ${who} in the cloud's list of phones: it goes up again`] = async () => {
      const { A, B } = await twoPhones();
      const target = await looseWorkout("B", B, "One", new Date(2030, 4, 5));
      await sync("B", B, 2);
      if (who === "another phone") await sync("A", A, 2);
      else rows(WATCHERS).forEach((each) => { if (each.device_id === "A") each.device_id = "before"; });
      const row = local(B, `SELECT * FROM "${level.local}" WHERE ${LOOSE[level.local]}`, target)[0];
      const before = counts();
      const names = localNames(B, target);
      removeFromCloud(level, row.cloud_id);
      await sync("B", B, 3);
      assert.deepStrictEqual(localNames(B, target), names, "lost on the phone");
      assert.deepStrictEqual(counts(), before);
      assertInCloud(B, "it was gone");
      const C = await startPhone();
      await sync("C", C, 2);
      assert.deepStrictEqual(localNames(C, local(C, "SELECT workout_id AS id FROM Workout_Type_Instance WHERE label = 'One'")[0].id), names, "a new phone");
      await assertAtRest({ B }, "a gone row");
    };
  }
}

cases["only the program's own row is gone, and it was the only one"] = async () => {
  const { A, B } = await twoPhones();
  const before = counts();
  cloud.tables.Program = [];
  await sync("B", B, 3);
  await sync("A", A, 2);
  assert.deepStrictEqual(counts(), before);
  assertInCloud(B, "the only program");
  const C = await startPhone();
  await sync("C", C, 2);
  assert.strictEqual(local(C, "SELECT 1 FROM Workout_Type_Instance WHERE label = 'Workout X'").length, 1, "a new phone gets its workout");
  await assertAtRest({ A, B, C }, "the only program");
};

cases["the cloud shows nothing at all: nothing goes up again until it does"] = async () => {
  const { B } = await twoPhones();
  LEVELS.forEach((level) => { cloud.tables[level.cloud] = []; });
  await sync("B", B, 2);
  assert.strictEqual(dirty(B), 0);
  usePhone("B");
  await programService.createQuickWorkout(B, { workoutType: "Resistance", label: "Newest" });
  await settle();
  await sync("B", B, 3);
  assertInCloud(B, "after the next workout");
};

cases["marked as deleted is not gone: another phone's delete stays"] = async () => {
  const { A, B } = await twoPhones();
  usePhone("A");
  await programService.deleteWorkout(A, workoutBy(A, OLD_WORKOUT));
  await settle();
  await sync("A", A, 2);
  await sync("B", B, 3);
  await sync("A", A, 2);
  assert.strictEqual(workoutBy(B, OLD_WORKOUT), undefined);
  assert.strictEqual(rows("workout_type_instance").filter((row) => row.sync_id === OLD_WORKOUT && !row.is_deleting).length, 0);
};

// "Not in the answer" is not proof. None of these may send anything again.
const UNSURE = {
  "a download cut off at two rows": () => capAnswers(2),
  "an expired session": () => expireSession(),
  "the request for the missing ones fails": () => {
    capAnswers(2);
    watchRequests((_table, query) => query.op === "select" && query.filters.length === 2 && query.orders.length === 0 && query.limit == null && !query.single && !query.head);
  },
  "another user is signed in": () => signIn("00000000-0000-4000-8000-00000000000b"),
};
for (const [name, happens] of Object.entries(UNSURE)) {
  cases[`not proof that rows are gone: ${name}`] = async () => {
    const { B } = await twoPhones();
    const before = counts();
    const writes = writeCount();
    happens();
    await sync("B", B, 2);
    assert.strictEqual(dirty(B), 0, "rows were marked to go up again");
    signIn(USER);
    capAnswers(Infinity);
    watchRequests(null);
    await sync("B", B, 2);
    assert.deepStrictEqual(counts(), before);
    assert.strictEqual(writeCount(), writes);
  };
}

cases["a sync never sends one account's workouts to another's cloud"] = async () => {
  const { B } = await twoPhones();
  const OTHER = "00000000-0000-4000-8000-00000000000b";
  editOn(B, LEVELS[4], pick(B, LEVELS[4]));
  run(B, "UPDATE \"Set\" SET needs_sync = 1");
  // The other user signs in at the nth request of a sync that is running.
  for (let nth = 0; nth < 40; nth += 1) {
    let seen = 0;
    signIn(USER);
    watchRequests(() => { if ((seen += 1) === nth) signIn(OTHER); return false; });
    if (nth === 0) signIn(OTHER);
    usePhone("B");
    await fullSync(B).catch(() => {});
    await enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(B)).catch(() => {});
    await settle();
    for (const level of LEVELS) assert.strictEqual(rows(level.cloud).filter((row) => row.user_id === OTHER).length, 0, `request ${nth}: ${level.local}`);
    run(B, "UPDATE \"Set\" SET needs_sync = 1");
  }
};

async function main() {
  const only = process.argv[2];
  let failed = 0;
  for (const [name, check] of Object.entries(cases)) {
    if (only && !name.includes(only)) continue;
    try {
      await check();
      if (process.env.SHOW) console.log(`ok - ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAILED: ${name}\n    ${String(error.message).split("\n").slice(0, 6).join("\n    ")}`);
    }
  }
  if (failed) {
    console.log(`${failed} of ${Object.keys(cases).length} cases failed`);
    process.exit(1);
  }
  console.log(`A cloud row that changed hands costs no phone its own record: ${Object.keys(cases).length} cases.`);
  process.exit(0);
}

main();
