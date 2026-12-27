import { programSchemaSql } from './schema/program';
import {
  initializeWeightliftingData,
  weightliftingSchemaSql,
} from './schema/weightlifting';
import { runningSchemaSql } from './schema/running';
import { locationSchemaSql } from './schema/location';
import { stepsSchemaSql } from './schema/steps';
import { SQLITE_UUID_SQL } from "../Utils/syncUtils";
import { withTransaction } from "./transaction";

const DEFAULT_WORKOUT_TYPES = [
  ["Resistance", "Resistance", 1],
  ["Upperbody", "Upperbody", 0],
  ["Legs", "Legs", 0],
  ["StrengthTraining", "StrengthTraining", 0],
  ["Run", "Run", 1],
  ["Walk", "Walk", 1],
];

const DEFAULT_ACTIVE_WORKOUT_TYPES = DEFAULT_WORKOUT_TYPES
  .filter(([, , isActive]) => isActive === 1)
  .map(([name]) => name);
const DEFAULT_ACTIVE_WORKOUT_TYPES_SQL = DEFAULT_ACTIVE_WORKOUT_TYPES.map(
  (name) => `'${name.replace(/'/g, "''")}'`
).join(", ");

function quoteIdentifier(identifier) {
  return `"${String(identifier).replace(/"/g, '""')}"`;
}

function localDateToIsoSql(dateExpression) {
  return `CASE
    WHEN ${dateExpression} LIKE '__.__.____'
    THEN substr(${dateExpression}, 7, 4) || '-' ||
         substr(${dateExpression}, 4, 2) || '-' ||
         substr(${dateExpression}, 1, 2)
    ELSE ${dateExpression}
  END`;
}

async function ensureCalendarPerformanceIndexes(db) {
  const workoutDateSql = `date(${localDateToIsoSql('"date"')})`;
  const dayDateSql = `date(${localDateToIsoSql('"date"')})`;
  const sicknessStartDateSql = localDateToIsoSql("start_date");

  try {
    await db.execAsync(`
      CREATE INDEX IF NOT EXISTS workout_type_instance_calendar_date_idx
      ON Workout_Type_Instance(${workoutDateSql}, day_id)
      WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS workout_type_instance_calendar_day_idx
      ON Workout_Type_Instance(day_id, deleted_at);

      CREATE INDEX IF NOT EXISTS day_calendar_date_idx
      ON Day(${dayDateSql}, program_id, microcycle_id)
      WHERE deleted_at IS NULL;

      CREATE INDEX IF NOT EXISTS day_calendar_program_idx
      ON Day(program_id, microcycle_id, deleted_at);

      CREATE INDEX IF NOT EXISTS exercise_instance_calendar_workout_idx
      ON Exercise_Instance(workout_type_instance_id, deleted_at);

      CREATE INDEX IF NOT EXISTS set_calendar_exercise_record_idx
      ON "Set"(exercise_instance_id, personal_record, done, failed, deleted_at);

      CREATE INDEX IF NOT EXISTS sickness_calendar_start_idx
      ON Sickness(${sicknessStartDateSql}, deleted_at);

      /* Ticking a set off recalculates the personal record for that exercise,
         which filters Exercise_Instance by name. Without this the two queries
         behind it scan the user's entire exercise history on every tap, and the
         cost grows for as long as they use the app - measured at 22.9 ms per
         call over 50,000 sets, and 23x faster with the index.

         Two columns, so the lookup also covers the join key and SQLite never
         has to go back to the table. */
      CREATE INDEX IF NOT EXISTS exercise_instance_name_idx
      ON Exercise_Instance(exercise_name, exercise_instance_id);

      /* The split's pinned workouts are looked up by sync_id every time Home
         or the Train tab loads (programRepository.getWorkoutsBySyncIds).
         Without this each lookup scans every workout the user has. */
      CREATE INDEX IF NOT EXISTS workout_type_instance_sync_id_idx
      ON Workout_Type_Instance(sync_id);
    `);
  } catch (error) {
    console.warn("Could not create calendar performance indexes:", error);
  }
}

/**
 * Adds whichever of `columns` the table does not have yet.
 *
 * This used to ask the table what it had once per column. Startup makes 19 of
 * these calls covering 126 columns, and each question is a round trip across
 * the bridge - measured at 40-85 ms per table on a mid-range Android, which
 * was most of the second the app spent on its database before the first frame.
 * It asks once per table and keeps track of what it adds.
 */
async function ensureTableColumns(db, tableName, columns) {
  const existingColumns = new Set(
    (await getTableColumns(db, tableName)).map((column) => column.name)
  );

  for (const [columnName, columnDefinition] of columns) {
    if (existingColumns.has(columnName)) {
      continue;
    }

    await db.execAsync(
      `ALTER TABLE ${quoteIdentifier(tableName)} ADD COLUMN ${columnName} ${columnDefinition};`
    );
    existingColumns.add(columnName);
  }
}

async function getTableColumns(db, tableName) {
  return db.getAllAsync(`PRAGMA table_info(${quoteIdentifier(tableName)});`);
}

function hasColumn(columns, columnName) {
  return columns.some((column) => column.name === columnName);
}

async function backfillSyncStateColumns(db, tableName) {
  await db.execAsync(`
    UPDATE ${quoteIdentifier(tableName)}
    SET sync_id = COALESCE(NULLIF(TRIM(sync_id), ''), ${SQLITE_UUID_SQL}),
        sync_version = CASE
          WHEN sync_version IS NULL OR sync_version <= 0 THEN 1
          ELSE sync_version
        END,
        deleted_at = NULLIF(TRIM(deleted_at), '')
    WHERE sync_id IS NULL
       OR TRIM(sync_id) = ''
       OR sync_version IS NULL
       OR sync_version <= 0
       OR (deleted_at IS NOT NULL AND TRIM(deleted_at) = '');

    UPDATE ${quoteIdentifier(tableName)}
    SET sync_id = ${SQLITE_UUID_SQL}
    WHERE sync_id IS NULL OR TRIM(sync_id) = '';
  `);
}

function syncVersionToLastUpdatedSql(syncVersionExpression) {
  return `CASE
    WHEN ${syncVersionExpression} IS NULL OR ${syncVersionExpression} <= 0
    THEN CAST(strftime('%s', 'now') AS INTEGER)
    WHEN ${syncVersionExpression} >= 100000000000
    THEN CAST(${syncVersionExpression} / 1000 AS INTEGER)
    ELSE CAST(${syncVersionExpression} AS INTEGER)
  END`;
}

async function backfillSideBySideSyncMetadata(
  db,
  tableName,
  legacyCloudIdColumn
) {
  await db.execAsync(`
    UPDATE ${quoteIdentifier(tableName)}
    SET cloud_id = COALESCE(cloud_id, ${quoteIdentifier(legacyCloudIdColumn)}),
        last_updated = CASE
          WHEN last_updated IS NULL OR last_updated <= 0
          THEN ${syncVersionToLastUpdatedSql("sync_version")}
          ELSE last_updated
        END;
  `);
}

async function createSideBySideSyncMetadataTriggers(
  db,
  tableName,
  primaryKeyColumn,
  legacyCloudIdColumn
) {
  const tableIdentifier = quoteIdentifier(tableName);
  const primaryKeyIdentifier = quoteIdentifier(primaryKeyColumn);
  const legacyCloudIdIdentifier = quoteIdentifier(legacyCloudIdColumn);
  const insertTriggerName = quoteIdentifier(`${tableName}_sync_metadata_ai`);
  const updateTriggerName = quoteIdentifier(`${tableName}_sync_metadata_au`);
  const lastUpdatedExpression = syncVersionToLastUpdatedSql("NEW.sync_version");

  await db.execAsync(`
    CREATE TRIGGER IF NOT EXISTS ${insertTriggerName}
    AFTER INSERT ON ${tableIdentifier}
    BEGIN
      UPDATE ${tableIdentifier}
      SET cloud_id = COALESCE(NEW.cloud_id, NEW.${legacyCloudIdIdentifier}, cloud_id),
          last_updated = CASE
            WHEN NEW.last_updated IS NULL OR NEW.last_updated <= 0
            THEN ${lastUpdatedExpression}
            ELSE NEW.last_updated
          END
      WHERE ${primaryKeyIdentifier} = NEW.${primaryKeyIdentifier}
        AND (
          cloud_id IS NOT COALESCE(NEW.cloud_id, NEW.${legacyCloudIdIdentifier}, cloud_id)
          OR last_updated IS NOT CASE
            WHEN NEW.last_updated IS NULL OR NEW.last_updated <= 0
            THEN ${lastUpdatedExpression}
            ELSE NEW.last_updated
          END
        );
    END;

    CREATE TRIGGER IF NOT EXISTS ${updateTriggerName}
    AFTER UPDATE OF sync_version, ${legacyCloudIdIdentifier} ON ${tableIdentifier}
    BEGIN
      UPDATE ${tableIdentifier}
      SET cloud_id = COALESCE(NEW.cloud_id, NEW.${legacyCloudIdIdentifier}, cloud_id),
          last_updated = ${lastUpdatedExpression}
      WHERE ${primaryKeyIdentifier} = NEW.${primaryKeyIdentifier}
        AND (
          cloud_id IS NOT COALESCE(NEW.cloud_id, NEW.${legacyCloudIdIdentifier}, cloud_id)
          OR last_updated IS NOT ${lastUpdatedExpression}
        );
    END;
  `);
}

