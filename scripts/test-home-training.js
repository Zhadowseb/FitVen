// "Training now" on Home: how high the card is, the cheer on it, and the card itself
// drawn (src/Utils/homeTraining.js, src/Pages/HomePage/Widgets/LargeCards/NowCard.js).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

stubReactNative();
loadAppModule.stubModule("@supabase/supabase-js", inert());
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async () => null, getAllKeys: async () => [], multiRemove: async () => {} },
});

const T = loadAppModule("src/Utils/homeTraining.js");
const NowCard = loadAppModule("src/Pages/HomePage/Widgets/LargeCards/NowCard.js").default;
const { translate } = loadAppModule("src/Localization/i18n.js");
const label = (language) => translate("cheers.presets.goodWorkout", undefined, language);

/* ------------------------------------------------------------- how high it is -- */

const at = (count, pageWidth, language, text) => T.trainingLayout({ count, pageWidth, text, cheerLabel: language && label(language) });

assert.deepEqual(at(0, 360), { mode: "none", height: 72 });
assert.deepEqual(at(1, 360, "da", 1), { mode: "beside", height: 72 });
assert.deepEqual(at(1, 360, "da", 1.3), { mode: "below", height: 126 });
assert.deepEqual(at(1, 320, "de", 1), { mode: "below", height: 104 });
assert.deepEqual(at(1, 320, "de", 1.3), { mode: "below", height: 126 });
assert.deepEqual(at(1, 320, null, 1.3), { mode: "beside", height: 72 }, "no button, nothing to go under");
assert.deepEqual(at(2, 360, "da", 1), { mode: "pair", height: 104 });
assert.deepEqual(at(3, 320, "de", 1), { mode: "rail", height: 104 });
assert.deepEqual(at(5, 320, "de", 1.3), { mode: "rail", height: 126 });
assert.equal(T.plainCheer(label("en")), "Good workout!");

/* ----------------------------------------------------------------- the button -- */

const person = { id: "a", displayName: "Alex", workoutId: 7 };
const cheers = { 7: { eventId: "e1", sent: false } };

assert.equal(T.cheerState(T.cheerOf(person, {})), "none");
assert.equal(T.cheerState(T.cheerOf({ id: "b" }, cheers)), "none");
assert.equal(T.cheerState(T.cheerOf(person, cheers)), "ready");
assert.equal(T.cheerState({ eventId: "e1", sent: true }), "sent", "sent before, from anywhere");
assert.equal(T.cheerState(T.cheerOf(person, cheers), { e1: "failed" }), "failed");

async function cheering() {
  const sent = [];
  const shown = [];
  let answer = "failed";
  let release = null;
  const cheer = T.createCheerer({
    send: (given) => {
      sent.push(given);
      return new Promise((resolve) => (release = () => resolve(answer)));
    },
    onChange: (eventId, state) => shown.push(`${eventId} ${state}`),
  });

  // Three quick taps are one cheer.
  const first = cheer("e1");

  await Promise.all([cheer("e1"), cheer("e1")]);
  assert.deepEqual(sent, [{ eventId: "e1", preset: "good_workout" }]);
  // Another friend is not kept waiting by it.
  const releaseFirst = release;
  const other = cheer("e2");

  release();
  releaseFirst();
  await Promise.all([first, other]);
  assert.deepEqual(shown, ["e1 sending", "e2 sending", "e2 failed", "e1 failed"]);

  // One that failed can be tried again, and one that arrived is not sent again.
  answer = "sent";
  const retry = cheer("e1");

  release();
  await retry;
  assert.equal(shown.at(-1), "e1 sent");
  await cheer("e1");
  assert.equal(sent.length, 3);

  // The database had it already: that is sent.
  answer = "already_sent";
  const known = cheer("e2");

  release();
  await known;
  assert.equal(shown.at(-1), "e2 sent");

  // No event, no cheer; and an error is a failure.
  await cheer(undefined);
  assert.equal(sent.length, 4);

  const warn = console.warn;
  const failing = [];

  console.warn = () => {};
  await T.createCheerer({ send: async () => { throw new Error("no net"); }, onChange: (_id, state) => failing.push(state) })("e3");
  console.warn = warn;
  assert.deepEqual(failing, ["sending", "failed"]);
}

/* ------------------------------------------------------------------- the card -- */

const t = (key, params) => translate(key, params);
const went = [];
const pressed = [];
const draw = (people, cheering) => {
  const layout = T.trainingLayout({ count: people.length, cheerLabel: label("en"), pageWidth: 360 });
  const home = {
    navigation: { navigate: (...to) => went.push(to) },
    training: { people, cheers },
    cheering,
    onCheer: (eventId) => pressed.push(eventId),
  };

  return drawTree(React.createElement(NowCard, {
    width: 328,
    height: layout.height,
    home,
    data: people.length ? { people, cheers, layout } : null,
  }));
};
const buttons = (drawn) => drawn.nodes().filter((node) => node.type === "TouchableOpacity");

{
  const [who, cheer] = buttons(draw([person]));

  who.props.onPress();
  cheer.props.onPress();
  assert.deepEqual(went, [["PublicProfilePage", { userId: "a" }]]);
  assert.deepEqual(pressed, ["e1"]);
  assert.equal(cheer.props.disabled, false);

  for (const state of ["sending", "sent"]) {
    assert.equal(buttons(draw([person], { e1: state }))[1].props.disabled, true, state);
  }

  assert.equal(buttons(draw([person], { e1: "failed" }))[1].props.disabled, false);
  assert.ok(draw([person], { e1: "failed" }).text().includes(t("home.widgets.now.again")));
  assert.ok(draw([person], { e1: "sent" }).text().includes(t("home.widgets.now.sent")));
  // Who cannot be cheered has only the way to their profile, and nothing says for how
  // long or where anybody trains.
  const without = draw([{ ...person, workoutId: 8, activityDetail: "32 min", gym: { shortName: "Sample Gym" } }]);

  assert.equal(buttons(without).length, 1);
  assert.deepEqual(without.text().slice(1), ["Alex", t("home.widgets.names.now")]);

  const three = draw(["a", "b", "c"].map((id) => ({ id, displayName: id })));

  assert.ok(three.nodes().some((node) => node.type === "ScrollView" && node.props.horizontal));
  assert.deepEqual(draw([]).text(), [t("home.widgets.names.now"), t("home.widgets.now.when")]);
}

cheering()
  .then(() => console.log("Home training: the card's heights, one cheer for each workout, and another try after a failure."))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
