// What a search in a list of exercises finds, and in which order
// (src/Utils/exerciseSearch.js): "squat" used to put Banded Squat first and Squat far down.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");

const { rankExerciseSearch } = loadAppModule("src/Utils/exerciseSearch.js");
const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

const of = (...names) => names.map((exercise_name) => ({ exercise_name }));
const find = (rows, query, namesOf) => rankExerciseSearch(rows, query, namesOf).map((row) => row.exercise_name);

const CATALOG = of("Banded Squat", "Box Squat", "Squat", "Squat Jump", "Sumo Squat", "Bench Press");

// The exact name, then what starts with it, then what has it somewhere, and the order the
// list came in inside each.
assert.deepEqual(find(CATALOG, "squat"), ["Squat", "Squat Jump", "Banded Squat", "Box Squat", "Sumo Squat"]);
assert.deepEqual(find(CATALOG, "  SQUAT "), find(CATALOG, "squat"), "case and spaces around do not count");
assert.deepEqual(find([...CATALOG].reverse(), "squat"), ["Squat", "Squat Jump", "Sumo Squat", "Box Squat", "Banded Squat"]);
assert.deepEqual(find(CATALOG, "deadlift"), []);

// Nothing written: the list as it is, and the same one, so a memo holds.
assert.equal(rankExerciseSearch(CATALOG, "   "), CATALOG);
const before = CATALOG.map((row) => row.exercise_name);
find(CATALOG, "squat");
assert.deepEqual(CATALOG.map((row) => row.exercise_name), before, "the list given is not turned around");

// The nickname counts as much as the name, and the best of the two decides.
assert.deepEqual(
  find([...of("RDL Row"), { exercise_name: "Romanian Deadlift", nickname: "RDL" }, { exercise_name: "Row", nickname: null }], "rdl"),
  ["Romanian Deadlift", "RDL Row"]
);

// A name shown in the person's language counts beside the stored one.
const shown = { Squat: "Kn\u00e6b\u00f8jning", "Front Squat": "Kn\u00e6b\u00f8jning foran", "Bench Press": "B\u00e6nkpres" };
const names = (row) => [shown[row.exercise_name], row.exercise_name];

assert.deepEqual(find(of("Front Squat", "Squat", "Bench Press"), "KN\u00c6B\u00d8JNING", names), ["Squat", "Front Squat"]);
assert.deepEqual(find(of("Front Squat", "Squat", "Bench Press"), "squat", names), ["Squat", "Front Squat"]);

// Rows a list has already put in order - favourites first - keep that inside each, and
// the exact name goes above a favourite.
assert.deepEqual(find(of("Sumo Squat", "Banded Squat", "Squat"), "squat"), ["Squat", "Sumo Squat", "Banded Squat"]);

// Both screens use it, and the library puts the favourites first before it, not after.
const library = read("src/Pages/ExerciseLibraryPage/Components/ExerciseLibraryList/ExerciseLibraryList.js");
const settings = read("src/Pages/ExerciseSocialPostSettingsPage/ExerciseSocialPostSettingsPage.js");

for (const [page, source] of [["library", library], ["settings", settings]]) {
  assert.match(source, /rankExerciseSearch\(/, page);
  assert.ok(!/\.includes\(normalizedSearchQuery\)/.test(source), `${page} searches in its own way`);
}
assert.ok(library.indexOf("= rankExerciseSearch(") > library.indexOf("isFavouriteExercise(left) ? 0 : 1"), "favourites come after the search");
assert.equal(library.split("filteredExercises.sort(").length, 1, "nothing sorts the hits again");

console.log("Exercise search: exact, then starts with, then contains.");
