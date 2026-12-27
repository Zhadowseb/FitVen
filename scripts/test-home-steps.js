// The steps card on the Home made of cards when there is no number: which text, what one
// tap does, that nothing is asked for by itself, and that the old Home's card is as it was
// (Components/StepsCard, Utils/homeSteps.js).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

const platform = { OS: "android", Version: 35, select: (from) => from[platform.OS] ?? from.default };
const opened = [];
const appState = [];

stubReactNative({
  width: 360,
  more: {
    Platform: platform,
    Linking: { openURL: async (url) => opened.push(url), openSettings: async () => opened.push("app settings") },
    AppState: { addEventListener: (_name, run) => (appState.push(run), { remove() {} }) },
  },
});

const hc = { status: 3, granted: [], asked: 0, opened: 0 };
const went = [];
const db = {};

loadAppModule.stubModule("react-native-health-connect", {
  SdkAvailabilityStatus: { SDK_UNAVAILABLE: 1, SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED: 2, SDK_AVAILABLE: 3 },
  getSdkStatus: async () => hc.status,
  initialize: async () => true,
  getGrantedPermissions: async () => hc.granted,
  requestPermission: async () => void hc.asked++,
  openHealthConnectSettings: () => void hc.opened++,
});
loadAppModule.stubModule("@supabase/supabase-js", inert());
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async () => null, getAllKeys: async () => [], setItem: async () => {}, multiRemove: async () => {}, removeItem: async () => {} },
});
loadAppModule.stubModule("@react-navigation/native", inert({
  NavigationContext: React.createContext(),
  useNavigation: () => ({ navigate: (...to) => went.push(to) }),
  useFocusEffect: (run) => React.useEffect(() => void run(), [run]),
}));
loadAppModule.stubModule("expo-sqlite", inert({ useSQLiteContext: () => db }));

const { stepsService } = loadAppModule("src/Services/index.js");
const health = loadAppModule("src/Services/healthStepsService.js");
const StepsCard = loadAppModule("src/Pages/HomePage/Components/StepsCard/StepsCard.js").default;
const { STEPS_OFF, whyNoSteps } = loadAppModule("src/Utils/homeSteps.js");
const { SUPPORTED_LANGUAGES, setLanguage, translate: t } = loadAppModule("src/Localization/i18n.js");

const wait = () => new Promise((resolve) => setTimeout(resolve, 5));
const zone = { labelKey: "steps.zones.active", color: "#123456" };
const nothing = { active: null, walked: null, training: 0, walks: 0, zone };
const numbers = { active: 9295, walked: 4120, training: 5175, walks: 0, zone };
const answer = (more) => ({ status: "granted", kind: "health", today: nothing, hasPhoneData: false, isTurnedOn: true, needsUpdate: false, ...more });

// [what the services say, the reason, its two lines in Danish, what a tap opens]
const CASES = [
  ["android", { status: "undetermined", isTurnedOn: false }, "never", "Skridt er ikke slået til", "Tryk for at give adgang", "ask"],
  ["ios", { status: "undetermined", isTurnedOn: false }, "never", "Skridt er ikke slået til", "Tryk for at give adgang", "ask"],
  ["android", { status: "denied" }, "denied", "Vi kan ikke læse dine skridt", "Åbn Health Connect", "health"],
  ["android", { status: "denied", kind: "sensor" }, "activity", "Fysisk aktivitet er slået fra", "Åbn indstillinger", "sensor"],
  ["android", { status: "unavailable" }, "missing", "Health Connect mangler", "Hent den i Play Butik", "health"],
  ["android", { status: "unavailable", needsUpdate: true }, "update", "Health Connect skal opdateres", "Åbn Play Butik", "health"],
  ["android", {}, "none", "Ingen skridt de seneste 7 dage", "Åbn Health Connect", "health"],
  ["ios", {}, "noneIos", "Ingen skridt fra Sundhed", "Åbn Sundhed", "health"],
];

const real = { ...stepsService };
const did = [];
let says = null;

Object.assign(stepsService, {
  loadHomeSteps: async () => (did.push("load"), says),
  requestStepsAccess: async () => void did.push("ask"),
  openStepsSettings: async (kind) => void did.push(kind),
  clearStepsCache: () => void did.push("forget"),
});

async function draw(props = { height: 92 }) {
  const page = drawTree(React.createElement(StepsCard, props));
  const first = page.text();

  await wait();
  page.layout({});
  page.layout({});
  return { page, first, buttons: () => page.nodes().filter((node) => node.props?.onPress) };
}

