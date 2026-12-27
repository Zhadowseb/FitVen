// Sync ids that start-up made up, and that say nothing about the cloud.
//
// A row from before sync ids gets a random one at start-up, and every phone
// makes up its own for the same record. Such a row is known by its version, 1,
// but only until it is edited: then it has the time of the edit. So they are
// written down at start-up, before anything can be edited, each with a print of
// what the row said. An edited row is the cloud's only if the cloud still says
// that. In a list beside the database, since it only matters until the row and
// the cloud agree on an id. Without its print a row can end up twice, not lost.
import AsyncStorage from "@react-native-async-storage/async-storage";
import { cloudRowRepository } from "@repository";
import { normalizeSyncVersion } from "@utils/syncUtils";
import { buildSnapshot } from "./cloudSyncFields";

const STORAGE_KEY = "fitapp.made-up-sync-ids";
// Columns the cloud may not have yet, or an older app left empty: not known,
// rather than different.
export const MAYBE_NOT_KNOWN = new Set(["weight_mode", "rest_counted", "started_from"]);

const ENTITIES = {
  Program: "Program",
  Mesocycle: "Mesocycle",
  Microcycle: "Microcycle",
  Day: "Day",
  workout_type_instance: "WorkoutTypeInstance",
  exercise_instance: "ExerciseInstance",
  set: "Set",
};

// The table, and enough of the id to know it by.
const keyOf = (tableName, syncId) =>
  `${Object.keys(ENTITIES).indexOf(tableName)}${String(syncId).slice(0, 13)}`;

/** A short print of what a row says, on the phone or in the cloud, wherever it lies. */
function printOf(tableName, row) {
  const snapshot = buildSnapshot(ENTITIES[tableName], row);
  const text = JSON.stringify(
    Object.keys(snapshot)
      .filter((key) => !/^(cloud|local)_/.test(key) && !MAYBE_NOT_KNOWN.has(key))
      .sort()
      .map((key) => [key, snapshot[key] ?? null])
  );
  let hash = 5381;

  for (let index = 0; index < text.length; index += 1) {
    hash = (Math.imul(hash, 33) ^ text.charCodeAt(index)) >>> 0;
  }

  // Always seven characters, so that one that was cut off fits nothing.
  return hash.toString(36).padStart(7, "0");
}

// The key of a row -> its print.
const madeUp = new Map();

/** At start-up, before anything can be edited (initializeDatabase in Database/db.js). */
export async function rememberMadeUpSyncIds(db) {
  try {
    const key = `${STORAGE_KEY}.${db.databasePath}`;
    const stored = (await AsyncStorage.getItem(key).catch(() => null)) ?? "";
    const known = new Map(
      stored
        .split(" ")
        .map((entry) => entry.split(":"))
        .filter(([id, print]) => id && print)
    );

    for (const tableName of Object.keys(ENTITIES)) {
      for (const row of await cloudRowRepository.getRowsWithMadeUpSyncId(db, tableName)) {
        known.set(keyOf(tableName, row.sync_id), printOf(tableName, row));
      }
    }

    known.forEach((print, id) => madeUp.set(id, print));

    const next = [...known].map((entry) => entry.join(":")).join(" ");

    if (next !== stored) {
      await AsyncStorage.setItem(key, next);
    }
  } catch (error) {
    console.warn("Could not note the made-up sync ids:", error?.message ?? error);
  }
}

/** Whether a row's sync id was made up here, and the row is not edited since. */
export const isMadeUpAndUntouched = (localRow) =>
  normalizeSyncVersion(localRow?.sync_version, 0) < cloudRowRepository.FIRST_REAL_VERSION;

/** Whether a row's sync id was made up here, also when it is edited since. */
export const hasMadeUpSyncId = (tableName, localRow) =>
  isMadeUpAndUntouched(localRow) || madeUp.has(keyOf(tableName, localRow?.sync_id));

/** Whether the cloud's row says what an edited one said when its id was made up. */
export const saysWhatItSaid = (tableName, localRow, cloudRow) =>
  madeUp.get(keyOf(tableName, localRow?.sync_id)) === printOf(tableName, cloudRow);

/** For the tests: as when the app has been closed. */
export const forgetMadeUpSyncIds = () => madeUp.clear();