async function initializeSideBySideSyncMetadata(db) {
  const syncTables = [
    ["Program", "program_id", "cloud_program_id"],
    ["Mesocycle", "mesocycle_id", "cloud_mesocycle_id"],
    ["Microcycle", "microcycle_id", "cloud_microcycle_id"],
    ["Day", "day_id", "cloud_day_id"],
    ["Sickness", "sickness_id", "cloud_sickness_id"],
    [
      "Workout_Type_Instance",
      "workout_id",
      "cloud_workout_type_instance_id",
    ],
    [
      "Exercise_Instance",
      "exercise_instance_id",
      "cloud_exercise_instance_id",
    ],
    ["Set", "sets_id", "cloud_set_id"],
  ];

  for (const [tableName, primaryKeyColumn, legacyCloudIdColumn] of syncTables) {
    await ensureTableColumns(db, tableName, [
      ["cloud_id", "INTEGER"],
      ["last_updated", "INTEGER NOT NULL DEFAULT 0"],
    ]);
    await backfillSideBySideSyncMetadata(db, tableName, legacyCloudIdColumn);
    await createSideBySideSyncMetadataTriggers(
      db,
      tableName,
      primaryKeyColumn,
      legacyCloudIdColumn
    );
  }
}

function isExerciseCatalogTable(columns) {
  return (
    (hasColumn(columns, "exercise_name") || hasColumn(columns, "name")) &&
    !hasColumn(columns, "workout_id") &&
    !hasColumn(columns, "workout_type_instance_id")
  );
}

function isExerciseInstanceTable(columns) {
  return hasColumn(columns, "workout_id") || hasColumn(columns, "workout_type_instance_id");
}

async function migrateWeightliftingTableNames(db) {
  await withTransaction(db, async () => {
    const legacyExerciseColumns = await getTableColumns(db, "Exercise");
    const legacyExerciseStorageColumns = await getTableColumns(db, "Exercise_storage");
    const exerciseInstanceColumns = await getTableColumns(db, "Exercise_Instance");

    if (
      legacyExerciseColumns.length &&
      isExerciseInstanceTable(legacyExerciseColumns) &&
      !exerciseInstanceColumns.length
    ) {
      await db.execAsync(`
        ALTER TABLE Exercise RENAME TO Exercise_Instance;
      `);
    }

    const exerciseColumns = await getTableColumns(db, "Exercise");

    if (legacyExerciseStorageColumns.length) {
      if (!exerciseColumns.length) {
        await db.execAsync(`
          ALTER TABLE Exercise_storage RENAME TO Exercise;
        `);
      } else if (!isExerciseCatalogTable(exerciseColumns)) {
        throw new Error(
          "Could not rename Exercise_storage to Exercise because the Exercise table name is already occupied."
        );
      }
    }
  });
}

async function migrateWorkoutTableName(db) {
  await withTransaction(db, async () => {
    const legacyWorkoutColumns = await getTableColumns(db, "Workout");
    const workoutTypeInstanceColumns = await getTableColumns(
      db,
      "Workout_Type_Instance"
    );

    if (legacyWorkoutColumns.length && !workoutTypeInstanceColumns.length) {
      await db.execAsync(`
        ALTER TABLE Workout RENAME TO Workout_Type_Instance;
      `);
    }
  });
}

// Every column Exercise has beyond the five the rebuild below was first
// written for: [name, how it is declared, its value when an old table does not
// have it]. The rebuild carries each one across, and ensureTableColumns adds
// any that are missing on every start - one list, so a new column cannot be
// remembered in one of the two and lost in the other. The same columns are in
// CREATE TABLE Exercise in schema/weightlifting.js for a fresh install, and
// scripts/test-shared-exercises.js fails if the two part ways.
//
// There is no owner column. The database belongs to one user, so every custom
// row in it is theirs - a copy of somebody else's is marked by
// source_exercise_id, and the cloud row (public.custom_exercise) carries the
// owner.
const EXERCISE_EXTRA_COLUMNS = [
  ["official", "INTEGER NOT NULL DEFAULT 0", "0"],
  ["is_custom", "INTEGER NOT NULL DEFAULT 0", "0"],
  ["custom_muscle_group_keys", "TEXT", "NULL"],
  ["cloud_custom_exercise_id", "INTEGER", "NULL"],
  ["is_public", "INTEGER NOT NULL DEFAULT 0", "0"],
  ["source_exercise_id", "INTEGER", "NULL"],
  ["description", "TEXT", "NULL"],
  ["steps", "TEXT", "NULL"],
  ["equipment", "TEXT", "NULL"],
  ["weight_mode", "TEXT NOT NULL DEFAULT 'total'", "'total'"],
  ["video_path", "TEXT", "NULL"],
  ["poster_path", "TEXT", "NULL"],
  ["video_duration_ms", "INTEGER", "NULL"],
  ["custom_needs_upload", "INTEGER NOT NULL DEFAULT 0", "0"],
  ["cloud_updated_at", "TEXT", "NULL"],
];

