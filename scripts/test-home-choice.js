// Which Home somebody gets, and what is kept on the phone for it: the choice
// (src/Utils/homeChoice.js, src/Services/homeChoiceService.js), the layout
// (src/Services/homeLayoutService.js) and the page that draws the one or the other
// (src/Pages/HomePage/HomeSwitch.js, OldHome.js).
//
// What would go wrong quietly: the new Home shown to somebody before launch, a
// phone that crashes on it at every start, a start that waits for the server, one
// account's Home on another's screen, a layout left behind by a deleted account,
// and a layout from a newer app written over by an older one.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");

// Whoever runs this may have it set for their own development server.
delete process.env.EXPO_PUBLIC_NEW_HOME;

const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

/* ---------------------------------------------------------------- the fakes -- */

const phone = new Map();
let phoneWorks = true;
let phoneAnswers = true;
let server = { data: null, error: { code: "PGRST205" } };
let serverAnswers = true;
let asked = 0;

const storage = (run) => {
  if (!phoneAnswers) return new Promise(() => {});

  return phoneWorks ? Promise.resolve().then(run) : Promise.reject(new Error("storage"));
};
const AsyncStorage = {
  getAllKeys: async () => [],
  getItem: (key) => storage(() => phone.get(key) ?? null),
  setItem: (key, value) => storage(() => void phone.set(key, value)),
  removeItem: (key) => storage(() => void phone.delete(key)),
  multiRemove: (keys) => storage(() => keys.forEach((key) => phone.delete(key))),
};
const query = {
  select: () => query,
  eq: () => query,
  maybeSingle: () => (serverAnswers ? Promise.resolve(server) : new Promise(() => {})),
};
const fakeSupabase = {
  auth: { onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
  from: () => {
    asked++;
    return query;
  },
};

loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: AsyncStorage,
});
loadAppModule.stubModule("@supabase/supabase-js", {
  createClient: () => fakeSupabase,
  processLock: () => {},
});
loadAppModule.stubModule("react-native", {
  AppState: { addEventListener: () => ({ remove() {} }), currentState: "active" },
  Platform: { OS: "android", select: (options) => options.android ?? options.default },
  NativeModules: {},
});
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});

const constants = { nativeApplicationVersion: "3.0.0", nativeBuildVersion: "1" };