async function everyState() {
  setLanguage("da");

  for (const [os, more, reason, title, action, tap] of CASES) {
    platform.OS = os;
    says = answer(more);
    assert.equal(whyNoSteps({ data: says, hasNumber: false, os }), reason);
    did.length = 0;

    const { page, first, buttons } = await draw();

    // Before the answer: no words, no button, and never a number.
    assert.deepEqual(first, []);
    assert.deepEqual(page.text(), [title, action], reason);
    // Nothing is asked for before a tap.
    assert.deepEqual(did, ["load"]);

    // One tap, the whole card, as high as the ordinary one.
    const [button, ...others] = buttons();

    assert.equal(others.length, 0);
    assert.equal(button.style.height, 92);
    assert.equal(button.props.accessibilityRole, "button");
    assert.equal(button.props.accessibilityLabel, `Skridt. ${title}. ${action}`);
    button.props.onPress();
    await wait();
    assert.deepEqual(did, tap === "ask" ? ["load", "ask", "load"] : ["load", tap], reason);
  }
  platform.OS = "android";
}

async function neverWhileEdited() {
  says = answer({ status: "undetermined", isTurnedOn: false });

  const { buttons } = await draw({ height: 92, whenIdle: () => () => {} });

  did.length = 0;
  buttons()[0].props.onPress();
  assert.deepEqual(did, []);
}

async function theNumbers() {
  const isNumbers = async (more) => {
    says = answer({ today: numbers, hasPhoneData: true, ...more });

    const { page, buttons } = await draw();

    assert.ok(page.text().includes("4.120") && page.text().includes("+5.175"), JSON.stringify(more));
    went.length = 0;
    buttons()[0].props.onPress();
    assert.deepEqual(went, [["StepsPage"]]);
  };

  await isNumbers({});
  await isNumbers({ status: "denied" });
  await isNumbers({ status: "unavailable" });
  // The phone counts by itself, and Health Connect was installed since.
  await isNumbers({ status: "undetermined", isTurnedOn: true });

  // Not asked on this phone: neither a workout nor the days from an older phone hide it.
  for (const hasPhoneData of [false, true]) {
    says = answer({ status: "undetermined", isTurnedOn: false, today: numbers, hasPhoneData });
    assert.deepEqual((await draw()).page.text(), [t("steps.off.never"), t("steps.off.allow")]);
  }
}

async function comingBack() {
  says = answer({ status: "unavailable" });

  const { page } = await draw();
  const back = appState.at(-1);

  did.length = 0;
  back("background");
  assert.deepEqual(did, []);
  says = answer({ today: numbers, hasPhoneData: true });
  back("active");
  assert.deepEqual(did, ["forget", "load"]);
  await wait();
  page.layout({});
  assert.ok(page.text().includes("4.120"));
}

async function theOldHome() {
  // Two buttons beside a line of text, its own words, and nothing before the answer.
  says = answer({ status: "unavailable" });

  const { page, first, buttons } = await draw({});

  assert.deepEqual(first, []);
  assert.equal(drawTree(React.createElement(StepsCard)).nodes().length, 0);
  assert.equal(buttons().length, 2);
  assert.deepEqual(page.text(), [
    t("steps.access.unavailable", { app: "Health Connect" }),
    t("steps.access.getApp", { app: "Health Connect" }),
    t("steps.access.whyHealthConnect"),
  ]);
  says = answer({ status: "undetermined", isTurnedOn: true, today: numbers, hasPhoneData: true });
  assert.deepEqual((await draw({})).page.text(), [t("steps.access.ask"), t("steps.access.askButton")]);
}

async function missingOrOld() {
  hc.status = 1;
  assert.equal(await health.needsHealthConnectUpdate(), false);
  hc.status = 2;
  assert.equal(await health.needsHealthConnectUpdate(), true);
  assert.equal(await health.getHealthStepsStatus(), "unavailable");
  real.openStepsSettings("health");
  await wait();
  assert.match(opened.at(-1), /^market:/);
  hc.status = 3;
  assert.equal(await health.needsHealthConnectUpdate(), false);
  await real.openStepsSettings("health");
  assert.equal(hc.opened, 1);
  await real.openStepsSettings("sensor");
  assert.equal(opened.at(-1), "app settings");
  platform.OS = "ios";
  assert.equal(await health.needsHealthConnectUpdate(), false);
  await real.openStepsSettings("health");
  assert.equal(opened.at(-1), "x-apple-health://");
  platform.OS = "android";
  assert.equal(hc.asked, 0);
}

function words() {
  for (const language of SUPPORTED_LANGUAGES) {
    for (const [reason, keys] of Object.entries(STEPS_OFF)) {
      for (const key of keys) {
        const text = t(`steps.${key}`, { app: "App" }, language);

        assert.ok(text && !text.includes("steps.") && !text.includes("{"), `${language} ${reason} ${key}`);
      }
    }
  }
}

Promise.resolve()
  .then(everyState)
  .then(neverWhileEdited)
  .then(theNumbers)
  .then(comingBack)
  .then(theOldHome)
  .then(missingOrOld)
  .then(words)
  .then(() => console.log("Home steps: every reason has its words and one tap, nothing is asked for by itself, and the old card is as it was."))
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
