// A workout of a type the cloud catalog does not have yet - the treadmill,
// until its migration is run - is refused on upload by a foreign key. The
// upload has to skip that one workout and carry on, not stop: a throw there
// stalls every workout after it, and the exercises and sets that wait on them.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const catalog = loadAppModule("src/Utils/cloudWorkoutTypeCatalog.js");

const refused = {
  code: "23503",
  message:
    'insert or update on table "workout_type_instance" violates foreign key constraint "workout_type_instance_workout_type_fkey"',
  details: 'Key (workout_type)=(Treadmill) is not present in table "workout_type".',
};

assert.strictEqual(catalog.isWorkoutTypeMissingFromCloudError(refused), true);
assert.strictEqual(
  catalog.isWorkoutTypeMissingFromCloudError({ ...refused, message: 'violates foreign key constraint "workout_type_instance_cloud_day_id_fkey"', details: "" }),
  false,
  "a missing parent day is another error, and is not skipped"
);
assert.strictEqual(catalog.isWorkoutTypeMissingFromCloudError({ code: "42703", message: refused.message }), false);
assert.strictEqual(catalog.isWorkoutTypeMissingFromCloudError(null), false);
assert.strictEqual(catalog.isWorkoutTypeMissingFromCloudError(new Error("network")), false);

const upload = fs.readFileSync(
  path.join(__dirname, "..", "src/Services/cloudSync/workoutTypeInstanceSync.js"),
  "utf8"
);
const loop = upload.slice(upload.indexOf("export async function uploadDirtyWorkoutTypeInstances"));

assert.ok(
  /catch \(error\) \{[\s\S]*?isWorkoutTypeMissingFromCloudError\(error\)[\s\S]*?continue;[\s\S]*?throw error;/.test(loop),
  "the upload skips a workout of an unknown type and rethrows anything else"
);

console.log("Cloud workout type catalog: an unknown type waits, everything else still uploads - passed.");