// Every load is the app started again: what was decided is forgotten, what the
// phone keeps is not.
function startApp(version = "3.0.0") {
  constants.nativeApplicationVersion = version;
  loadAppModule.stubModule("expo-constants", { __esModule: true, default: constants });
  return loadAppModule("src/Services/homeChoiceService.js");
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
const quietly = async (run) => {
  const { warn } = console;

  console.warn = () => {};
  try {
    return await run();
  } finally {
    console.warn = warn;
  }
};

/* ---------------------------------------------------------------- the rules -- */

const { HOME_RELEASE, MAX_UNFINISHED_STARTS, pickHome, readStarts, writeStarts } =
  loadAppModule("src/Utils/homeChoice.js");

function rules() {
  assert.equal(HOME_RELEASE, "off", "the new Home is off for everybody until the launch");
  assert.equal(MAX_UNFINISHED_STARTS, 2);

  // Off: nothing anybody says turns it on.
  for (const server of [null, "auto", "old", "new"]) {
    for (const choice of [null, "old", "new"]) {
      assert.equal(pickHome({ release: "off", server, choice }), "old", `${server} ${choice}`);
      assert.equal(pickHome({ server, choice }), "old");
    }
  }

  const table = [
    // release, server, choice, unfinished -> Home
    ["server", null, null, 0, "old"],
    ["server", null, "new", 0, "old"],
    ["server", "auto", "new", 0, "old"],
    ["server", "new", null, 0, "new"],
    ["server", "new", "old", 0, "old"],
    ["server", "old", "new", 0, "old"],
    ["on", null, null, 0, "new"],
    ["on", "auto", null, 0, "new"],
    ["on", null, "old", 0, "old"],
    ["on", "new", "old", 0, "old"],
    ["on", "old", null, 0, "old"],
    ["on", "old", "new", 0, "old"],
    ["on", null, null, 1, "new"],
    ["on", null, null, 2, "old"],
    ["on", "new", "new", 2, "old"],
    ["on", null, null, NaN, "old"],
    ["nonsense", "new", "new", 0, "old"],
  ];

  for (const [release, server, choice, unfinishedStarts, home] of table) {
    assert.equal(
      pickHome({ release, server, choice, unfinishedStarts }),
      home,
      [release, server, choice, unfinishedStarts].join(" ")
    );
  }

  // A test build says so where it is bundled; the shop's never does.
  const choiceCode = read("src/Utils/homeChoice.js");
  const { build } = JSON.parse(read("eas.json"));

  assert.ok(/^const SHOP_RELEASE = "off";$/m.test(choiceCode));
  assert.ok(choiceCode.includes('process.env.EXPO_PUBLIC_NEW_HOME === "1" ? "on" : SHOP_RELEASE'));
  assert.equal(build.production.env?.EXPO_PUBLIC_NEW_HOME, undefined);
  assert.equal(build.production.extends, undefined, "a profile it extends could carry the test's setting");

  assert.equal(readStarts(writeStarts(1, "3.0.0"), "3.0.0"), 1);
  assert.equal(readStarts(writeStarts(2, "3.0.0"), "3.0.1"), 0, "an update tries again");
  for (const bad of [null, "", "{", "7", '{"version":"3.0.0","count":"x"}', '{"version":"3.0.0","count":-4}']) {
    assert.equal(readStarts(bad, "3.0.0"), 0, String(bad));
  }
}

/* -------------------------------------------------------------- the service -- */

async function choosing() {
  const me = { userId: "account-a" };
  const other = { userId: "account-b" };
  const startsOf = ({ userId }) => phone.get(`fitven.home.starts.${userId}`);

  // Before launch: at once, without reading or asking anything.
  let app = startApp();

  assert.equal(app.getOpenHome(me), "old");
  assert.equal(await app.openHome(me), "old");
  assert.equal(asked, 0);
  assert.equal(phone.size, 0);

  // Launched: the mark is on the phone before anybody is told to draw it.
  app = startApp();
  assert.equal(app.getOpenHome(me, "on"), null);
  assert.equal(await app.openHome(me, "on"), "new");
  assert.ok(startsOf(me), "an unfinished start is noted before the new Home is drawn");
  assert.equal(await app.openHome(me, "on"), "new");
  assert.equal(JSON.parse(startsOf(me)).count, 1, "one start counts once, however often Home is built");
  await app.noteHomeFinished(me);
  assert.equal(startsOf(me), undefined);

  // Asking which it is, as the first start does on its first page, counts nothing.
  for (let kills = 0; kills < 4; kills++) {
    app = startApp();
    assert.equal(await app.decideHome(me, "on"), "new");
    assert.equal(startsOf(me), undefined);
    assert.equal(app.getOpenHome(me, "on"), null, "and it is not ready to be drawn");
  }
  // Its picture is a trial of its own, and Home after it is another; still one start.
  assert.equal(await app.openHome(me, "on"), "new");
  assert.equal(app.getOpenHome(me, "on"), "new");
  await app.noteHomeFinished(me);
  assert.equal(await app.openHome(me, "on"), "new");
  assert.equal(JSON.parse(startsOf(me)).count, 1);
  await app.noteHomeFinished(me);

  // Two starts that never finish, then the old one, for this account only.
  for (const expected of ["new", "new", "old", "old"]) {
    app = startApp();
    assert.equal(await app.openHome(me, "on"), expected);
  }
  assert.equal(await app.openHome(other, "on"), "new");
  await app.noteHomeFinished(other);
  // One that finishes in between starts the count over.
  phone.clear();
  for (const finishes of [false, true, false, true, false]) {
    app = startApp();
    assert.equal(await app.openHome(me, "on"), "new");
    if (finishes) await app.noteHomeFinished(me);
  }
  // Given up on, and then: a new version, or choosing it again.
  app = startApp();
  await app.openHome(me, "on");
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "old");
  assert.equal(await startApp("3.0.1").openHome(me, "on"), "new");
  phone.set("fitven.home.starts.account-a", writeStarts(2, "3.0.0 (1)"));
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "old");
  assert.equal(await app.setHomeChoice("new", me, "on"), "new");
  await app.noteHomeFinished(me);

  // It fails while it is drawn: the old one now, and the start stays unfinished.
  phone.clear();
  app = startApp();
  await app.openHome(me, "on");
  app.noteHomeFailed(me);
  assert.equal(app.getOpenHome(me, "on"), "old");
  assert.equal(await app.openHome(me, "on"), "old");
  assert.equal(JSON.parse(startsOf(me)).count, 1);

  // It fails long after it was drawn, start after start.
  phone.clear();
  for (const expected of ["new", "new", "old"]) {
    app = startApp();
    assert.equal(await app.openHome(me, "on"), expected);
    if (expected === "new") {
      await app.noteHomeFinished(me);
      await app.noteHomeFailed(me);
    }
  }

  // Somebody's own choice, per account.
  phone.clear();
  app = startApp();
  assert.equal(await app.setHomeChoice("old", me, "on"), "old");
  assert.equal(await app.getHomeChoice(me), "old");
  assert.equal(await app.getHomeChoice(other), null);
  assert.equal(await app.openHome(other, "on"), "new");

  // The server: never waited for, followed from the next start, kept offline.
  phone.clear();
  serverAnswers = false;
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "new", "no answer yet is no reason to wait");
  await app.noteHomeFinished(me);
  serverAnswers = true;
  server = { data: { value: "old" }, error: null };
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "new");
  await app.noteHomeFinished(me);
  await settle();
  assert.equal(await app.openHome(me, "on"), "new", "not under somebody's hands");
  server = { data: null, error: { code: "PGRST205" } };
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "old", "the next start follows it");
  await settle();
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "old", "and the last answer stands without a new one");
  server = { data: { value: "auto" }, error: null };
  await app.refreshServerHome();
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "new");

  // A phone whose storage fails, or never answers, gets the old one.
  phone.clear();
  phoneWorks = false;
  app = startApp();
  assert.equal(await quietly(() => app.openHome(me, "on")), "old");
  phoneWorks = true;
  phoneAnswers = false;
  app = startApp();
  assert.equal(await app.openHome(me, "on"), "old");
  phoneAnswers = true;

  // A deleted account leaves nothing.
  app = startApp();
  await app.setHomeChoice("new", me, "on");
  await app.setHomeChoice("new", other, "on");
  await app.forgetHomeChoice(me);
  assert.deepEqual([...phone.keys()].filter((key) => key.includes("account-a")), []);
  assert.ok([...phone.keys()].some((key) => key.includes("account-b")));
}