async function migrateExerciseCatalogSchema(db) {
  const exerciseColumns = await getTableColumns(db, "Exercise");

  if (!exerciseColumns.length) {
    return;
  }

  const hasLegacyNameColumn = hasColumn(exerciseColumns, "exercise_name");
  const hasNameColumn = hasColumn(exerciseColumns, "name");
  const hasNicknameColumn = hasColumn(exerciseColumns, "nickname");
  const hasCloudExerciseIdColumn = hasColumn(exerciseColumns, "cloud_exercise_id");
  const hasDefaultVisibleColumnsColumn = hasColumn(
    exerciseColumns,
    "default_visible_columns"
  );

  if (
    !hasLegacyNameColumn &&
    hasNameColumn &&
    hasNicknameColumn &&
    hasCloudExerciseIdColumn &&
    hasDefaultVisibleColumnsColumn &&
    !hasColumn(exerciseColumns, "primary_muscle_group_count") &&
    !hasColumn(exerciseColumns, "secondary_muscle_group_count")
  ) {
    return;
  }

  const nameColumn = hasNameColumn ? "name" : hasLegacyNameColumn ? "exercise_name" : null;

  if (!nameColumn) {
    return;
  }

  // Until 2.11 this copied the five columns above and nothing else, so a
  // rebuild would have dropped is_custom with the rest: every custom exercise
  // would have come out of it as an ordinary catalog row, for the next catalog
  // sync to delete.
  const extraColumns = EXERCISE_EXTRA_COLUMNS.map(
    ([columnName, definition, missingValue]) => ({
      columnName,
      definition,
      value: hasColumn(exerciseColumns, columnName)
        ? `COALESCE(${columnName}, ${missingValue})`
        : missingValue,
    })
  );

  await withTransaction(db, async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS Exercise_next;

      CREATE TABLE Exercise_next (
        exercise_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_exercise_id INTEGER UNIQUE,
        name TEXT NOT NULL UNIQUE,
        nickname TEXT,
        default_visible_columns TEXT,
        ${extraColumns
          .map(({ columnName, definition }) => `${columnName} ${definition}`)
          .join(",\n        ")}
      );

      INSERT OR IGNORE INTO Exercise_next (
        exercise_id,
        cloud_exercise_id,
        name,
        nickname,
        default_visible_columns,
        ${extraColumns.map(({ columnName }) => columnName).join(",\n        ")}
      )
      SELECT
        exercise_id,
        ${hasCloudExerciseIdColumn ? "cloud_exercise_id" : "NULL"},
        ${nameColumn},
        ${hasNicknameColumn ? "nickname" : "NULL"},
        ${hasDefaultVisibleColumnsColumn ? "default_visible_columns" : "NULL"},
        ${extraColumns.map(({ value }) => value).join(",\n        ")}
      FROM Exercise
      WHERE TRIM(COALESCE(${nameColumn}, '')) <> ''
      ORDER BY exercise_id ASC;

      DROP TABLE Exercise;
      ALTER TABLE Exercise_next RENAME TO Exercise;
    `);
  });
}

async function ensureExerciseColumnPreferenceSchema(db) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS Exercise_Column_Preference (
      exercise_column_preference_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      cloud_exercise_id INTEGER,
      exercise_name TEXT NOT NULL,
      visible_columns TEXT NOT NULL,
      needs_sync INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, exercise_name)
    );
  `);

  await ensureTableColumns(db, "Exercise_Column_Preference", [
    ["user_id", "TEXT NOT NULL DEFAULT ''"],
    ["cloud_exercise_id", "INTEGER"],
    ["exercise_name", "TEXT NOT NULL DEFAULT ''"],
    ["visible_columns", "TEXT NOT NULL DEFAULT '{}'"],
    // 'total' | 'per_side' for a catalog exercise (4d); NULL when never chosen.
    ["weight_mode", "TEXT"],
    // The step of the weight bar, kg; NULL never chosen, 0 automatic again.
    ["weight_step", "REAL"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
    ["updated_at", "TEXT NOT NULL DEFAULT (datetime('now'))"],
  ]);

  await db.execAsync(`
    CREATE UNIQUE INDEX IF NOT EXISTS exercise_column_preference_user_name_idx
    ON Exercise_Column_Preference(user_id, exercise_name);

    UPDATE Exercise_Column_Preference
    SET user_id = COALESCE(NULLIF(TRIM(user_id), ''), '__local__'),
        exercise_name = TRIM(COALESCE(exercise_name, '')),
        visible_columns = COALESCE(NULLIF(TRIM(visible_columns), ''), '{}'),
        needs_sync = COALESCE(needs_sync, 1),
        updated_at = COALESCE(NULLIF(TRIM(updated_at), ''), datetime('now'))
    WHERE user_id IS NULL
       OR TRIM(user_id) = ''
       OR exercise_name IS NULL
       OR visible_columns IS NULL
       OR TRIM(visible_columns) = ''
       OR needs_sync IS NULL
       OR updated_at IS NULL
       OR TRIM(updated_at) = '';
  `);
}

/**
 * The exercises a user has starred.
 *
 * A row with is_favourite = 0 is kept rather than deleted, because that is
 * how un-starring reaches the other devices - a missing row means "never
 * starred here", which is not the same thing.
 */
async function ensureExerciseFavouriteSchema(db) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS Exercise_Favourite (
      exercise_favourite_id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL,
      cloud_exercise_id INTEGER,
      exercise_name TEXT NOT NULL,
      is_favourite INTEGER NOT NULL DEFAULT 1,
      needs_sync INTEGER NOT NULL DEFAULT 1,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, exercise_name)
    );
  `);

  await ensureTableColumns(db, "Exercise_Favourite", [
    ["user_id", "TEXT NOT NULL DEFAULT ''"],
    ["cloud_exercise_id", "INTEGER"],
    ["exercise_name", "TEXT NOT NULL DEFAULT ''"],
    ["is_favourite", "INTEGER NOT NULL DEFAULT 1"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
    ["updated_at", "TEXT NOT NULL DEFAULT (datetime('now'))"],
  ]);

  await db.execAsync(`
    CREATE UNIQUE INDEX IF NOT EXISTS exercise_favourite_user_name_idx
    ON Exercise_Favourite(user_id, exercise_name);
  `);
}

async function migrateExerciseInstanceSchema(db) {
  const exerciseInstanceColumns = await getTableColumns(db, "Exercise_Instance");

  if (!exerciseInstanceColumns.length) {
    return;
  }

  const hasLegacyIdColumn = hasColumn(exerciseInstanceColumns, "exercise_id");
  const hasNewIdColumn = hasColumn(
    exerciseInstanceColumns,
    "exercise_instance_id"
  );
  const hasLegacyWorkoutColumn = hasColumn(
    exerciseInstanceColumns,
    "workout_id"
  );
  const hasNewWorkoutColumn = hasColumn(
    exerciseInstanceColumns,
    "workout_type_instance_id"
  );

  if (
    !hasLegacyIdColumn &&
    hasNewIdColumn &&
    !hasLegacyWorkoutColumn &&
    hasNewWorkoutColumn
  ) {
    return;
  }

  const idColumn = hasNewIdColumn
    ? "exercise_instance_id"
    : hasLegacyIdColumn
      ? "exercise_id"
      : null;
  const workoutColumn = hasNewWorkoutColumn
    ? "workout_type_instance_id"
    : hasLegacyWorkoutColumn
      ? "workout_id"
      : null;

  if (!idColumn || !workoutColumn) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS Exercise_Instance_next;

      CREATE TABLE Exercise_Instance_next (
        exercise_instance_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_exercise_instance_id INTEGER,
        remote_local_exercise_instance_id INTEGER,
        workout_type_instance_id INTEGER NOT NULL,
        exercise_name TEXT NOT NULL,
        exercise_order INTEGER NOT NULL DEFAULT 0,
        sets INTEGER NOT NULL DEFAULT 0,
        visible_columns TEXT,
        note TEXT,
        done INTEGER NOT NULL DEFAULT 0,
        needs_sync INTEGER NOT NULL DEFAULT 1
      );

      INSERT INTO Exercise_Instance_next (
        exercise_instance_id,
        cloud_exercise_instance_id,
        remote_local_exercise_instance_id,
        workout_type_instance_id,
        exercise_name,
        exercise_order,
        sets,
        visible_columns,
        note,
        done,
        needs_sync
      )
      SELECT
        ${idColumn},
        ${hasColumn(exerciseInstanceColumns, "cloud_exercise_instance_id") ? "cloud_exercise_instance_id" : "NULL"},
        ${hasColumn(exerciseInstanceColumns, "remote_local_exercise_instance_id") ? "remote_local_exercise_instance_id" : "NULL"},
        ${workoutColumn},
        exercise_name,
        CASE
          WHEN ${hasColumn(exerciseInstanceColumns, "exercise_order") ? "COALESCE(exercise_order, 0)" : "0"} > 0
          THEN ${hasColumn(exerciseInstanceColumns, "exercise_order") ? "exercise_order" : "0"}
          ELSE ${idColumn}
        END,
        COALESCE(sets, 0),
        ${hasColumn(exerciseInstanceColumns, "visible_columns") ? "visible_columns" : "NULL"},
        ${hasColumn(exerciseInstanceColumns, "note") ? "note" : "NULL"},
        ${hasColumn(exerciseInstanceColumns, "done") ? "COALESCE(done, 0)" : "0"},
        ${hasColumn(exerciseInstanceColumns, "needs_sync") ? "COALESCE(needs_sync, 1)" : "1"}
      FROM Exercise_Instance;

      DROP TABLE Exercise_Instance;
      ALTER TABLE Exercise_Instance_next RENAME TO Exercise_Instance;
    `);
  });
}

