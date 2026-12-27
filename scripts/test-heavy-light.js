// Utils/heavyLight.js: which days of one exercise were heavy and which light.
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const { HEAVY_LIGHT_DAYS, HEAVY_LIGHT_MIN_SESSIONS, heavyLightDays, topWeight } = loadAppModule("src/Utils/heavyLight.js");
const now = new Date(2026, 5, 30, 12).getTime();
// One session every `gap` days, the last one yesterday; ids count from 1.
const days = (weights, { gap = 3, weightMode = "total" } = {}) =>
  weights.map((weight, i) => ({ id: i + 1, at: now - (1 + (weights.length - 1 - i) * gap) * 86400000, weightMode, sets: [{ weight }] }));
const read = (sessions) => heavyLightDays(sessions, { now });

assert.strictEqual(HEAVY_LIGHT_DAYS, 60);
assert.strictEqual(HEAVY_LIGHT_MIN_SESSIONS, 6);
assert.deepStrictEqual(read(days([100, 75, 100, 75, 100, 75])), { heavy: [1, 3, 5], light: [2, 4, 6] });
assert.deepStrictEqual(read(days([100, 75, 100, 75, 100, 75]).reverse()), { heavy: [1, 3, 5], light: [2, 4, 6] }, "any order in");
assert.deepStrictEqual(read(days([100, 75, 104, 78, 108, 81, 112, 84])), { heavy: [1, 3, 5, 7], light: [2, 4, 6, 8] }, "while both progress");

for (const [what, weights] of Object.entries({
  "five sessions are too few": [100, 75, 100, 75, 100],
  "steady progress": [80, 82.5, 85, 87.5, 90, 92.5, 95, 97.5, 100, 102.5],
  "a deload week": [100, 100, 100, 100, 75, 75, 75, 100, 100, 100],
  "one bad day": [100, 100, 100, 60, 100, 100, 100, 100],
  "steps under ten percent": [100, 95, 100, 95, 100, 95, 100, 95],
  "no weights": [0, null, 0, undefined, 0, null, 0],
  nothing: [],
})) {
  assert.strictEqual(read(days(weights)), null, `${what}: it should not be able to tell`);
}

// The period: only four of these are inside it.
assert.strictEqual(read(days([100, 75, 100, 75, 100, 75, 100, 75], { gap: 16 })), null);
// 100 in all and 50 a side is the same weight, not a heavy and a light day.
assert.strictEqual(read(days([100, 50, 100, 50, 100, 50]).map((entry, i) => ({ ...entry, weightMode: i % 2 ? "per_side" : "total" }))), null);
assert.strictEqual(topWeight({ sets: [{ weight: 60 }, { weight: 80 }, { weight: null }] }), 80);

// One period for both: the split's own reading has to be this constant.
const service = fs.readFileSync(path.join(__dirname, "..", "src/Services/workoutService.js"), "utf8");
assert.ok(/sinceIsoDate: isoDateDaysAgo\(HEAVY_LIGHT_DAYS, now\)/.test(service));

console.log("Heavy and light days: alternation, what is not, the period and the two ways to write a weight passed.");
