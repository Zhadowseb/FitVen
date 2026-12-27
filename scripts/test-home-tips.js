// The short tips on Home: which one shows when, and what is kept of them for each account
// (src/Utils/homeTips.js, src/Services/homeTipsService.js).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");

const phone = new Map();
let phoneWorks = true;
const orFail = (answer) => {
  if (!phoneWorks) throw new Error("the phone will not");
  return answer();
};

loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: {
    getItem: async (key) => orFail(() => phone.get(key) ?? null),
    setItem: async (key, value) => orFail(() => phone.set(key, value)),
    removeItem: async (key) => orFail(() => phone.delete(key)),
  },
});

const T = loadAppModule("src/Utils/homeTips.js");
const service = loadAppModule("src/Services/homeTipsService.js");
const DRAWN = ["friends", "quick", "pr", "streak", "tip"];
const yes = async () => true;
const no = async () => false;
const home = (kinds = ["friends", "tip"], more = {}) => ({
  items: kinds.map((kind) => ({ kind, id: kind })),
  drawn: DRAWN,
  hasRecord: yes,
  hasSplit: yes,
  ...more,
});

async function rules() {
  let kept = T.FIRST_TIPS;
  const on = async (day, at = home()) => {
    const next = await T.pickTip(kept, { today: `day ${day}`, ...at });

    kept = next.kept;
    return next.tip;
  };

  // The first stays, however long it takes, until it is over.
  for (const day of [1, 2, 3, 4, 5, 9]) assert.equal(await on(day), "edit");

  // Nothing new on the day it ended: at most one new tip a day.
  kept = T.endTip(kept, "edit", "day 9");
  assert.equal(await on(9), null);

  // The next for three days, however often the app is opened.
  assert.equal(await on(10), "record");
  assert.equal(await on(10), "record");
  assert.equal(await on(12), "record");
  assert.equal(await on(15), "record");
  // No small card on Home, so the third has nothing to say.
  assert.equal(await on(16), "split");
  kept = T.endTip(kept, "split", "day 16");
  assert.equal(await on(16), null);
  assert.equal(await on(17), null);
  // One that did not fit comes when it does.
  assert.equal(await on(18, home(["friends", "streak"])), "look");
  assert.equal(await on(18, home(["friends"])), null, "it stopped fitting");

  // Each only when it has something to say.
  const after = async (at) =>
    (await T.pickTip({ ...T.FIRST_TIPS, done: ["edit"], tip: null, day: "x" }, { today: "y", ...at })).tip;

  assert.equal(await after(home(["pr"], { hasSplit: no })), "look");
  assert.equal(await after(home(["friends"], { hasRecord: no })), "split");
  assert.equal(await after(home(["quick"], { hasRecord: no })), null);
  assert.equal(await after(home([], { drawn: ["friends"] })), null, "nothing this version cannot add");
  assert.equal(T.cardWithLooks([{ kind: "friends" }, { kind: "streak", id: "s" }]).id, "s");

  for (const bad of [null, "", "{", "[]", "3", "{\"done\":1}"]) assert.equal(T.readTips(bad), T.FIRST_TIPS);
}

async function keeping() {
  const me = { userId: "account-a" };
  const choose = (who = me) => service.chooseTip({ ...who, ...home() });

  assert.equal(await choose(), "edit");
  await service.finishTip("edit", me);
  await service.finishTip("edit", me);
  assert.equal(await choose(), null, "a new one tomorrow");
  assert.equal(await choose({ userId: "account-b" }), "edit", "another account has its own");

  // The card was removed and added again.
  await service.restartTips(me);
  assert.equal(await choose(), "edit");

  await service.finishTip("edit", me);
  await service.forgetTips(me);
  assert.ok(![...phone.keys()].some((key) => key.includes("account-a")));

  // A phone that will not read or write costs the tip and nothing else.
  const warn = console.warn;

  console.warn = () => {};
  phoneWorks = false;
  assert.equal(await choose(), null);
  await service.finishTip("edit", me);
  await service.restartTips(me);
  phoneWorks = true;
  console.warn = warn;
  assert.equal(await choose(), "edit");
}

rules()
  .then(keeping)
  .then(() => console.log("Home tips: one at a time, at most one new a day, and kept for each account."))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