async function migrateSetSchema(db) {
  const legacySetColumns = await getTableColumns(db, "Sets");
  const setColumns = await getTableColumns(db, "Set");
  const sourceTable = setColumns.length ? "Set" : legacySetColumns.length ? "Sets" : null;
  const sourceColumns = setColumns.length ? setColumns : legacySetColumns;

  if (!sourceTable || !sourceColumns.length) {
    return;
  }

  const hasLegacyExerciseColumn = hasColumn(sourceColumns, "exercise_id");
  const hasNewExerciseColumn = hasColumn(sourceColumns, "exercise_instance_id");
  const hasLegacyDateColumn = hasColumn(sourceColumns, "date");

  if (
    sourceTable === "Set" &&
    !hasLegacyExerciseColumn &&
    hasNewExerciseColumn &&
    !hasLegacyDateColumn
  ) {
    return;
  }

  const exerciseColumn = hasNewExerciseColumn
    ? "exercise_instance_id"
    : hasLegacyExerciseColumn
      ? "exercise_id"
      : null;

  if (!exerciseColumn) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS "Set_next";

      CREATE TABLE "Set_next" (
        sets_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_set_id INTEGER,
        remote_local_set_id INTEGER,
        sync_id TEXT,
        sync_version INTEGER NOT NULL DEFAULT 0,
        deleted_at TEXT,
        set_number INTEGER NOT NULL,
        exercise_instance_id INTEGER NOT NULL,
        personal_record INTEGER NOT NULL DEFAULT 0,
        pause INTEGER,
        rpe INTEGER,
        weight INTEGER,
        rm_percentage INTEGER,
        reps INTEGER,
        done INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        amrap INTEGER NOT NULL DEFAULT 0,
        set_type TEXT NOT NULL DEFAULT 'working',
        amrap_target INTEGER,
        note TEXT,
        rest_counted INTEGER NOT NULL DEFAULT 0,
        needs_sync INTEGER NOT NULL DEFAULT 1
      );

      INSERT INTO "Set_next" (
        sets_id,
        cloud_set_id,
        remote_local_set_id,
        sync_id,
        sync_version,
        deleted_at,
        set_number,
        exercise_instance_id,
        personal_record,
        pause,
        rpe,
        weight,
        rm_percentage,
        reps,
        done,
        failed,
        amrap,
        set_type,
        amrap_target,
        note,
        rest_counted,
        needs_sync
      )
      SELECT
        sets_id,
        ${hasColumn(sourceColumns, "cloud_set_id") ? "cloud_set_id" : "NULL"},
        ${hasColumn(sourceColumns, "remote_local_set_id") ? "remote_local_set_id" : "NULL"},
        ${hasColumn(sourceColumns, "sync_id") ? "sync_id" : "NULL"},
        ${hasColumn(sourceColumns, "sync_version") ? "COALESCE(sync_version, 0)" : "0"},
        ${hasColumn(sourceColumns, "deleted_at") ? "deleted_at" : "NULL"},
        set_number,
        ${exerciseColumn},
        ${hasColumn(sourceColumns, "personal_record") ? "COALESCE(personal_record, 0)" : "0"},
        ${hasColumn(sourceColumns, "pause") ? "pause" : "NULL"},
        ${hasColumn(sourceColumns, "rpe") ? "rpe" : "NULL"},
        ${hasColumn(sourceColumns, "weight") ? "weight" : "NULL"},
        ${hasColumn(sourceColumns, "rm_percentage") ? "rm_percentage" : "NULL"},
        ${hasColumn(sourceColumns, "reps") ? "reps" : "NULL"},
        ${hasColumn(sourceColumns, "done") ? "COALESCE(done, 0)" : "0"},
        ${hasColumn(sourceColumns, "failed") ? "COALESCE(failed, 0)" : "0"},
        ${hasColumn(sourceColumns, "amrap") ? "COALESCE(amrap, 0)" : "0"},
        ${hasColumn(sourceColumns, "set_type") ? "COALESCE(set_type, 'working')" : "'working'"},
        ${hasColumn(sourceColumns, "amrap_target") ? "amrap_target" : "NULL"},
        ${hasColumn(sourceColumns, "note") ? "note" : "NULL"},
        ${hasColumn(sourceColumns, "rest_counted") ? "COALESCE(rest_counted, 0)" : "0"},
        ${hasColumn(sourceColumns, "needs_sync") ? "COALESCE(needs_sync, 1)" : "1"}
      FROM ${quoteIdentifier(sourceTable)};

      DROP TABLE ${quoteIdentifier(sourceTable)};
      ALTER TABLE "Set_next" RENAME TO "Set";
    `);
  });
}

async function migrateMicrocycleProgramIdRemoval(db) {
  const microcycleColumns = await getTableColumns(db, "Microcycle");

  if (
    !microcycleColumns.length ||
    !microcycleColumns.some((column) => column.name === "program_id")
  ) {
    return;
  }

  await withTransaction(db, async () => {
    const hasCloudMicrocycleId = hasColumn(
      microcycleColumns,
      "cloud_microcycle_id"
    );
    const hasNeedsSync = hasColumn(microcycleColumns, "needs_sync");

    await db.execAsync(`
      DROP TABLE IF EXISTS Microcycle_next;

      CREATE TABLE Microcycle_next (
        microcycle_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_microcycle_id INTEGER,
        mesocycle_id INTEGER NOT NULL,
        microcycle_number INTEGER NOT NULL,
        focus TEXT DEFAULT "No focus",
        done INTEGER NOT NULL DEFAULT 0,
        needs_sync INTEGER NOT NULL DEFAULT 1
      );

      INSERT INTO Microcycle_next (
        microcycle_id,
        cloud_microcycle_id,
        mesocycle_id,
        microcycle_number,
        focus,
        done,
        needs_sync
      )
      SELECT
        microcycle_id,
        ${hasCloudMicrocycleId ? "cloud_microcycle_id" : "NULL"},
        mesocycle_id,
        microcycle_number,
        focus,
        done,
        ${hasNeedsSync ? "needs_sync" : "1"}
      FROM Microcycle;

      DROP TABLE Microcycle;
      ALTER TABLE Microcycle_next RENAME TO Microcycle;
    `);
  });
}

async function migrateDayOptionalProgramHierarchy(db) {
  const dayColumns = await getTableColumns(db, "Day");

  if (!dayColumns.length) {
    return;
  }

  const microcycleColumn = dayColumns.find(
    (column) => column.name === "microcycle_id"
  );
  const programColumn = dayColumns.find((column) => column.name === "program_id");
  const microcycleIsRequired = Number(microcycleColumn?.notnull ?? 0) === 1;
  const programIsRequired = Number(programColumn?.notnull ?? 0) === 1;

  if (!microcycleIsRequired && !programIsRequired) {
    return;
  }

  const hasCloudDayId = hasColumn(dayColumns, "cloud_day_id");
  const hasRemoteLocalDayId = hasColumn(dayColumns, "remote_local_day_id");
  const hasSyncId = hasColumn(dayColumns, "sync_id");
  const hasSyncVersion = hasColumn(dayColumns, "sync_version");
  const hasDeletedAt = hasColumn(dayColumns, "deleted_at");
  const hasDone = hasColumn(dayColumns, "done");
  const hasIsSick = hasColumn(dayColumns, "is_sick");
  const hasNeedsSync = hasColumn(dayColumns, "needs_sync");

  await withTransaction(db, async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS Day_next;

      CREATE TABLE Day_next (
        day_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_day_id INTEGER,
        remote_local_day_id INTEGER,
        sync_id TEXT,
        sync_version INTEGER NOT NULL DEFAULT 0,
        deleted_at TEXT,
        microcycle_id INTEGER,
        program_id INTEGER,
        Weekday TEXT NOT NULL,
        date TEXT NOT NULL,
        done INTEGER NOT NULL DEFAULT 0,
        is_sick INTEGER NOT NULL DEFAULT 0,
        needs_sync INTEGER NOT NULL DEFAULT 1
      );

      INSERT INTO Day_next (
        day_id,
        cloud_day_id,
        remote_local_day_id,
        sync_id,
        sync_version,
        deleted_at,
        microcycle_id,
        program_id,
        Weekday,
        date,
        done,
        is_sick,
        needs_sync
      )
      SELECT
        day_id,
        ${hasCloudDayId ? "cloud_day_id" : "NULL"},
        ${hasRemoteLocalDayId ? "remote_local_day_id" : "NULL"},
        ${hasSyncId ? "sync_id" : "NULL"},
        ${hasSyncVersion ? "COALESCE(sync_version, 0)" : "0"},
        ${hasDeletedAt ? "deleted_at" : "NULL"},
        microcycle_id,
        program_id,
        Weekday,
        date,
        ${hasDone ? "COALESCE(done, 0)" : "0"},
        ${hasIsSick ? "COALESCE(is_sick, 0)" : "0"},
        ${hasNeedsSync ? "COALESCE(needs_sync, 1)" : "1"}
      FROM Day;

      DROP TABLE Day;
      ALTER TABLE Day_next RENAME TO Day;
    `);
  });
}

async function migrateLegacyQuickWorkoutProgram(db) {
  const legacyProgramRows = await db.getAllAsync(
    `SELECT program_id
     FROM Program
     WHERE program_name = 'Quick Workouts';`
  );

  if (!legacyProgramRows.length) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      INSERT OR IGNORE INTO Microcycle_Sync_Delete (
        cloud_microcycle_id,
        sync_id,
        sync_version,
        deleted_at
      )
      SELECT
        mc.cloud_microcycle_id,
        mc.sync_id,
        COALESCE(mc.sync_version, 0) + 1,
        datetime('now')
      FROM Microcycle mc
      JOIN Mesocycle m ON m.mesocycle_id = mc.mesocycle_id
      JOIN Program p ON p.program_id = m.program_id
      WHERE p.program_name = 'Quick Workouts'
        AND (mc.cloud_microcycle_id IS NOT NULL OR mc.sync_id IS NOT NULL);

      INSERT OR IGNORE INTO Mesocycle_Sync_Delete (
        cloud_mesocycle_id,
        sync_id,
        sync_version,
        deleted_at
      )
      SELECT
        m.cloud_mesocycle_id,
        m.sync_id,
        COALESCE(m.sync_version, 0) + 1,
        datetime('now')
      FROM Mesocycle m
      JOIN Program p ON p.program_id = m.program_id
      WHERE p.program_name = 'Quick Workouts'
        AND (m.cloud_mesocycle_id IS NOT NULL OR m.sync_id IS NOT NULL);

      INSERT OR IGNORE INTO Program_Sync_Delete (
        cloud_program_id,
        sync_id,
        sync_version,
        deleted_at
      )
      SELECT
        p.cloud_program_id,
        p.sync_id,
        COALESCE(p.sync_version, 0) + 1,
        datetime('now')
      FROM Program p
      WHERE p.program_name = 'Quick Workouts'
        AND (p.cloud_program_id IS NOT NULL OR p.sync_id IS NOT NULL);

      UPDATE Day
      SET microcycle_id = NULL,
          program_id = NULL,
          needs_sync = 1
      WHERE program_id IN (
        SELECT program_id
        FROM Program
        WHERE program_name = 'Quick Workouts'
      );

      DELETE FROM Microcycle
      WHERE mesocycle_id IN (
        SELECT m.mesocycle_id
        FROM Mesocycle m
        JOIN Program p ON p.program_id = m.program_id
        WHERE p.program_name = 'Quick Workouts'
      );

      DELETE FROM Mesocycle
      WHERE program_id IN (
        SELECT program_id
        FROM Program
        WHERE program_name = 'Quick Workouts'
      );

      DELETE FROM Program
      WHERE program_name = 'Quick Workouts';

      DELETE FROM App_Metadata
      WHERE metadata_key = 'quick_workout_program_id_v1';
    `);
  });
}

async function migrateProgramRemoteLocalIdRemoval(db) {
  const programColumns = await getTableColumns(db, "Program");

  if (!programColumns.length || !hasColumn(programColumns, "remote_local_program_id")) {
    return;
  }

  const hasCloudProgramId = hasColumn(programColumns, "cloud_program_id");
  const hasProgramName = hasColumn(programColumns, "program_name");
  const hasStartDate = hasColumn(programColumns, "start_date");
  const hasStatus = hasColumn(programColumns, "status");
  const hasNeedsSync = hasColumn(programColumns, "needs_sync");

  await withTransaction(db, async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS Program_next;

      CREATE TABLE Program_next (
        program_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_program_id INTEGER,
        program_name TEXT,
        start_date TEXT NOT NULL,
        status TEXT
          DEFAULT 'NOT_STARTED'
          NOT NULL
          CHECK (status IN ('COMPLETE', 'ACTIVE', 'NOT_STARTED')),
        needs_sync INTEGER NOT NULL DEFAULT 1
      );

      INSERT INTO Program_next (
        program_id,
        cloud_program_id,
        program_name,
        start_date,
        status,
        needs_sync
      )
      SELECT
        program_id,
        ${hasCloudProgramId ? "cloud_program_id" : "NULL"},
        ${hasProgramName ? "program_name" : "NULL"},
        ${hasStartDate ? "start_date" : "''"},
        ${hasStatus ? "status" : "'NOT_STARTED'"},
        ${hasNeedsSync ? "needs_sync" : "1"}
      FROM Program;

      DROP TABLE Program;
      ALTER TABLE Program_next RENAME TO Program;
    `);
  });
}