async function keeping() {
  phone.clear();

  const layouts = loadAppModule("src/Services/homeLayoutService.js");
  const { startLayout } = loadAppModule("src/Utils/homeLayout.js");
  const me = { userId: "account-a" };
  const other = { userId: "account-b" };
  const only = (id) => ({ v: 1, width: 360, snap: true, items: [{ id, kind: "total", size: "S", col: "left", y: 16 }] });

  // Nothing kept: the start layout, and it is not written down.
  assert.deepEqual(await layouts.loadHomeLayout({ ...me, width: 360 }), startLayout(360));
  assert.equal(phone.size, 0);

  // One each, and logging out is nobody touching them.
  assert.equal(await layouts.saveHomeLayout(only("mine"), me), true);
  assert.deepEqual(await layouts.loadHomeLayout({ ...other, width: 360 }), startLayout(360));
  await layouts.saveHomeLayout(only("theirs"), other);
  assert.equal((await layouts.loadHomeLayout({ ...me, width: 360 })).items[0].id, "mine");
  await layouts.saveHomeLayout({ ...only("x"), items: [] }, other);
  assert.deepEqual((await layouts.loadHomeLayout({ ...other, width: 360 })).items, [], "emptied stays empty");

  // The last of several quick changes is the one kept.
  await Promise.all([1, 2, 3, 4, 5].map((n) => layouts.saveHomeLayout(only(`n${n}`), me)));
  assert.equal((await layouts.loadHomeLayout({ ...me, width: 360 })).items[0].id, "n5");

  // A newer app has written it: the start layout, changes kept beside it, and the
  // newer one as it was.
  const newer = '{"v":2,"cards":{"a":1}}';

  phone.set("fitven.home.layout.account-a", newer);
  assert.deepEqual(await layouts.loadHomeLayout({ ...me, width: 412 }), startLayout(412));
  await layouts.saveHomeLayout(only("older-app"), me);
  assert.equal(phone.get("fitven.home.layout.account-a"), newer);
  assert.equal((await layouts.loadHomeLayout({ ...me, width: 360 })).items[0].id, "older-app");

  await layouts.deleteHomeLayout(me);
  assert.deepEqual([...phone.keys()], ["fitven.home.layout.account-b"]);

  // When it was changed: by somebody, never by the app, and each change anew.
  const { now } = Date;
  const at = (ms) => (Date.now = () => ms);
  const load = (whose = me) => quietly(() => layouts.loadHomeLayout({ ...whose, width: 360 }));

  try {
    at(1000);
    assert.ok(!("changedAt" in (await load())), "shown by the app");
    assert.equal(await layouts.chooseStartLayout("standard", me), "kept");
    assert.deepEqual([(await load()).picked, "changedAt" in (await load())], [true, false]);
    await layouts.saveHomeLayout(await load(), me);
    assert.deepEqual([(await load()).picked, (await load()).changedAt], [undefined, 1000]);
    at(2000);
    assert.equal((await load()).changedAt, 1000, "reading is no change");
    await layouts.saveHomeLayout(await load(), me);
    assert.equal((await load()).changedAt, 2000, "the older time came along in the layout");

    // The phone would not keep it: trying again keeps the time of the change.
    phoneWorks = false;
    at(3000);
    assert.equal(await quietly(() => layouts.saveHomeLayout(only("late"), me)), false);
    phoneWorks = true;
    at(9000);
    assert.equal((await load()).changedAt, 3000);
    assert.equal(JSON.parse(phone.get("fitven.home.layout.account-a")).changedAt, 3000);

    // One from before this was kept.
    phone.set("fitven.home.layout.account-a", JSON.stringify(only("old")));
    assert.deepEqual(await load(), only("old"));

    const { removeCard } = loadAppModule("src/Utils/homeEdits.js");
    const { toRects } = loadAppModule("src/Utils/homeLayout.js");
    const kept = { ...only("b"), changedAt: 5 };
    const board = { layout: kept, rects: toRects(kept, 360), width: 360, text: 1, heights: {} };

    assert.equal(removeCard(board, "b").board.layout.changedAt, 5, "an edit carries it");
    await layouts.deleteHomeLayout(me);
  } finally {
    Date.now = now;
  }

  phoneWorks = false;
  assert.deepEqual(await quietly(() => layouts.loadHomeLayout({ ...me, width: 360 })), startLayout(360));
  assert.equal(await quietly(() => layouts.saveHomeLayout(only("x"), me)), false);
  phoneWorks = true;
}

