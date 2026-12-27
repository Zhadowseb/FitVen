// Home's sections (design/screens/flow-home.html, H1): who is training now,
// the friends row, the muscles on a split card and the fan they sit on - and
// the promises about the screen that nothing else would catch.
//
// What would go wrong quietly: a friend who trained today shown as "2 days",
// somebody the app knows nothing about put first in the row, a split card
// naming the muscle a workout hits once over the one it hits for twelve sets,
// a fan of two or three cards that jumps or shows a card twice, and the
// invitation to find friends shown to somebody whose friends just failed to
// load. Also the fan on Train, which is Home's, and the friends row that
// scrolls past four instead of stopping there.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const {
  FRIENDS_ROW_SIZE,
  countFriendsTrainingAt,
  daysSinceFriendTrained,
  fanFrontIndex,
  fanOffset,
  initialsOf,
  pickFriendsRow,
  pickTrainingNow,
  splitWorkoutName,
  cardNameLines,
  summarizeWorkoutMuscles,
} = loadAppModule("src/Utils/homeSections.js");

const NOW = new Date(2026, 11, 20, 18, 0).getTime();
const daysAgo = (days) => new Date(2026, 11, 20 - days, 9, 0).toISOString();

/* ------------------------------------------------------ training now -- */

{
  const people = [
    { id: "a", activityState: "live", activityAt: "2026-12-20T16:00:00Z", gym: { id: 7 } },
    { id: "b", activityState: "done", activityAt: "2026-12-20T12:00:00Z" },
    { id: "c", activityState: "live", activityAt: "2026-12-20T17:00:00Z", gym: { id: 9 } },
    { id: "d", activityState: "rest" },
  ];

  assert.deepStrictEqual(
    pickTrainingNow(people).map((person) => person.id),
    ["c", "a"],
    "only live friends, the one who started last first"
  );
  assert.deepStrictEqual(pickTrainingNow(null), [], "no friends is an empty section, not a crash");
  assert.strictEqual(countFriendsTrainingAt(people, 7), 1, "friends training at the centre");
  assert.strictEqual(countFriendsTrainingAt(people, "7"), 1, "a centre id as text is the same centre");
  assert.strictEqual(countFriendsTrainingAt(people, null), 0, "no centre, nobody there");
}

/* -------------------------------------------------------- friends row -- */

{
  assert.strictEqual(daysSinceFriendTrained({ activityState: "live" }, { now: NOW }), 0);
  assert.strictEqual(
    daysSinceFriendTrained({ activityState: "done", lastWorkoutAt: daysAgo(4) }, { now: NOW }),
    0,
    "trained today wins over the last workout before today"
  );
  assert.strictEqual(daysSinceFriendTrained({ lastWorkoutAt: daysAgo(1) }, { now: NOW }), 1);
  assert.strictEqual(daysSinceFriendTrained({ lastWorkoutAt: daysAgo(9) }, { now: NOW }), 9);
  assert.strictEqual(daysSinceFriendTrained({}, { now: NOW }), null, "nothing known is not 0");

  const row = pickFriendsRow(
    [
      { id: "never" },
      { id: "week", lastWorkoutAt: daysAgo(7) },
      { id: "yesterday", lastWorkoutAt: daysAgo(1) },
      { id: "today", activityState: "done" },
      { id: "twoDays", lastWorkoutAt: daysAgo(2) },
      { id: "", lastWorkoutAt: daysAgo(0) },
    ],
    { now: NOW }
  );

  assert.strictEqual(FRIENDS_ROW_SIZE, 4);
  assert.deepStrictEqual(
    row.map((item) => item.person.id),
    ["today", "yesterday", "twoDays", "week", "never"],
    "most recent first, everyone loaded (the row scrolls), the unknown last and a row without an id dropped"
  );
  assert.deepStrictEqual(
    row.map((item) => item.recent),
    [true, true, false, false, false],
    "the orange ring is today and yesterday"
  );
  assert.strictEqual(
    pickFriendsRow(Array.from({ length: 12 }, (_, index) => ({ id: `p${index}` })), { now: NOW }).length,
    12,
    "all twelve friends Home loads are in the row, not the first four"
  );

  const friendsRow = read("src/Pages/HomePage/Components/FriendsRow/FriendsRow.js");
  const scrolling = friendsRow.slice(friendsRow.indexOf("if (missing <= 0) {"));

  assert.match(
    scrolling.slice(0, scrolling.indexOf("\n  }\n")),
    /<ScrollView\s+horizontal[\s\S]*?rows\.map\(\(row\) => renderFriend\(row, styles\.railFriend\)\)[\s\S]*?renderFollowMore\(styles\.railFriend\)/,
    "four friends or more scroll sideways and end in a way to find more"
  );
  assert.deepStrictEqual(
    pickFriendsRow([{ id: "x" }, { id: "y" }], { now: NOW }).map((item) => item.person.id),
    ["x", "y"],
    "people with nothing known keep the order they came in"
  );
}