async function migrateMesocycleRemoteLocalIdRemoval(db) {
  const mesocycleColumns = await getTableColumns(db, "Mesocycle");

  if (
    !mesocycleColumns.length ||
    !hasColumn(mesocycleColumns, "remote_local_mesocycle_id")
  ) {
    return;
  }

  const hasCloudMesocycleId = hasColumn(mesocycleColumns, "cloud_mesocycle_id");
  const hasProgramId = hasColumn(mesocycleColumns, "program_id");
  const hasMesocycleNumber = hasColumn(mesocycleColumns, "mesocycle_number");
  const hasWeeks = hasColumn(mesocycleColumns, "weeks");
  const hasFocus = hasColumn(mesocycleColumns, "focus");
  const hasDone = hasColumn(mesocycleColumns, "done");

  await withTransaction(db, async () => {
    await db.execAsync(`
      DROP TABLE IF EXISTS Mesocycle_next;

      CREATE TABLE Mesocycle_next (
        mesocycle_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_mesocycle_id INTEGER,
        program_id INTEGER NOT NULL,
        mesocycle_number INTEGER NOT NULL,
        weeks INTEGER NOT NULL DEFAULT 0,
        focus TEXT DEFAULT "No focus set",
        done INTEGER NOT NULL DEFAULT 0,
        needs_sync INTEGER NOT NULL DEFAULT 1
      );

      INSERT INTO Mesocycle_next (
        mesocycle_id,
        cloud_mesocycle_id,
        program_id,
        mesocycle_number,
        weeks,
        focus,
        done,
        needs_sync
      )
      SELECT
        mesocycle_id,
        ${hasCloudMesocycleId ? "cloud_mesocycle_id" : "NULL"},
        ${hasProgramId ? "program_id" : "0"},
        ${hasMesocycleNumber ? "mesocycle_number" : "0"},
        ${hasWeeks ? "weeks" : "0"},
        ${hasFocus ? "focus" : "'No focus set'"},
        ${hasDone ? "done" : "0"},
        1
      FROM Mesocycle;

      DROP TABLE Mesocycle;
      ALTER TABLE Mesocycle_next RENAME TO Mesocycle;

      UPDATE Microcycle
      SET needs_sync = 1;
    `);
  });
}

async function backfillWorkoutTypeInstances(db) {
  await db.execAsync(`
    UPDATE Workout_Type_Instance
    SET workout_type = label
    WHERE TRIM(COALESCE(workout_type, '')) = ''
      AND TRIM(COALESCE(label, '')) <> '';

    UPDATE Workout_Type_Instance
    SET label = workout_type
    WHERE TRIM(COALESCE(label, '')) = ''
      AND TRIM(COALESCE(workout_type, '')) <> '';
  `);
}

