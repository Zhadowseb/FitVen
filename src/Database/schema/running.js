export const runningSchemaSql = `

  CREATE TABLE IF NOT EXISTS Run (
      Run_id INTEGER PRIMARY KEY AUTOINCREMENT,
      workout_id INTEGER NOT NULL,
      type TEXT
        DEFAULT 'WORKING_SET'
        NOT NULL
        CHECK (type IN ('WARMUP', 'WORKING_SET', 'COOLDOWN')),

      set_number INTEGER NOT NULL,
      is_pause INTEGER NOT NULL DEFAULT 0,
      distance INTEGER,
      pace TEXT,
      time INTEGER,
      heartrate INTEGER,
      stat_priority TEXT,
      completion_target TEXT,

      actual_distance REAL,
      actual_duration_seconds INTEGER,
      actual_pace REAL,
      -- A walk's step count (Services/walkService.js). A run's and a walk's
      -- rows are not in the cloud, so this stays on the phone like the
      -- distance beside it. (A treadmill plan's rows are; see below.)
      actual_steps INTEGER,

      done INTEGER NOT NULL DEFAULT 0
  );

  -- A treadmill workout whose plan (its Run rows) has changed since it was
  -- last sent to the cloud (public.treadmill_plan, Services/cloudSync/
  -- treadmillPlanSync.js). One row per workout; gone once the cloud has it.
  -- Every change counts the version up, and the mark is only taken off for
  -- the version that was sent: a change made while it was on its way stays
  -- marked. Only the treadmill's rows go up: a run's and a walk's stay on
  -- the phone.
  CREATE TABLE IF NOT EXISTS Treadmill_Plan_Sync (
      workout_id INTEGER PRIMARY KEY,
      version INTEGER NOT NULL DEFAULT 1
  );
`;