/* --------------------------------------------------------- split card -- */

{
  assert.deepStrictEqual(splitWorkoutName("Upper body - Chest"), {
    title: "Upper body",
    subtitle: "Chest",
  });
  assert.deepStrictEqual(splitWorkoutName("Legs – arms"), { title: "Legs", subtitle: "arms" });
  assert.deepStrictEqual(splitWorkoutName("Push-day"), { title: "Push-day", subtitle: "" }, "a dash in a word is not a break");
  assert.deepStrictEqual(splitWorkoutName(null), { title: "", subtitle: "" });

  // On a card, a longer name takes two lines, broken between words only.
  assert.deepStrictEqual(cardNameLines("Bryst og triceps"), { text: "Bryst og\ntriceps", lines: 2 });
  assert.deepStrictEqual(cardNameLines("Skuldre og arme"), { text: "Skuldre\nog arme", lines: 2 });
  assert.deepStrictEqual(cardNameLines("Oberkörper und Schultern"), { text: "Oberkörper\nund Schultern", lines: 2 });
  assert.deepStrictEqual(cardNameLines("Overkrop A"), { text: "Overkrop A", lines: 1 }, "a short name keeps to one line");
  assert.deepStrictEqual(cardNameLines("Ganzkörpertraining"), { text: "Ganzkörpertraining", lines: 1 }, "one word is never broken");
  assert.deepStrictEqual(cardNameLines(" "), { text: "", lines: 1 });
  assert.deepStrictEqual(cardNameLines(null), { text: "", lines: 1 });


  assert.strictEqual(initialsOf("Sara Holm"), "SH");
  assert.strictEqual(initialsOf("sara"), "SA");
  assert.strictEqual(initialsOf("  "), "");

  const catalog = new Map([
    [
      "bench press",
      {
        primary_front_body_map_region_keys: ["pecs"],
        secondary_front_body_map_region_keys: ["front_delts"],
        secondary_back_body_map_region_keys: ["triceps"],
      },
    ],
    [
      "romanian deadlift",
      {
        primary_back_body_map_region_keys: ["hamstrings", "glutes"],
        secondary_back_body_map_region_keys: ["lower_back"],
      },
    ],
    ["curl", { primary_front_body_map_region_keys: ["biceps"] }],
  ]);
  const push = summarizeWorkoutMuscles(
    [
      { name: "Bench Press", sets: 12 },
      { name: "curl", sets: 2 },
      { name: "Something unknown", sets: 9 },
    ],
    catalog
  );

  assert.strictEqual(push.view, "front", "a chest day is drawn from the front");
  assert.deepStrictEqual(push.primaryKeys.sort(), ["biceps", "pecs"]);
  assert.deepStrictEqual(push.secondaryKeys, ["front_delts"], "the secondary regions on the side drawn");

  const legs = summarizeWorkoutMuscles([{ name: "romanian deadlift", sets: 8 }], catalog);

  assert.strictEqual(legs.view, "back", "a hamstring day is drawn from the back");
  assert.deepStrictEqual(legs.primaryKeys.sort(), ["glutes", "hamstrings"]);

  const empty = summarizeWorkoutMuscles([{ name: "unknown", sets: 3 }], new Map());

  assert.deepStrictEqual(empty, { view: "front", primaryKeys: [], secondaryKeys: [] }, "offline: a plain body, no muscles");
}

/* ---------------------------------------------------------------- fan -- */

for (const count of [1, 2, 3, 5]) {
  for (const position of [0, 0.4, 1, 2.6, -1, 7]) {
    const offsets = Array.from({ length: count }, (_, index) => fanOffset(index, position, count));
    const front = fanFrontIndex(position, count);

    assert.ok(front >= 0 && front < count, `the front card is a card (${count} at ${position})`);
    assert.ok(
      offsets.every((offset) => offset > -count / 2 - 1e-9 && offset <= count / 2 + 1e-9),
      `every card within half the fan of the front (${count} at ${position})`
    );
    assert.ok(
      Math.abs(offsets[front]) <= 0.5 + 1e-9,
      `the front card is the one nearest the middle (${count} at ${position})`
    );
  }
}

assert.deepStrictEqual(
  [0, 1, 2, 3, 4].map((index) => fanOffset(index, 0, 5)),
  [0, 1, 2, -2, -1],
  "five cards: the last two wait to the left of the first"
);
assert.strictEqual(fanOffset(0, 0, 1), 0, "a single card stays in front");
assert.strictEqual(fanFrontIndex(-1, 3), 2, "turning left from the first reaches the last");

/* ---------------------------------------------------- what the screen keeps -- */