async function picking() {
  phone.clear();

  const { startLayout } = loadAppModule("src/Utils/homeLayout.js");
  const { START_LAYOUTS, DEFAULT_START_LAYOUT } = loadAppModule("src/Utils/homeStartLayouts.js");
  // Each is the app started again, with nothing in its memory.
  const start = () => {
    // Stubbing empties what the loader has loaded.
    loadAppModule.stubModule("expo-constants", { __esModule: true, default: constants });
    return loadAppModule("src/Services/homeLayoutService.js");
  };
  const me = { userId: "account-a" };
  const other = { userId: "account-b" };
  const at = (who) => ({ ...who, width: 360 });
  const places = ({ items }) => items.map(({ id, kind, y }) => ({ id, kind, y }));
  const same = async (layouts, who, name) =>
    assert.deepEqual(places(await quietly(() => layouts.loadHomeLayout(at(who)))), places(startLayout(360, name)), name);
  const mine = { v: 1, width: 360, snap: true, items: [{ id: "mine", kind: "total", size: "S", col: "left", y: 16 }] };

  assert.deepEqual(Object.keys(START_LAYOUTS).sort(), ["own", "standard"]);
  assert.equal(DEFAULT_START_LAYOUT, "standard");
  assert.notDeepEqual(startLayout(360, "own"), startLayout(360, "standard"));

  // Kept before Home is drawn, even by somebody who does not wait for the answer.
  let layouts = start();
  const answer = layouts.chooseStartLayout("own", me);
  const drawn = layouts.loadHomeLayout(at(me));

  assert.equal(await answer, "kept");
  assert.deepEqual(places(await drawn), places(startLayout(360, "own")));
  assert.equal(await layouts.hasOwnLayout(me), false, "picked, and not changed");

  // The app closed between the choice and Home; and the other account picks for itself.
  layouts = start();
  await same(layouts, me, "own");
  await same(layouts, other, "standard");
  assert.equal(await layouts.chooseStartLayout("standard", other), "kept");
  await same(layouts, me, "own");

  // All of it is kept, so what the app starts with later never reaches whoever picked.
  assert.deepEqual(JSON.parse(phone.get("fitven.home.layout.account-b")), { ...START_LAYOUTS.standard, picked: true });

  // Picked twice: the last one.
  assert.equal(await layouts.chooseStartLayout("standard", me), "kept");
  await same(layouts, me, "standard");
  await Promise.all([layouts.chooseStartLayout("standard", me), layouts.chooseStartLayout("own", me)]);
  await same(layouts, me, "own");

  // A layout of one's own stays, unless the person chooses to lose it.
  await layouts.saveHomeLayout(mine, me);
  assert.equal(await layouts.hasOwnLayout(me), true);
  assert.equal(await layouts.hasOwnLayout(other), false);
  phoneWorks = false;
  assert.equal(await layouts.hasOwnLayout(me), false, "the phone cannot say");
  assert.equal(await quietly(() => layouts.saveHomeLayout(mine, me)), false);
  assert.equal(await layouts.hasOwnLayout(me), true, "changed, though not kept yet");
  phoneWorks = true;
  assert.equal(await layouts.chooseStartLayout("standard", me), "already");
  assert.equal((await layouts.loadHomeLayout(at(me))).items[0].id, "mine");
  await layouts.saveHomeLayout({ ...mine, items: [] }, me);
  assert.equal(await layouts.chooseStartLayout("standard", me), "already", "an emptied Home is one's own too");
  assert.equal(await layouts.chooseStartLayout("standard", { ...me, replace: true }), "kept");
  await same(layouts, me, "standard");

  // The phone will not keep it: shown all the same, and kept when the phone can.
  phone.clear();
  phoneWorks = false;
  assert.equal(await quietly(() => layouts.chooseStartLayout("own", me)), "memory");
  await same(layouts, me, "own");
  assert.equal(phone.size, 0);
  phoneWorks = true;
  await same(layouts, me, "own");
  await same(start(), me, "own");

  // It could not even be read, and there was one: that one wins when it can be.
  phone.clear();
  await layouts.saveHomeLayout(mine, me);
  phoneWorks = false;
  assert.equal(await quietly(() => layouts.chooseStartLayout("own", me)), "memory");
  phoneWorks = true;
  assert.equal((await layouts.loadHomeLayout(at(me))).items[0].id, "mine");

  // A newer app's layout is never written over.
  const newer = '{"v":2,"cards":{}}';

  phone.set("fitven.home.layout.account-a", newer);
  assert.equal(await layouts.chooseStartLayout("own", me), "kept");
  assert.equal(phone.get("fitven.home.layout.account-a"), newer);
  await same(layouts, me, "own");

  // A deleted account leaves nothing, not in memory either.
  phoneWorks = false;
  await quietly(() => layouts.chooseStartLayout("own", other));
  phoneWorks = true;
  await layouts.deleteHomeLayout(other);
  await same(layouts, other, "standard");
}

