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
assert.deepEqual(at(2, 360, "da", 1), { mode: "pair", height: 104, isNarrow: false });
assert.deepEqual(at(2, 320, "da", 1), { mode: "pair", height: 104, isNarrow: true });
assert.deepEqual(at(2, 360, "da", 1.3), { mode: "pair", height: 126, isNarrow: true });
assert.deepEqual(at(3, 320, "de", 1), { mode: "rail", height: 104, isNarrow: false });
assert.deepEqual(at(5, 320, "de", 1.3), { mode: "rail", height: 126, isNarrow: true });
assert.equal(T.plainCheer(label("en")), "Good workout!");
assert.ok(T.plainCheer(label("es")).startsWith("¡"));

/* ----------------------------------------------------------- gym and minutes -- */

{
  const activity = loadAppModule("src/Utils/cloudActivityUtils.js");
  const now = Date.now();
  const secondsAgo = (seconds) => Math.trunc(now / 1000) - seconds;
  const live = (row) => activity.buildCloudActivityPreview([{ id: 1, is_active: 1, done: 0, ...row }]);

  // Running: what was banked and what has gone since, and it counts on by itself.
  const running = live({ timer_start: secondsAgo(600), elapsed_time: 900 });

  assert.equal(running.activityState, "live");
  assert.equal(T.minutesTrained(running, now + 1000), 25);
  assert.equal(T.minutesTrained(running, now + 5 * 60000 + 1000), 30);
  // Standing still, not known, and just begun.
  const still = live({ timer_start: null, elapsed_time: 900 });

  assert.equal(still.trainedFrom, null);
  assert.equal(T.minutesTrained(still, now + 9 * 60000), 15);
  assert.equal(T.minutesTrained(live({ timer_start: null, elapsed_time: null })), null);
  assert.equal(T.minutesTrained({}), null);
  assert.equal(T.minutesTrained({ trainedFrom: now }, now), 1);
  assert.equal(T.minutesTrained({ trainedFrom: now + 90000 }, now), 1, "the friend's clock is ahead");

  assert.equal(T.nextMinuteIn([{ trainedFrom: now - 70000 }, { trainedFrom: now - 100000 }, still], now), 20000);
  assert.equal(T.nextMinuteIn([{ trainedFrom: now - 60000 }], now), 60000);
  assert.equal(T.nextMinuteIn([still, {}], now), null, "nothing to wait for");

  const lines = (minutes, gym, isNarrow) => T.trainingLines({ minutes, gym, isNarrow });

  assert.deepEqual(lines("25 min", "Gym"), { beside: "25 min", below: "Gym" });
  assert.deepEqual(lines("25 min", null), { beside: null, below: "25 min" });
  assert.deepEqual(lines(null, "Gym"), { beside: null, below: "Gym" });
  assert.deepEqual(lines(null, null), { beside: null, below: null });
  assert.deepEqual(lines("25 min", "Gym", true), { beside: null, below: "25 min" });
  assert.deepEqual(lines(null, "Gym", true), { beside: null, below: "Gym" });
}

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
const draw = (people, cheering, pageWidth = 360) => {
  const layout = T.trainingLayout({ count: people.length, cheerLabel: label("en"), pageWidth });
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
  // Who cannot be cheered has only the way to their profile.
  const without = (more) => draw([{ ...person, workoutId: 8, ...more }]);
  const gym = { id: 3, shortName: "Sample Gym" };

  assert.equal(buttons(without()).length, 1);

  // Gym and minutes, whichever is known, and with neither only that they train.
  assert.deepEqual(without({ trainedSeconds: 1500, gym }).text().slice(1), ["Alex", "25 min", "Sample Gym"]);
  assert.deepEqual(without({ trainedSeconds: 1500, gym: null }).text().slice(1), ["Alex", "25 min"]);
  assert.deepEqual(without({ trainedSeconds: null, gym }).text().slice(1), ["Alex", "Sample Gym"]);
  assert.deepEqual(without({ gym: { id: 3, shortName: null } }).text().slice(1), ["Alex", t("home.widgets.names.now")]);
  assert.equal(
    buttons(without({ trainedSeconds: 1500, gym }))[0].props.accessibilityLabel,
    `Alex, ${t("home.widgets.names.now")}, 25 min, Sample Gym`
  );

  // A long gym or name gives way, the minutes never.
  const flat = (node) => Object.assign({}, ...[node.props.style].flat(Infinity));
  const styleOf = (drawn, text) =>
    flat(drawn.nodes().find((node) => node.props?.numberOfLines === 1 && [node.props.children].flat().join("") === text));
  const long = without({ displayName: "A name that is far too long", trainedSeconds: 3900, gym });

  assert.ok(long.nodes().some((node) => node.props?.style && flat(node).flexBasis === 0 && flat(node).borderRadius === 18), "and the card stays on the page");
  assert.equal(styleOf(long, "65 min").flexShrink, 0);
  assert.equal(styleOf(long, "Sample Gym").flexShrink, 1);
  assert.equal(styleOf(long, "A name that is far too long").flexShrink, 1);

  // Two on the smallest phone: no room for both, so the gym is left out.
  const two = ["a", "b"].map((id) => ({ id, displayName: id, trainedSeconds: 1500, gym }));

  assert.equal(draw(two).text().filter((text) => text === "Sample Gym").length, 2);
  assert.equal(draw(two, {}, 320).text().filter((text) => text === "Sample Gym").length, 0);
  assert.equal(draw(two, {}, 320).text().filter((text) => text === "25 min").length, 2);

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