async function restoreLocalWorkoutTypeCatalogSchema(db) {
  const workoutTypeColumns = await getTableColumns(db, "Workout_Type");

  if (!workoutTypeColumns.length) {
    return;
  }

  const hasLegacyId = hasColumn(workoutTypeColumns, "workout_type_id");
  const hasId = hasColumn(workoutTypeColumns, "id");
  const hasName = hasColumn(workoutTypeColumns, "name");
  const hasDisplayName = hasColumn(workoutTypeColumns, "display_name");
  const hasIsActive = hasColumn(workoutTypeColumns, "is_active");

  if (hasLegacyId && hasName && hasDisplayName && hasIsActive) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS Workout_Type_next (
        workout_type_id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        display_name TEXT,
        is_active INTEGER NOT NULL DEFAULT 0
      );

      INSERT OR IGNORE INTO Workout_Type_next (
        workout_type_id,
        name,
        display_name,
        is_active
      )
      SELECT
        ${
          hasLegacyId
              ? "workout_type_id"
            : hasId
              ? "id"
              : "NULL"
        },
        name,
        ${
          hasDisplayName
            ? "COALESCE(display_name, name)"
            : "name"
        },
        ${
          hasIsActive
            ? "COALESCE(is_active, 0)"
            : `CASE WHEN name IN (${DEFAULT_ACTIVE_WORKOUT_TYPES_SQL}) THEN 1 ELSE 0 END`
        }
      FROM Workout_Type
      WHERE TRIM(COALESCE(name, '')) <> '';

      DROP TABLE Workout_Type;
      ALTER TABLE Workout_Type_next RENAME TO Workout_Type;
    `);
  });
}

async function activateDefaultWorkoutTypes(db) {
  const metadataKey = "workout_type_active_defaults_v1";
  const alreadyApplied = await getAppMetadataValue(db, metadataKey);

  if (alreadyApplied === "done") {
    return;
  }

  await withTransaction(db, async () => {
    for (const workoutTypeName of DEFAULT_ACTIVE_WORKOUT_TYPES) {
      await db.runAsync(
        `UPDATE Workout_Type
         SET is_active = 1
         WHERE name = ?;`,
        [workoutTypeName]
      );
    }

    await setAppMetadataValue(db, metadataKey, "done");
  });
}

async function initializeWorkoutTypes(db) {
  for (const [name, displayName, isActive] of DEFAULT_WORKOUT_TYPES) {
    await db.runAsync(
      `INSERT OR IGNORE INTO Workout_Type (name, display_name, is_active)
       VALUES (?, ?, ?);`,
      [name, displayName, isActive]
    );
  }

  await db.execAsync(`
    INSERT OR IGNORE INTO Workout_Type (name, display_name, is_active)
    SELECT DISTINCT workout_type, workout_type, 0
    FROM Workout_Type_Instance
    WHERE TRIM(COALESCE(workout_type, '')) <> '';
  `);

  await activateDefaultWorkoutTypes(db);
}

async function repairWorkoutTrackingState(db) {
  await db.execAsync(`
    UPDATE Workout_Type_Instance
    SET is_active = 0
    WHERE is_active = 1
      AND (timer_start IS NULL OR done = 1);
  `);

  const activeWorkouts = await db.getAllAsync(`
    SELECT workout_id
    FROM Workout_Type_Instance
    WHERE is_active = 1
      AND timer_start IS NOT NULL
      AND done = 0
    ORDER BY timer_start DESC, workout_id DESC;
  `);

  if (activeWorkouts.length <= 1) {
    return;
  }

  const [, ...staleWorkouts] = activeWorkouts;

  for (const staleWorkout of staleWorkouts) {
    await db.runAsync(
      `UPDATE Workout_Type_Instance
       SET is_active = 0
       WHERE workout_id = ?;`,
      [staleWorkout.workout_id]
    );
  }
}

async function repairResistanceTrainingState(db) {
  await db.execAsync(`
    UPDATE Exercise_Instance
    SET visible_columns = NULL
    -- An empty string counts as junk, and so did a column that was already
    -- NULL - which meant writing NULL over NULL for every exercise, at every
    -- app start.
    WHERE visible_columns IS NOT NULL
      AND TRIM(visible_columns) IN ('', 'undefined', 'null', '[object Object]');

    UPDATE Exercise_Instance
    SET done = (
      NOT EXISTS (
        SELECT 1
        FROM "Set"
        WHERE "Set".exercise_instance_id = Exercise_Instance.exercise_instance_id
          AND "Set".done = 0
      )
    )
    WHERE COALESCE(done, -1) != (
      NOT EXISTS (
        SELECT 1
        FROM "Set"
        WHERE "Set".exercise_instance_id = Exercise_Instance.exercise_instance_id
          AND "Set".done = 0
      )
    );

    UPDATE Workout_Type_Instance
    SET done = (
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM Run
          WHERE Run.workout_id = Workout_Type_Instance.workout_id
        ) THEN Workout_Type_Instance.done
        ELSE NOT EXISTS (
          SELECT 1
          FROM Exercise_Instance
          WHERE Exercise_Instance.workout_type_instance_id = Workout_Type_Instance.workout_id
            AND Exercise_Instance.done = 0
        )
      END
    )
    WHERE EXISTS (
      SELECT 1
      FROM Exercise_Instance
      WHERE Exercise_Instance.workout_type_instance_id = Workout_Type_Instance.workout_id
    )
      -- A run workout keeps whatever it had, so it never needs writing, and a
      -- strength workout only when the flag disagrees with its exercises.
      AND NOT EXISTS (
        SELECT 1
        FROM Run
        WHERE Run.workout_id = Workout_Type_Instance.workout_id
      )
      AND COALESCE(done, -1) != (
        NOT EXISTS (
          SELECT 1
          FROM Exercise_Instance
          WHERE Exercise_Instance.workout_type_instance_id = Workout_Type_Instance.workout_id
            AND Exercise_Instance.done = 0
        )
      );
  `);
}

async function repairRunSetState(db) {
  await db.execAsync(`
    UPDATE Run
    SET type = CASE
      WHEN type IS NULL THEN 'WORKING_SET'
      WHEN UPPER(REPLACE(REPLACE(TRIM(type), '-', '_'), ' ', '_')) IN ('WARMUP', 'WARM_UP')
        THEN 'WARMUP'
      WHEN UPPER(REPLACE(REPLACE(TRIM(type), '-', '_'), ' ', '_')) IN ('COOLDOWN', 'COOL_DOWN')
        THEN 'COOLDOWN'
      ELSE 'WORKING_SET'
    END
    -- A row already holding one of the three canonical values is left
    -- alone. Anything else still goes through the CASE above.
    WHERE type IS NULL
       OR type NOT IN ('WARMUP', 'WORKING_SET', 'COOLDOWN');

    UPDATE Run
    SET done = COALESCE(done, 0),
        is_pause = COALESCE(is_pause, 0)
    WHERE done IS NULL
       OR is_pause IS NULL;
  `);
}

async function repairProgramDateFormats(db) {
  await db.execAsync(`
    UPDATE Program
    SET start_date = substr(start_date, 9, 2) || '.' || substr(start_date, 6, 2) || '.' || substr(start_date, 1, 4)
    WHERE start_date LIKE '____-__-__';
  `);
}

async function repairExerciseOrders(db) {
  const exercises = await db.getAllAsync(`
    SELECT exercise_instance_id, workout_type_instance_id, exercise_order
    FROM Exercise_Instance
    ORDER BY
      workout_type_instance_id ASC,
      CASE
        WHEN COALESCE(exercise_order, 0) > 0 THEN exercise_order
        ELSE exercise_instance_id
      END ASC,
      exercise_instance_id ASC;
  `);

  let currentWorkoutId = null;
  let nextExerciseOrder = 1;
  const orderUpdates = [];

  for (const exercise of exercises) {
    if (currentWorkoutId !== exercise.workout_type_instance_id) {
      currentWorkoutId = exercise.workout_type_instance_id;
      nextExerciseOrder = 1;
    }

    if (Number(exercise.exercise_order) !== nextExerciseOrder) {
      orderUpdates.push({
        exerciseId: exercise.exercise_instance_id,
        exerciseOrder: nextExerciseOrder,
      });
    }

    nextExerciseOrder += 1;
  }

  if (orderUpdates.length === 0) {
    return;
  }

  // On this phone only. A gap in the order can just as well mean that a workout
  // is not whole here - an exercise still to be pulled, or one whose cloud row
  // an older build gave to another workout - and uploading the renumbered
  // exercise wrote that half picture, its count of sets included, over a cloud
  // row nothing was wrong with.
  await withTransaction(db, async () => {
    for (const update of orderUpdates) {
      await db.runAsync(
        `UPDATE Exercise_Instance
         SET exercise_order = ?
         WHERE exercise_instance_id = ?;`,
        [update.exerciseOrder, update.exerciseId]
      );
    }
  });
}

async function migrateWorkoutTypeInstanceDeleteQueueSchema(db) {
  const queueColumns = await getTableColumns(db, "Workout_Type_Instance_Sync_Delete");

  if (!queueColumns.length) {
    return;
  }

  const hasCloudId = hasColumn(queueColumns, "cloud_workout_type_instance_id");
  const hasRemoteLocalId = hasColumn(
    queueColumns,
    "remote_local_workout_type_instance_id"
  );
  const cloudIdColumn = queueColumns.find(
    (column) => column.name === "cloud_workout_type_instance_id"
  );
  const cloudIdIsRequired = Number(cloudIdColumn?.notnull ?? 0) === 1;

  if (hasCloudId && hasRemoteLocalId && !cloudIdIsRequired) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS Workout_Type_Instance_Sync_Delete_next (
        workout_type_instance_sync_delete_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_workout_type_instance_id INTEGER UNIQUE,
        remote_local_workout_type_instance_id INTEGER UNIQUE,
        deleted_at TEXT
      );

      INSERT OR IGNORE INTO Workout_Type_Instance_Sync_Delete_next (
        workout_type_instance_sync_delete_id,
        cloud_workout_type_instance_id,
        remote_local_workout_type_instance_id,
        deleted_at
      )
      SELECT
        workout_type_instance_sync_delete_id,
        ${
          hasCloudId ? "cloud_workout_type_instance_id" : "NULL"
        },
        ${
          hasRemoteLocalId ? "remote_local_workout_type_instance_id" : "NULL"
        },
        deleted_at
      FROM Workout_Type_Instance_Sync_Delete;

      DROP TABLE Workout_Type_Instance_Sync_Delete;
      ALTER TABLE Workout_Type_Instance_Sync_Delete_next RENAME TO Workout_Type_Instance_Sync_Delete;
    `);
  });
}