// The choice decides what is put on Home the first time, and nothing after that.
async function removing() {
  const { startLayout, toRects } = loadAppModule("src/Utils/homeLayout.js");
  const { removeCard, addCard } = loadAppModule("src/Utils/homeEdits.js");
  const { START_LAYOUTS } = loadAppModule("src/Utils/homeStartLayouts.js");
  const layouts = loadAppModule("src/Services/homeLayoutService.js");
  const me = { userId: "account-a" };
  const load = () => layouts.loadHomeLayout({ ...me, width: 360 });
  const boardOf = (layout) => ({ layout, rects: toRects(layout, 360), width: 360 });
  const kinds = (layout) => layout.items.map((item) => item.kind);
  const before = JSON.stringify(START_LAYOUTS);

  for (const picked of ["standard", "own", null]) {
    // Every card can go, whichever way Home began.
    for (const { id, kind } of startLayout(360, picked ?? "standard").items) {
      phone.clear();
      if (picked) await layouts.chooseStartLayout(picked, me);

      const { board } = removeCard(boardOf(await load()), id);

      assert.equal(await layouts.saveHomeLayout(board.layout, me), true);
      assert.ok(!kinds(await load()).includes(kind), `${kind} came back`);
      assert.ok(!phone.get("fitven.home.layout.account-a").includes("picked"));

      // A later app with another Standard, and a new login on the same phone.
      START_LAYOUTS.standard.items.push({ id: "steps-start", kind: "steps", size: "W", col: "full", y: 592 });
      assert.ok(!kinds(await load()).includes(kind) && !kinds(await load()).includes("steps"));
      assert.equal(await layouts.chooseStartLayout("standard", me), "already");
      assert.ok(!kinds(await load()).includes(kind));
      START_LAYOUTS.standard.items.pop();

      // Only the person puts it back.
      const added = addCard(boardOf(await load()), { kind, id: `${kind}-new` });

      await layouts.saveHomeLayout(added.board.layout, me);
      assert.ok(kinds(await load()).includes(kind));
    }

    // All of them gone is an empty Home, and stays one.
    phone.clear();
    if (picked) await layouts.chooseStartLayout(picked, me);

    let board = boardOf(await load());

    for (const { id } of [...board.layout.items]) board = removeCard(board, id).board;
    await layouts.saveHomeLayout(board.layout, me);
    assert.deepEqual((await load()).items, []);
  }

  assert.equal(JSON.stringify(START_LAYOUTS), before);

  // The phone would not keep the choice. A card is removed, and the app starts again.
  const again = () => {
    loadAppModule.stubModule("expo-constants", { __esModule: true, default: constants });
    return loadAppModule("src/Services/homeLayoutService.js");
  };
  const without = (layout) => removeCard(boardOf(layout), "center-start").board.layout;

  for (const saveWorks of [true, false]) {
    let app = again();
    const open = () => quietly(() => app.loadHomeLayout({ ...me, width: 360 }));

    phone.clear();
    phoneWorks = false;
    assert.equal(await quietly(() => app.chooseStartLayout("standard", me)), "memory");

    const changed = without(await open());

    phoneWorks = saveWorks;
    assert.equal(await quietly(() => app.saveHomeLayout(changed, me)), saveWorks);
    // Not kept either: the change is what Home shows and tries again, not the choice.
    assert.ok(!kinds(await open()).includes("center"));
    phoneWorks = true;
    assert.ok(!kinds(await open()).includes("center"));
    app = again();
    assert.ok(!kinds(await open()).includes("center"), "the old choice was written over the change");
    assert.equal(await app.chooseStartLayout("standard", me), "already");
  }
}

