// How well a split is recognised, on made-up histories with known answers
// (scripts/lib/splitHistories.js): the guess as it was, and as it is now.
// `--table` prints every tuning history; the held-out ones only as a total.
const assert = require("assert");
const loadAppModule = require("./lib/loadAppModule");
const baseline = require("./lib/splitGuessBaseline");
const { tuning, heldOut, score, total } = require("./lib/splitHistories");

const { guessSplitGroups } = loadAppModule("src/Utils/splitGuess.js");
const read = (guess) => (history) =>
  score(history, guess(history.workouts, { now: history.now }).map((group) => group.workoutIds));
// Home's guess reads no weights (workoutService.getSplitGroups).
const withoutWeights = (workouts, options) =>
  guessSplitGroups(workouts.map(({ exercises: _exercises, ...workout }) => workout), options);
const guesses = { before: baseline.guessSplitGroups, home: withoutWeights, now: guessSplitGroups };
const percent = (value) => `${Math.round(value * 100)}%`.padStart(4);
const results = {};
const lost = [];

for (const [set, histories] of Object.entries({ tuning: tuning(), heldOut: heldOut() })) {
  const scores = Object.fromEntries(Object.entries(guesses).map(([name, guess]) => [name, histories.map(read(guess))]));

  if (set === "tuning" && process.argv.includes("--table")) {
    histories.forEach((history, i) => {
      const cells = Object.values(scores).map((list) => `${list[i].countRight ? "ok" : "--"} ${percent(list[i].share)}`);

      console.log(`${history.id.padEnd(52)} ${cells.join("   ")}`);
    });
  }

  results[set] = Object.fromEntries(Object.entries(scores).map(([name, list]) => [name, total(list)]));

  for (const [name, sum] of Object.entries(results[set])) {
    console.log(`${set} ${name}: right number ${sum.countRight}/${sum.histories}, right session ${percent(sum.share)}`);
  }

  histories.forEach((history, i) => {
    if (scores.before[i].countRight && scores.before[i].share === 1 && history.sessions > 0) {
      for (const name of ["home", "now"]) {
        if (!scores[name][i].countRight || scores[name][i].share < 0.9) {
          lost.push(`${set === "tuning" ? history.id : "a held-out history"} (${name})`);
        }
      }
    }
  });
}

// Nothing Home shows correctly before may be lost.
assert.deepStrictEqual(lost, [], "a split that was read correctly before is lost");

// Floors, so a later change to the guess cannot quietly make it worse.
assert.ok(results.tuning.now.countRight >= 28 && results.tuning.now.share >= 0.97, "the guess got worse on the tuning histories");
assert.ok(results.heldOut.now.countRight >= 28 && results.heldOut.now.share >= 0.93, "the guess got worse on the held-out histories");
assert.ok(results.heldOut.home.countRight >= 21, "Home's guess got worse on the held-out histories");

// The rules one by one, by hand.
{
  const now = new Date(2026, 5, 30, 12).getTime();
  const session = (id, name, daysAgo, exerciseIds) => ({ workoutId: id, name, at: now - daysAgo * 86400000, exerciseIds });
  const same = ["bench press", "squat", "barbell row"];
  const names = (list) => guessSplitGroups(list, { now }).map((group) => group.name).sort();

  assert.deepStrictEqual(
    names([14, 11, 7, 4, 2, 1].map((day, i) => session(i, i % 2 ? "Bench B" : "Bench A", day, same))),
    ["Bench A", "Bench B"],
    "two names in use at the same time are two sessions, whatever is in them"
  );

  const upper = ["bench press", "row", "overhead press", "curl", "lateral raise"];
  const lower = ["squat", "deadlift", "leg curl"];
  // One upper and one lower a week, oldest first, the uppers with these names.
  const withLower = (uppers, exercises = () => upper) =>
    names(
      uppers.flatMap((name, i) => [
        session(100 + i, name, (uppers.length - i) * 7, exercises(i)),
        session(200 + i, "Lower", (uppers.length - i) * 7 - 2, lower),
      ])
    );

  assert.deepStrictEqual(
    withLower(["Upper", "Upper", "Upper", "Upper", "Overkrop", "Overkrop", "Overkrop"]),
    ["Lower", "Upper"],
    "a name that takes over with the same exercises is a rename"
  );
  assert.deepStrictEqual(
    withLower(["Upper", "Upper", "Upper", "Overkrop", "Upper", "Overkrop", "Overkrop"]),
    ["Lower", "Overkrop", "Upper"],
    "two names that overlap for a week or two are never joined"
  );
  assert.deepStrictEqual(
    withLower(["Upper", "Upper", "Overkrop", "Overkrop", "Overkrop", "Upper", "Upper"]),
    ["Lower", "Overkrop", "Upper"],
    "a name that comes back after having been away is not a rename"
  );
  // Another session that kept two of the exercises - and one that kept four of
  // five, which cannot be told from a rename and is taken for one.
  const changedTo = (after) => (i) => (i < 3 ? upper : after);
  const change = ["Upper", "Upper", "Upper", "Push", "Push", "Push"];

  assert.deepStrictEqual(
    withLower(change, changedTo(["bench press", "overhead press", "dip", "chest fly", "triceps pushdown"])),
    ["Lower", "Push", "Upper"],
    "a real change of session was taken for a rename"
  );
  assert.strictEqual(withLower(change, changedTo(["bench press", "row", "overhead press", "curl", "dip"])).length, 2);

  // a-b and b-c overlap, a-c do not: a chain is not one session.
  const chain = [["a", "b", "c", "d"], ["c", "d", "e", "f"], ["e", "f", "g", "h"]];

  assert.strictEqual(
    guessSplitGroups([18, 16, 14, 11, 9, 7, 4, 2, 1].map((day, i) => session(i, "", day, chain[i % 3])), { now }).length,
    3,
    "a group drifted from one session into the next"
  );
}

// The set kept for the AI: well formed, and never scored here.
{
  const fresh = require("./lib/splitHistoriesFresh").histories();

  for (const history of fresh) {
    assert.ok(history.workouts.length >= 12, history.id);
    assert.ok(history.workouts.every((workout) => workout.workoutId in history.truth && workout.exercises.length > 0), history.id);
  }

  assert.deepStrictEqual([...new Set(fresh.map((history) => history.sessions))].sort(), [0, 2, 3, 4]);
}