async function migrateExerciseInstanceDeleteQueueSchema(db) {
  const queueColumns = await getTableColumns(db, "Exercise_Instance_Sync_Delete");

  if (!queueColumns.length) {
    return;
  }

  const hasCloudId = hasColumn(queueColumns, "cloud_exercise_instance_id");
  const hasRemoteLocalId = hasColumn(
    queueColumns,
    "remote_local_exercise_instance_id"
  );
  const cloudIdColumn = queueColumns.find(
    (column) => column.name === "cloud_exercise_instance_id"
  );
  const cloudIdIsRequired = Number(cloudIdColumn?.notnull ?? 0) === 1;

  if (hasCloudId && hasRemoteLocalId && !cloudIdIsRequired) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS Exercise_Instance_Sync_Delete_next (
        exercise_instance_sync_delete_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_exercise_instance_id INTEGER UNIQUE,
        remote_local_exercise_instance_id INTEGER UNIQUE,
        deleted_at TEXT
      );

      INSERT OR IGNORE INTO Exercise_Instance_Sync_Delete_next (
        exercise_instance_sync_delete_id,
        cloud_exercise_instance_id,
        remote_local_exercise_instance_id,
        deleted_at
      )
      SELECT
        exercise_instance_sync_delete_id,
        ${hasCloudId ? "cloud_exercise_instance_id" : "NULL"},
        ${hasRemoteLocalId ? "remote_local_exercise_instance_id" : "NULL"},
        deleted_at
      FROM Exercise_Instance_Sync_Delete;

      DROP TABLE Exercise_Instance_Sync_Delete;
      ALTER TABLE Exercise_Instance_Sync_Delete_next RENAME TO Exercise_Instance_Sync_Delete;
    `);
  });
}

// Note, RPE and 1RM% are opt-in per exercise. Existing rows were written when
// they were on by default, so they are switched off here. Every other column
// keeps whatever the row already had, and rows already matching are left alone,
// which makes this idempotent.
const OPT_IN_VISIBLE_COLUMN_KEYS = ["note", "rpe", "rm_percentage"];

function applyOptInColumnDefaults(serializedColumns) {
  if (typeof serializedColumns !== "string" || serializedColumns === "") {
    return null;
  }

  let parsedColumns;

  try {
    parsedColumns = JSON.parse(serializedColumns);
  } catch {
    return null;
  }

  if (!parsedColumns || typeof parsedColumns !== "object" || Array.isArray(parsedColumns)) {
    return null;
  }

  const needsChange = OPT_IN_VISIBLE_COLUMN_KEYS.some(
    (key) => parsedColumns[key] === true
  );

  if (!needsChange) {
    return null;
  }

  const nextColumns = { ...parsedColumns };

  for (const key of OPT_IN_VISIBLE_COLUMN_KEYS) {
    nextColumns[key] = false;
  }

  return JSON.stringify(nextColumns);
}

// Turns note, RPE and 1RM% off on rows written before they became opt-in.
//
// Once, not on every launch. It used to run unguarded, which made the three
// columns impossible to keep rather than off by default: turn one on, and the
// next start turned it off again. Worse, it fought the sync - the cloud copy
// still said note was on, the pull wrote that back, and the next start stripped
// it, forever. The columns kept reappearing, which is how this was found.
async function migrateLegacyVisibleColumnDefaults(db) {
  // _v2, not _v1. The first pass cleaned this device and then the cloud handed
  // the old values straight back: `20260916210000` corrected
  // `exercise_column_preferences` up there and never touched `exercise_instance`,
  // which still held 26 rows with note on. Those sync down, and copying a
  // workout clones `visible_columns` verbatim - so every copy of an old session
  // carried the NOTE column into a brand new exercise, months after the default
  // changed. The key moves so the pass runs once more, against rows that are
  // now cleaned on both sides.
  const metadataKey = "opt_in_visible_columns_v2";

  if ((await getAppMetadataValue(db, metadataKey)) === "done") {
    return;
  }

  const targets = [
    { table: "Exercise_Instance", idColumn: "exercise_instance_id" },
    {
      table: "Exercise_Column_Preference",
      idColumn: "exercise_column_preference_id",
    },
  ];

  for (const target of targets) {
    const rows = await db.getAllAsync(
      `SELECT ${target.idColumn} AS id, visible_columns
       FROM ${target.table}
       WHERE visible_columns IS NOT NULL AND visible_columns != '';`
    );

    for (const row of rows) {
      const nextColumns = applyOptInColumnDefaults(row.visible_columns);

      if (!nextColumns) {
        continue;
      }

      await db.runAsync(
        `UPDATE ${target.table}
         SET visible_columns = ?, needs_sync = 1
         WHERE ${target.idColumn} = ?;`,
        [nextColumns, row.id]
      );
    }
  }

  await setAppMetadataValue(db, metadataKey, "done");
}

async function migrateSetDeleteQueueSchema(db) {
  const queueColumns = await getTableColumns(db, "Set_Sync_Delete");

  if (!queueColumns.length) {
    return;
  }

  const hasCloudId = hasColumn(queueColumns, "cloud_set_id");
  const hasRemoteLocalId = hasColumn(queueColumns, "remote_local_set_id");
  const cloudIdColumn = queueColumns.find(
    (column) => column.name === "cloud_set_id"
  );
  const cloudIdIsRequired = Number(cloudIdColumn?.notnull ?? 0) === 1;

  if (hasCloudId && hasRemoteLocalId && !cloudIdIsRequired) {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS Set_Sync_Delete_next (
        set_sync_delete_id INTEGER PRIMARY KEY AUTOINCREMENT,
        cloud_set_id INTEGER UNIQUE,
        remote_local_set_id INTEGER UNIQUE,
        deleted_at TEXT
      );

      INSERT OR IGNORE INTO Set_Sync_Delete_next (
        set_sync_delete_id,
        cloud_set_id,
        remote_local_set_id,
        deleted_at
      )
      SELECT
        set_sync_delete_id,
        ${hasCloudId ? "cloud_set_id" : "NULL"},
        ${hasRemoteLocalId ? "remote_local_set_id" : "NULL"},
        deleted_at
      FROM Set_Sync_Delete;

      DROP TABLE Set_Sync_Delete;
      ALTER TABLE Set_Sync_Delete_next RENAME TO Set_Sync_Delete;
    `);
  });
}

async function getAppMetadataValue(db, metadataKey) {
  const row = await db.getFirstAsync(
    `SELECT metadata_value
     FROM App_Metadata
     WHERE metadata_key = ?;`,
    [metadataKey]
  );

  return row?.metadata_value ?? null;
}

async function setAppMetadataValue(db, metadataKey, metadataValue) {
  await db.runAsync(
    `INSERT INTO App_Metadata (metadata_key, metadata_value)
     VALUES (?, ?)
     ON CONFLICT(metadata_key)
     DO UPDATE SET metadata_value = excluded.metadata_value;`,
    [metadataKey, metadataValue]
  );
}

// Treadmill plans made before they were sent to the cloud have no mark
// (Treadmill_Plan_Sync). Marked once here, so the next push sends them.
async function markExistingTreadmillPlansForSync(db) {
  const metadataKey = "treadmill_plan_sync_backfill_v1";

  if ((await getAppMetadataValue(db, metadataKey)) === "done") {
    return;
  }

  await db.runAsync(
    `INSERT OR IGNORE INTO Treadmill_Plan_Sync (workout_id, version)
     SELECT w.workout_id, 1
     FROM Workout_Type_Instance w
     WHERE w.workout_type = 'Treadmill'
       AND EXISTS (SELECT 1 FROM Run r WHERE r.workout_id = w.workout_id);`
  );
  await setAppMetadataValue(db, metadataKey, "done");
}

async function repairCloudParentForeignKeySyncState(db) {
  const metadataKey = "cloud_parent_fk_resync_v1";
  const alreadyApplied = await getAppMetadataValue(db, metadataKey);

  if (alreadyApplied === "done") {
    return;
  }

  await withTransaction(db, async () => {
    await db.execAsync(`
      UPDATE Program
      SET cloud_program_id = NULL,
          needs_sync = 1
      WHERE cloud_program_id IS NOT NULL;

      UPDATE Mesocycle
      SET cloud_mesocycle_id = NULL,
          needs_sync = 1
      WHERE cloud_mesocycle_id IS NOT NULL;

      UPDATE Microcycle
      SET cloud_microcycle_id = NULL,
          needs_sync = 1
      WHERE cloud_microcycle_id IS NOT NULL;
    `);

    await setAppMetadataValue(db, metadataKey, "done");
  });
}