/* ---------------------------------------------------------------- the wiring -- */

function wiring() {
  const app = read("App.js");
  const home = read("src/Pages/HomePage/HomeSwitch.js");
  const old = read("src/Pages/HomePage/OldHome.js");
  const oldStyle = read("src/Pages/HomePage/OldHomeStyle.js");
  const auth = read("src/Services/authService.js");

  assert.ok(/name="HomePage" component=\{HomeSwitch\}/.test(app), "App.js mounts a Home past the switch");
  assert.ok(/<ErrorGuard fallback=\{<OldHome \/>\} onError=\{handleError\}>/.test(home));
  assert.ok(/noteHomeFailed\(/.test(home) && /noteHomeFinished\(/.test(home));

  const deleteAccount = auth.slice(auth.indexOf("export async function deleteAccount"));

  assert.ok(/homeLayoutService\.deleteHomeLayout\(\{ userId \}\)/.test(deleteAccount));
  assert.ok(/homeChoiceService\.forgetHomeChoice\(\{ userId \}\)/.test(deleteAccount));

  // The old Home is the whole old Home, with what has been fixed since.
  for (const part of ["GreetingHeader", "BackgroundPostBar", "DaysSinceCard", "QuickStartCard", "StepsCard", "SplitCards", "AskBar", "FriendsActivity", "ExploreCarousel"]) {
    assert.ok(old.includes(`<${part}`), `the old Home has lost ${part}`);
  }
  assert.ok(/quickRow: \{/.test(oldStyle), "the counter and Quick start no longer share a row");
  for (const [, name] of old.matchAll(/styles\.(\w+)/g)) {
    assert.ok(new RegExp(`\\b${name}: \\{`).test(oldStyle), `OldHomeStyle has no ${name}`);
  }
  assert.ok(
    /await splitService\.noteSplitSessionStarted\(db, \{[^}]*sourceWorkoutId: group\.lastWorkoutId/.test(old),
    "a split card started from the old Home does not go on from its last workout"
  );
  assert.ok(/if \(isStartingRef\.current\) \{\s*return;/.test(old), "a second tap makes a second copy");
  assert.ok(
    /suppressUpNext=\{Boolean\(openToday\?\.first && !openToday\.first\.isRunning\)\}/.test(old) &&
      /subscribeWorkoutSetChanges\(/.test(old) &&
      /live=\{liveWorkout\}/.test(old)
  );

  const sql = read("supabase/migrations/20261228090000_app-setting.sql");

  assert.ok(/enable row level security/.test(sql));
  assert.ok(/revoke all on table public\.app_setting from public, anon, authenticated;/.test(sql));
  assert.ok(!/for (all|insert|update|delete)\b/i.test(sql), "the app can write the setting");
}

// The guard, driven the way React does.
function guarding() {
  const { default: ErrorGuard } = loadAppModule("src/Resources/Components/ErrorGuard.js");
  const guard = new ErrorGuard({ children: "card", fallback: "quiet", resetKey: 1 });
  const with_ = (state, props) => {
    guard.state = { ...guard.state, ...state };
    guard.props = { ...guard.props, ...props };
    Object.assign(guard.state, ErrorGuard.getDerivedStateFromProps(guard.props, guard.state));
    return guard.render();
  };

  assert.equal(guard.render(), "card");
  assert.equal(with_(ErrorGuard.getDerivedStateFromError(), {}), "quiet");
  assert.equal(with_({}, {}), "quiet", "it does not try again by itself");
  assert.equal(with_({}, { resetKey: 2 }), "card", "new data is a new try");
}

(async () => {
  rules();
  await choosing();
  await keeping();
  await picking();
  phone.clear();
  await removing();
  wiring();
  guarding();
  console.log("Home choice: old until launch, the old one after two failed starts, one layout for each account.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