{
  const home = read("src/Pages/HomePage/HomePage.js");

  assert.ok(home.includes("<BackgroundPostBar />"), "the background post bar stays on Home");
  assert.match(
    home,
    /hasLoadedCircle && !\(circleFailed && people\.length === 0\)/,
    "no find-friends invitation before the friends load, or when they failed"
  );
  assert.match(home, /askEnabled \? <AskBar/, "Ask's bar follows the setting under Profile");
  assert.match(
    home,
    /copyWorkoutToStandaloneDate\(db, \{[\s\S]*?startedFrom: STARTED_FROM\.RECENT/,
    "a split card or Repeat copies the last workout, as recent"
  );
  assert.ok(home.includes('navigation.navigate("NewWorkoutPage")'), "an empty workout is Train's New workout");
  assert.match(
    home,
    /const fanCards = useMemo\(\s*\(\) =>\s*splitGroups\.map\(/,
    "the fan is the split's sessions and nothing else - no empty workout card"
  );
  assert.match(home, /<SplitFan[\s\S]*?onStart=\{openWorkoutFromSplit\}/, "the card in front repeats its session");

  // Train shows the same fan, from the same place.
  const fanCard = read("src/Resources/Components/SplitFan/SplitFanCard.js");
  const trainSplit = read("src/Pages/ExerciseLibraryPage/Components/SplitCard/SplitCard.js");
  const train = read("src/Pages/ExerciseLibraryPage/ExerciseLibraryPage.js");

  assert.doesNotMatch(fanCard, /emptyWorkout|group \?|group\?\./, "a fan card is always a session");
  assert.match(fanCard, /numberOfLines=\{title\.lines\}/, "a long name takes two lines on every card of the fan");
  assert.match(fanCard, /\[exercises, sets\]/, "a fan card says how many exercises and sets");
  assert.doesNotMatch(fanCard, /minutes|muscleGroupLabel/, "and neither the muscles' names nor a time");
  assert.ok(
    home.includes('from "@resources/Components/SplitFan/SplitFan"') &&
      trainSplit.includes('from "@resources/Components/SplitFan/SplitFan"'),
    "Home and Train draw one fan"
  );
  assert.match(
    trainSplit,
    /\.filter\(\(session\) => session\.lastWorkoutId\)/,
    "only a session with a workout to repeat is a card on Train's fan"
  );
  assert.match(trainSplit, /<SplitFan[^>]*onStart=\{onRepeat\}/, "Train's card in front repeats its session today");
  assert.match(train, /muscles=\{splitMuscles\}/, "Train's cards get their muscles, as Home's do");
  assert.match(
    train,
    /getWorkoutMuscleSummaries\(db, workoutIds\)[\s\S]*?if \(loadId === loadIdRef\.current\)/,
    "muscles from an earlier visit do not land on a newer split"
  );

  const nav = read("src/Resources/ThemedComponents/ThemedBottomNavigation.js");

  assert.match(nav, /<ShoulderPress\s/, "the Train tab is a figure pressing a bar over its head");

  const style = read("src/Pages/HomePage/HomePageStyle.js");

  assert.match(style, /contentContainer: \{[\s\S]*?paddingBottom: \d+/, "the bottom padding stays a number");

  for (const file of [
    "src/Resources/Components/SplitFan/SplitFanStyle.js",
    "src/Pages/HomePage/Components/TrainingNow/TrainingNowStyle.js",
    "src/Pages/HomePage/Components/FriendsRow/FriendsRowStyle.js",
    "src/Pages/HomePage/Components/RecentWorkouts/RecentWorkoutsStyle.js",
    "src/Pages/HomePage/Components/HomeGymCard/HomeGymCardStyle.js",
  ]) {
    assert.doesNotMatch(read(file), /#[0-9a-f]{3,8}\b|rgba?\(/i, `${file} has no colours (applyAccentTheme)`);
  }
}

/* ------------------------- "Your recent workouts" beside its button -- */

// On a small phone, with large text or in a long language the two do not fit
// on one line. The button then goes under the title; neither is cut.
{
  const recent = read("src/Pages/HomePage/Components/RecentWorkouts/RecentWorkouts.js");

  loadAppModule.stubModule("react-native", { StyleSheet: { create: (sheet) => sheet } });

  const styles = loadAppModule(
    "src/Pages/HomePage/Components/RecentWorkouts/RecentWorkoutsStyle.js"
  ).default;

  assert.strictEqual(styles.headerRow.flexWrap, "wrap");
  assert.strictEqual(styles.firstCard.flexWrap, "wrap");
  assert.match(
    recent,
    /flexBasis: title\.length \* TITLE_LETTER_WIDTH \* fontScale/,
    "the title's length and the phone's text size decide, so every language does"
  );
}

console.log("Home sections checks passed");
