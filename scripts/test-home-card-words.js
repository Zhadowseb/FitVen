// Two things the cards on Home say: the last workout's name in the app's language, on the
// days card and to a screen reader, and that the exercises are being fetched, in the list
// a small card is given its exercise from.
//
// Both went wrong quietly: "Upperbody i dag" over a workout called "Overkrop", and a list
// that stood blank for as long as the cloud took to answer.
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

stubReactNative({ width: 360 });
loadAppModule.stubModule("@supabase/supabase-js", inert());
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async () => null, getAllKeys: async () => [], setItem: async () => {}, multiRemove: async () => {}, removeItem: async () => {} },
});
loadAppModule.stubModule("@react-navigation/native", inert({
  NavigationContext: React.createContext(),
  useFocusEffect: (run) => React.useEffect(run, [run]),
}));

const db = {};

loadAppModule.stubModule("expo-sqlite", inert({ useSQLiteContext: () => db }));

const { programService, splitService, weightliftingService, workoutService } = loadAppModule("src/Services/index.js");
const { cardLabel, daysTexts } = loadAppModule("src/Utils/homeCardTexts.js");
const { daysCard } = loadAppModule("src/Utils/homeCards.js");
const { translate } = loadAppModule("src/Localization/i18n.js");
const useHomeData = loadAppModule("src/Pages/HomePage/useHomeData.js").default;
const ChooseExercise = loadAppModule("src/Pages/HomePage/Widgets/CardSettings/ChooseExercise.js").default;

const wait = () => new Promise((resolve) => setTimeout(resolve, 5));

/** The last workout, as Home reads it from the phone. */
async function lastTrainedOf(row) {
  let home;

  splitService.getHomeSplitGroups = async () => [];
  workoutService.getDaysSinceLastWorkout = async () => 0;
  programService.getRecentWorkouts = async () => [row];

  const page = drawTree(React.createElement(() => ((home = useHomeData()), null)));

  for (let turn = 0; turn < 4; turn++) {
    page.layout({});
    await wait();
  }
  return home.lastTrained;
}

async function theLastWorkoutsName() {
  const names = { en: "Upper body", da: "Overkrop", sv: "Överkropp", nb: "Overkropp", de: "Oberkörper", fr: "Haut du corps", es: "Tren superior" };
  const stored = await lastTrainedOf({ label: "Upperbody", workout_type: "Resistance" });

  for (const language of Object.keys(names)) {
    const t = (key, params) => translate(key, params, language);
    const name = t("workoutTypes.upperbody");
    const card = daysCard({ lastTrained: stored });

    assert.equal(name, names[language]);
    assert.ok(daysTexts(card, t).sub.startsWith(`${name} `), `${language}: ${daysTexts(card, t).sub}`);
    assert.ok(cardLabel("days", card, t).includes(`${name} `), `${language}, to a screen reader`);
  }

  // A name somebody typed is theirs, also when it is the name of another type.
  const da = (key, params) => translate(key, params, "da");
  const typed = async (row) => daysTexts(daysCard({ lastTrained: await lastTrainedOf(row) }), da).sub;

  assert.ok((await typed({ label: "Bryst og ryg", workout_type: "Resistance" })).startsWith("Bryst og ryg "));
  assert.ok((await typed({ label: "Run", workout_type: "Resistance" })).startsWith("Run "));
  assert.ok((await typed({ label: "Walk", workout_type: "Walk" })).startsWith("Gåtur "));
}

async function whileTheExercisesAreFetched() {
  const loading = translate("exercises.loading", undefined, "en");
  const none = translate("smallCards.exercises.none", undefined, "en");
  let answer;
  let fail;

  weightliftingService.getExerciseLibraryEntries = () =>
    new Promise((resolve, reject) => {
      answer = resolve;
      fail = reject;
    });

  const open = (props = {}) => {
    const drawn = drawTree(React.createElement(ChooseExercise, { visible: true, kind: "pr", numbers: null, onPick() {}, onClose() {}, ...props }));
    const list = () => (drawn.layout({}), drawn.nodes().find((node) => node.type === "SectionList"));

    return {
      list,
      search: (text) => (drawn.layout({}), drawn.nodes().find((node) => node.type === "TextInput").props.onChangeText(text)),
      says: () => {
        const empty = list().props.ListEmptyComponent;

        return empty ? drawTree(empty).text() : [];
      },
    };
  };
  const first = open();

  assert.deepEqual(first.says(), [loading]);
  // Nothing has been searched through yet, so nothing can be missing.
  first.search("squat");
  assert.deepEqual(first.says(), [loading]);

  answer([{ exercise_name: "Bench Press" }, { exercise_name: "Squat" }]);
  await wait();
  assert.deepEqual(first.list().props.sections.flatMap((section) => section.data.map((row) => row.label)), ["Squat"]);
  first.search("no such exercise");
  assert.deepEqual(first.says(), [none]);

  // What is on the phone already is there at once, with no word about fetching over it.
  const squat = { name: "Squat", record: 100, recordAt: 0, oneRepMax: null };
  const trained = open({ numbers: { exercises: new Map([["squat", squat]]) } });

  assert.equal(trained.list().props.sections.length, 1);

  // It does not go on for ever when the exercises cannot be read.
  const warn = console.warn;

  console.warn = () => {};
  const broken = open();

  assert.deepEqual(broken.says(), [loading]);
  fail(new Error("no answer"));
  await wait();
  console.warn = warn;
  assert.ok(!broken.says().includes(loading));
}

Promise.resolve()
  .then(theLastWorkoutsName)
  .then(whileTheExercisesAreFetched)
  .then(() => {
    console.log("Home's cards: the workout's name in the app's language, and a list that says it is fetching.");
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
