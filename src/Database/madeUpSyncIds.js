// Sync ids that start-up made up, and that say nothing about the cloud.
//
// A row from before sync ids gets a random one at start-up, and every phone
// makes up its own for the same record. Such a row is known by its version, 1,
// but only until it is edited: then it has the time of the edit. So they are
// written down at start-up, before anything can be edited. In a list beside the
// database, since it only matters until the row and the cloud agree on an id.

const STORAGE_KEY = "fitapp.made-up-sync-ids";
// Enough of an id to know it by.
const shorten = (syncId) => String(syncId).slice(0, 13);

// A version is the time of the edit in seconds. Start-up gives a row without
// one a 1 (backfillSyncStateColumns in db.js); a sync may count on from there,
// and never gets near a time.
export const FIRST_REAL_VERSION = 1_000_000;

const LINKED_TABLES = [
  ["Program", "cloud_program_id"],
  ["Mesocycle", "cloud_mesocycle_id"],
  ["Microcycle", "cloud_microcycle_id"],
  ["Day", "cloud_day_id"],
  ["Workout_Type_Instance", "cloud_workout_type_instance_id"],
  ["Exercise_Instance", "cloud_exercise_instance_id"],
  ["Set", "cloud_set_id"],
];

const madeUp = new Set();

export async function rememberMadeUpSyncIds(db) {
  try {
    const rows = await db.getAllAsync(
      LINKED_TABLES.map(
        ([table, cloudId]) =>
          `SELECT sync_id FROM "${table}"
           WHERE sync_id IS NOT NULL
             AND COALESCE(cloud_id, ${cloudId}) IS NOT NULL
             AND COALESCE(sync_version, 0) < ${FIRST_REAL_VERSION}`
      ).join(" UNION ALL ")
    );
    rows.forEach((row) => madeUp.add(shorten(row.sync_id)));

    // Here, so that the database can be opened without it (scripts/).
    const AsyncStorage = require("@react-native-async-storage/async-storage").default;
    const key = `${STORAGE_KEY}.${db.databasePath}`;
    const stored = (await AsyncStorage.getItem(key)) ?? "";
    const known = new Set(stored.split(" ").filter(Boolean));

    known.forEach((id) => madeUp.add(id));

    const added = rows.map((row) => shorten(row.sync_id)).filter((id) => !known.has(id));

    if (added.length) {
      await AsyncStorage.setItem(key, [...known, ...new Set(added)].join(" "));
    }
  } catch (error) {
    // Without the list an edited one of these can end up twice, not lost.
    console.warn("Could not note the made-up sync ids:", error?.message ?? error);
  }
}

export function isMadeUpSyncId(syncId) {
  return madeUp.has(shorten(syncId));
}

/** For the tests: as when the app has been closed. */
export const forgetMadeUpSyncIds = () => madeUp.clear();