export async function initializeDatabase(db) {
  await migrateWeightliftingTableNames(db);
  await migrateWorkoutTableName(db);
  await migrateExerciseCatalogSchema(db);
  await migrateExerciseInstanceSchema(db);
  await migrateSetSchema(db);

  await db.execAsync(`
    ${programSchemaSql}
    ${weightliftingSchemaSql}
    ${runningSchemaSql}
    ${locationSchemaSql}
    ${stepsSchemaSql}

    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
  `);

  await ensureTableColumns(db, "Program", [
    ["cloud_program_id", "INTEGER"],
    ["remote_local_program_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["status", "TEXT NOT NULL DEFAULT 'NOT_STARTED'"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);
  await ensureTableColumns(db, "Program_Sync_Delete", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
  ]);

  await ensureTableColumns(db, "Mesocycle", [
    ["cloud_mesocycle_id", "INTEGER"],
    ["remote_local_mesocycle_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["weeks", "INTEGER NOT NULL DEFAULT 0"],
    ["focus", 'TEXT DEFAULT "No focus set"'],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);
  await ensureTableColumns(db, "Mesocycle_Sync_Delete", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
  ]);

  await ensureTableColumns(db, "Microcycle", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["focus", 'TEXT DEFAULT "No focus"'],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
  ]);
  await migrateMicrocycleProgramIdRemoval(db);
  await ensureTableColumns(db, "Microcycle", [
    ["cloud_microcycle_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["focus", 'TEXT DEFAULT "No focus"'],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);
  await ensureTableColumns(db, "Microcycle_Sync_Delete", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
  ]);

  await db.execAsync(`
    UPDATE Program
    SET remote_local_program_id = COALESCE(remote_local_program_id, program_id)
    WHERE remote_local_program_id IS NULL;

    UPDATE Mesocycle
    SET remote_local_mesocycle_id = COALESCE(remote_local_mesocycle_id, mesocycle_id)
    WHERE remote_local_mesocycle_id IS NULL;
  `);

  await ensureTableColumns(db, "Day", [
    ["cloud_day_id", "INTEGER"],
    ["remote_local_day_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
    ["is_sick", "INTEGER NOT NULL DEFAULT 0"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);
  await migrateDayOptionalProgramHierarchy(db);
  await migrateLegacyQuickWorkoutProgram(db);

  await db.execAsync(`
    UPDATE Day
    SET remote_local_day_id = COALESCE(remote_local_day_id, day_id)
    WHERE remote_local_day_id IS NULL;
  `);

  await ensureTableColumns(db, "Sickness", [
    ["cloud_id", "INTEGER"],
    ["last_updated", "INTEGER NOT NULL DEFAULT 0"],
    ["cloud_sickness_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["end_date", "TEXT"],
    ["sickness_type", "TEXT"],
    ["note", "TEXT"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);

  await ensureTableColumns(db, "Workout_Type_Instance", [
    ["cloud_workout_type_instance_id", "INTEGER"],
    ["remote_local_workout_type_instance_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["workout_type", "TEXT"],
    ["label", "TEXT"],
    ["run_focus_type", "TEXT"],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
    ["is_active", "INTEGER DEFAULT 0"],
    ["original_start_time", "INTEGER"],
    ["timer_start", "INTEGER"],
    ["elapsed_time", "INTEGER DEFAULT 0"],
    ["gym_id", "INTEGER"],
    ["start_latitude", "REAL"],
    ["start_longitude", "REAL"],
    // Null for every workout that already exists: where those were started
    // from is not known, and the overview does not count them.
    ["started_from", "TEXT"],
  ]);
  await restoreLocalWorkoutTypeCatalogSchema(db);
  await ensureTableColumns(db, "Workout_Type", [
    ["display_name", "TEXT"],
    ["is_active", "INTEGER NOT NULL DEFAULT 0"],
  ]);
  await migrateWorkoutTypeInstanceDeleteQueueSchema(db);
  await ensureTableColumns(db, "Workout_Type_Instance_Sync_Delete", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
  ]);
  await db.execAsync(`
    UPDATE Workout_Type_Instance
    SET remote_local_workout_type_instance_id = COALESCE(remote_local_workout_type_instance_id, workout_id)
    WHERE remote_local_workout_type_instance_id IS NULL;
  `);
  await backfillWorkoutTypeInstances(db);
  await initializeWorkoutTypes(db);

  await ensureTableColumns(db, "Exercise", [
    ["cloud_exercise_id", "INTEGER"],
    ["nickname", "TEXT"],
    ["default_visible_columns", "TEXT"],
    ...EXERCISE_EXTRA_COLUMNS.map(([columnName, definition]) => [
      columnName,
      definition,
    ]),
  ]);
  // One local row per cloud custom exercise: the sync links by this id, and
  // two rows sharing it would each take the other's edits.
  await db.execAsync(`
    CREATE UNIQUE INDEX IF NOT EXISTS exercise_cloud_exercise_id_idx
    ON Exercise(cloud_exercise_id)
    WHERE cloud_exercise_id IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS exercise_cloud_custom_exercise_id_idx
    ON Exercise(cloud_custom_exercise_id)
    WHERE cloud_custom_exercise_id IS NOT NULL;
  `);
  await ensureExerciseColumnPreferenceSchema(db);
  await ensureExerciseFavouriteSchema(db);

  await ensureTableColumns(db, "Exercise_Instance", [
    ["cloud_exercise_instance_id", "INTEGER"],
    ["remote_local_exercise_instance_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["exercise_name", "TEXT NOT NULL DEFAULT ''"],
    ["exercise_order", "INTEGER NOT NULL DEFAULT 0"],
    ["sets", "INTEGER NOT NULL DEFAULT 0"],
    ["visible_columns", "TEXT"],
    ["note", "TEXT"],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
    // How the workout's weights for the exercise are written (4d). No rebuild
    // above has to carry it: the rebuild is for tables older than the column.
    ["weight_mode", "TEXT"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);
  // NULL means total - a row from before the column, or one an older app put
  // in the cloud - and is written down as total, so every instance on the
  // phone says how its weights are written and a later switch of the
  // exercise's choice cannot change what an old workout meant. Not marked
  // for upload: the cloud reads a null the same way. Idempotent; after the
  // first start it only meets rows an older app sent.
  await db.execAsync(`
    UPDATE Exercise_Instance
    SET weight_mode = 'total'
    WHERE weight_mode IS NULL;
  `);
  await migrateExerciseInstanceDeleteQueueSchema(db);
  await ensureTableColumns(db, "Exercise_Instance_Sync_Delete", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
  ]);
  await db.execAsync(`
    UPDATE Exercise_Instance
    SET remote_local_exercise_instance_id = COALESCE(
      remote_local_exercise_instance_id,
      exercise_instance_id
    )
    WHERE remote_local_exercise_instance_id IS NULL;

    UPDATE Exercise_Instance
    SET needs_sync = COALESCE(needs_sync, 1)
    WHERE needs_sync IS NULL;
  `);

  await ensureTableColumns(db, "Set", [
    ["cloud_set_id", "INTEGER"],
    ["remote_local_set_id", "INTEGER"],
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
    ["deleted_at", "TEXT"],
    ["personal_record", "INTEGER NOT NULL DEFAULT 0"],
    ["pause", "INTEGER"],
    ["rpe", "INTEGER"],
    ["weight", "INTEGER"],
    ["rm_percentage", "INTEGER"],
    ["reps", "INTEGER"],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
    ["failed", "INTEGER NOT NULL DEFAULT 0"],
    ["amrap", "INTEGER NOT NULL DEFAULT 0"],
    ["set_type", "TEXT NOT NULL DEFAULT 'working'"],
    ["amrap_target", "INTEGER"],
    ["note", "TEXT"],
    // A rest the app counted, not one that was planned (Utils/restCountUp.js).
    ["rest_counted", "INTEGER NOT NULL DEFAULT 0"],
    ["needs_sync", "INTEGER NOT NULL DEFAULT 1"],
  ]);
  // A set marked AMRAP before set_type existed carries only the flag. Same rule
  // as the cloud migration applies, so both sides land on the same answer
  // without a single row needing to be re-uploaded. Idempotent: once a row is
  // 'amrap' it is no longer 'working', and the WHERE skips it.
  await db.execAsync(`
    UPDATE "Set"
    SET set_type = 'amrap'
    WHERE amrap = 1 AND set_type = 'working';
  `);
  await migrateSetDeleteQueueSchema(db);
  await ensureTableColumns(db, "Set_Sync_Delete", [
    ["sync_id", "TEXT"],
    ["sync_version", "INTEGER NOT NULL DEFAULT 0"],
  ]);
  await db.execAsync(`
    UPDATE "Set"
    SET remote_local_set_id = COALESCE(remote_local_set_id, sets_id)
    WHERE remote_local_set_id IS NULL;

    UPDATE "Set"
    SET needs_sync = COALESCE(needs_sync, 1)
    WHERE needs_sync IS NULL;
  `);

  await backfillSyncStateColumns(db, "Program");
  await backfillSyncStateColumns(db, "Mesocycle");
  await backfillSyncStateColumns(db, "Microcycle");
  await backfillSyncStateColumns(db, "Day");
  await backfillSyncStateColumns(db, "Sickness");
  await backfillSyncStateColumns(db, "Workout_Type_Instance");
  await backfillSyncStateColumns(db, "Exercise_Instance");
  await backfillSyncStateColumns(db, "Set");
  await initializeSideBySideSyncMetadata(db);
  await ensureCalendarPerformanceIndexes(db);

  await ensureTableColumns(db, "Run", [
    ["type", "TEXT NOT NULL DEFAULT 'WORKING_SET'"],
    ["is_pause", "INTEGER NOT NULL DEFAULT 0"],
    ["distance", "INTEGER"],
    ["pace", "TEXT"],
    ["time", "INTEGER"],
    ["heartrate", "INTEGER"],
    ["stat_priority", "TEXT"],
    ["completion_target", "TEXT"],
    ["actual_distance", "REAL"],
    ["actual_duration_seconds", "INTEGER"],
    ["actual_pace", "REAL"],
    ["actual_steps", "INTEGER"],
    ["done", "INTEGER NOT NULL DEFAULT 0"],
  ]);

  // A development build made before the mark had a version.
  await ensureTableColumns(db, "Treadmill_Plan_Sync", [
    ["version", "INTEGER NOT NULL DEFAULT 1"],
  ]);

  await db.execAsync(`
    UPDATE Exercise_Instance
    SET sets = (
      SELECT COUNT(*)
      FROM "Set"
      WHERE "Set".exercise_instance_id = Exercise_Instance.exercise_instance_id
    )
    -- Only the rows that are actually wrong. SQLite writes a row to the WAL
    -- even when the new value equals the old one, and this ran over every
    -- exercise at every start.
    WHERE COALESCE(sets, -1) != (
      SELECT COUNT(*)
      FROM "Set"
      WHERE "Set".exercise_instance_id = Exercise_Instance.exercise_instance_id
    );
  `);

  await repairWorkoutTrackingState(db);
  await repairResistanceTrainingState(db);
  await repairExerciseOrders(db);
  await repairRunSetState(db);
  await repairProgramDateFormats(db);
  await repairCloudParentForeignKeySyncState(db);
  await markExistingTreadmillPlansForSync(db);

  await migrateLegacyVisibleColumnDefaults(db);

  await initializeWeightliftingData(db);
}
