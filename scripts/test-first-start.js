// The first start of the app (src/Pages/FirstStartPage/, src/Services/firstStartService.js,
// src/Utils/firstStart.js): who sees it, and what is kept of the answers.
//
// The real screens run here, inside the real terms gate, against a pretend phone and a
// pretend server. What would go wrong quietly: somebody who has used the app for a year
// shown it on a new phone, a new account shown it before the terms, Home glimpsed before
// or after it with other cards than the chosen ones, an answer lost by "Skip", an old
// tap opening something on top of Home, and a colour starting it over.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

// The new Home, as after launch. Read when the module is loaded.
process.env.EXPO_PUBLIC_NEW_HOME = "1";

const loadAppModule = require("./lib/loadAppModule");
const createMiniReact = require("./lib/miniReact");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");

/* ---------------------------------------------------------- phone and server -- */

const phone = new Map();
const world = {};

function resetWorld() {
  phone.clear();
  Object.assign(world, {
    phoneWorks: true,
    // The keys the phone never answers about, for as long as this says so.
    phoneHangs: () => false,
    // Told about every write, to the phone or the server.
    onWrite: () => {},
    version: "1",
    // "up", "down" or "silent"
    net: "up",
    hasColumn: true,
    slowTerms: false,
    // The account's row in profile_private, or null for none.
    row: null,
    user: { id: "account-a", email: "a@example.com" },
    updates: [],
    gymWrites: [],
    reads: 0,
    cleared: 0,
  });
}

resetWorld();

const storage = (run, key, kind) => {
  if (kind !== "read") world.onWrite(`phone: ${key}`);
  if (world.phoneHangs(key, kind)) return new Promise(() => {});

  return world.phoneWorks ? Promise.resolve().then(run) : Promise.reject(new Error("storage"));
};

const answerOf = (make) =>
  world.net === "silent"
    ? new Promise(() => {})
    : Promise.resolve().then(() =>
        world.net === "down" ? { data: null, error: { message: "Network request failed" } } : make()
      );

const GYMS = [
  { id: 7, name: "North Gym", short_name: "North Gym", chain: "Chainfit", city: "Northtown" },
  { id: 8, name: "South Gym", short_name: "South Gym", chain: null, city: "Southtown" },
  { id: 9, name: "East Gym", short_name: "East Gym", chain: "Chainfit", city: null },
];

function query(table) {
  const q = { filters: {}, kind: "select" };
  const run = () => {
    if (q.kind !== "select") world.onWrite(`server: ${table}`);

    return answer();
  };
  const answer = () =>
    answerOf(() => {
      if (table === "gym") {
        return { data: q.filters.id ? GYMS.filter(({ id }) => q.filters.id.includes(id)) : GYMS, error: null };
      }

      if (table === "profiles") return { data: { id: q.filters.id, username: "a#0001" }, error: null };
      if (table !== "profile_private") return { data: null, error: null };

      const touches = q.kind === "select" ? q.columns : Object.keys(q.values).join();

      if (!world.hasColumn && touches.includes("onboarding_state")) {
        return { data: null, error: { code: "42703", message: "no such column" } };
      }

      if (q.kind === "select") {
        world.reads++;
        return { data: world.row && { ...world.row }, error: null };
      }

      if (q.kind === "upsert") {
        // What the database does: a new row starts as 'pending'.
        world.row = { ...(world.row ?? { onboarding_state: "pending", home_gym_id: null }), ...q.values };
        if ("home_gym_id" in q.values) world.gymWrites.push(q.values.home_gym_id);
        return { data: null, error: null };
      }

      if (q.kind === "update" && Object.entries(q.filters).every(([k, v]) => k === "user_id" || world.row?.[k] === v)) {
        world.row = { ...world.row, ...q.values };
        world.updates.push(q.values);
      }

      return { data: null, error: null };
    });

  Object.assign(q, {
    select: (columns) => ((q.columns ??= columns), q),
    eq: (key, value) => ((q.filters[key] = value), q),
    in: (key, value) => ((q.filters[key] = value), q),
    or: () => q,
    order: () => q,
    limit: () => q,
    insert: (values) => Object.assign(q, { kind: "insert", values }),
    delete: () => Object.assign(q, { kind: "delete" }),
    upsert: (values) => Object.assign(q, { kind: "upsert", values }),
    update: (values) => Object.assign(q, { kind: "update", values }),
    // The terms gate's own question may well be the slower of the two.
    maybeSingle: async () => {
      if (world.slowTerms && q.columns?.includes("terms_accepted_at")) {
        await new Promise((resolve) => setTimeout(resolve, 60));
      }

      return run();
    },
    single: run,
    then: (resolve, reject) => run().then(resolve, reject),
  });
  return q;
}

let appState = null;
const listeners = { change: new Set(), back: new Set(), auth: new Set() };
const listen = (set, run) => {
  set.add(run);
  return { remove: () => set.delete(run) };
};
// Android asks the newest first, and leaves the app when nobody answers yes.
const pressBack = () => [...listeners.back].reverse().some((run) => run());

/* ----------------------------------------------------------------- the stubs -- */

const mini = createMiniReact();
const inert = new Proxy(function inert() {}, {
  get: (target, key) => (key === "__esModule" ? true : key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : inert),
  apply: () => inert,
  construct: () => ({}),
});

function stubEverything() {
  const specifiers = new Set();
  const visit = (folder) =>
    fs.readdirSync(folder, { withFileTypes: true }).forEach((entry) => {
      const file = path.join(folder, entry.name);

      if (entry.isDirectory()) visit(file);
      else if (file.endsWith(".js")) {
        for (const [, name] of fs.readFileSync(file, "utf8").matchAll(/from\s+["']([^"'.@/][^"']*|@[a-z0-9-]+\/[^"']+)["']/g)) {
          specifiers.add(name);
        }
      }
    });

  visit(path.join(root, "src"));
  specifiers.forEach((name) => {
    if (!/^@(contexts|database|localization|repository|resources|services|utils)\b/.test(name)) {
      loadAppModule.stubModule(name, inert);
    }
  });

  let scheme = null;
  const host = (name) => name;
  const native = {
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => true,
      addEventListener: () => ({ remove() {} }),
    },
    Animated: {
      View: "Animated.View",
      Text: "Animated.Text",
      Value: class {
        setValue() {}
        interpolate() {
          return this;
        }
      },
      timing: () => ({ start() {}, stop() {} }),
      loop: () => ({ start() {}, stop() {} }),
      createAnimatedComponent: (type) => type,
    },
    Appearance: { setColorScheme: (next) => (scheme = next) },
    AppState: { currentState: "active", addEventListener: (name, run) => listen(listeners.change, run) },
    BackHandler: { addEventListener: (name, run) => listen(listeners.back, run) },
    Easing: { bezier: () => 0, out: () => 0, in: () => 0, inOut: () => 0 },
    Keyboard: { dismiss() {}, addListener: () => ({ remove() {} }) },
    NativeModules: {},
    Platform: { OS: "android", select: (options) => options.android ?? options.default },
    StyleSheet: { create: (styles) => styles, hairlineWidth: 0.5, flatten: (style) => style, absoluteFillObject: {} },
    useColorScheme: () => scheme ?? "dark",
    useWindowDimensions: () => ({ width: 360, height: 800, fontScale: 1 }),
  };

  ["ActivityIndicator", "Pressable", "ScrollView", "Text", "TextInput", "TouchableOpacity", "View"].forEach(
    (name) => (native[name] = host(name))
  );
  native.Text = "Text";

  const pass = ({ children }) => children;
  const session = () => (world.user ? { user: world.user } : null);

  Object.entries({
    react: mini.react,
    "react-native": new Proxy(native, { get: (target, key) => target[key] ?? inert }),
    "react-native-svg": new Proxy({ default: "Svg", __esModule: true }, { get: (target, key) => target[key] ?? String(key) }),
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) },
    "react-native-keyboard-controller": { KeyboardProvider: pass, KeyboardAvoidingView: "View" },
    "expo-status-bar": { StatusBar: "StatusBar" },
    "react-native-reanimated": new Proxy(
      {
        __esModule: true,
        default: {
          View: "Animated.View",
          Text: "Animated.Text",
          ScrollView: "Animated.ScrollView",
          createAnimatedComponent: (type) => type,
        },
      },
      { get: (target, key) => target[key] ?? inert }
    ),
    "expo-screen-orientation": { OrientationLock: {}, lockAsync: async () => {} },
    "expo-constants": { __esModule: true, default: {
        get nativeApplicationVersion() {
          return world.version;
        },
        nativeBuildVersion: "1",
      }, },
    "@react-native-async-storage/async-storage": {
      __esModule: true,
      default: {
        getAllKeys: async () => [...phone.keys()],
        getItem: (key) => storage(() => phone.get(key) ?? null, key, "read"),
        setItem: (key, value) => storage(() => void phone.set(key, value), key, "write"),
        removeItem: (key) => storage(() => void phone.delete(key), key, "write"),
        multiRemove: (keys) => storage(() => keys.forEach((key) => phone.delete(key)), keys.join(), "write"),
      },
    },
    "@supabase/supabase-js": {
      processLock: () => {},
      createClient: () => ({
        auth: {
          getSession: async () => ({ data: { session: session() }, error: null }),
          getUser: async () => ({ data: { user: world.user }, error: null }),
          onAuthStateChange: (run) => {
            listeners.auth.add(run);
            return { data: { subscription: { unsubscribe: () => listeners.auth.delete(run) } } };
          },
          startAutoRefresh() {},
          stopAutoRefresh() {},
        },
        from: query,
        rpc: (name) => {
          world.onWrite(`server: ${name}()`);
          return answerOf(() => ({ data: null, error: null }));
        },
      }),
    },
  }).forEach(([name, stub]) => loadAppModule.stubModule(name, stub));
}

stubEverything();
global.React = mini.react;

/* ------------------------------------------------------------------- the app -- */

const h = mini.react.createElement;

/**
 * The part of App.js the first start stands in: the theme, the account, the terms, and a
 * Home that says which cards it was drawn with. Nothing in the memory from the last run.
 */
function startApp() {
  loadAppModule.stubModule("expo-status-bar", { StatusBar: "StatusBar" });

  const { ThemeModeProvider, useThemeMode } = loadAppModule("src/Contexts/ThemeContext.js");
  const { AuthProvider, useAuth } = loadAppModule("src/Contexts/AuthContext.js");
  const Terms = loadAppModule("src/Resources/Components/PrivacyConsentGate/PrivacyConsentGate.js").default;
  const Gate = loadAppModule("src/Pages/FirstStartPage/FirstStartGate.js").default;
  const layouts = loadAppModule("src/Services/homeLayoutService.js");
  const choice = loadAppModule("src/Services/homeChoiceService.js");
  const { useState, useEffect } = mini.react;
  const drawn = [];
  const onLeave = async () => {
    world.cleared++;
    drawn.push("cleared");
  };

  function Home() {
    const { user } = useAuth();
    const [cards, setCards] = useState(null);

    useEffect(() => {
      layouts.loadHomeLayout({ userId: user?.id ?? null, width: 360 }).then((layout) => {
        const kinds = layout.items.map((item) => item.kind).join();

        drawn.push(`home:${kinds}`);
        setCards(kinds);
      });
    }, []);

    return h("Home", { cards });
  }

  function Inside() {
    const { accentTheme, isThemeLoading } = useThemeMode();
    const { user, isAuthLoading } = useAuth();

    if (isThemeLoading || isAuthLoading) return h("Loading");

    return h(
      mini.react.Fragment,
      { key: user?.id ?? "nobody" },
      h(Terms, null, h(Gate, { onLeave }, h(Home, { key: `accent-${accentTheme}` })))
    );
  }

  const tree = mini.mount(() => h(ThemeModeProvider, null, h(AuthProvider, null, h(Inside))));

  return Object.assign(drive(tree), {
    drawn,
    choice,
    layouts,
    home: () => tree.find((node) => node.type === "Home"),
  });
}

/** What a finger and an eye can do with what is drawn. */
function drive(tree) {
  const button = (label) =>
    tree.find(
      (node) =>
        node.props.onPress &&
        (node.props.accessibilityLabel?.startsWith(label) || textOf(node).startsWith(label))
    );

  appState = async (state) => {
    [...listeners.change].forEach((run) => run(state));
    await tree.settle();
  };

  return Object.assign(tree, {
    has: (text) => tree.text().includes(text),
    async press(label) {
      const node = button(label);

      assert.ok(node, `There is no "${label}" in: ${tree.text()}`);
      node.props.onPress();
      await tree.settle();
    },
    async type(text) {
      tree.find((node) => node.type === "TextInput").props.onChangeText(text);
      await tree.settle(400);
    },
    button,
  });
}

const textOf = (node) =>
  typeof node === "string" ? node : (node.children ?? []).map(textOf).join(" ").trim();

/** What a screen reader hears about how far it is. */
const stepOf = (app) =>
  app.find((node) => node.props.accessibilityRole === "progressbar")?.props.accessibilityLabel;

const quietly = async (run) => {
  const { warn, error } = console;

  console.warn = () => {};
  console.error = () => {};
  try {
    return await run();
  } finally {
    Object.assign(console, { warn, error });
  }
};

const { PRIVACY_POLICY_VERSION } = loadAppModule("src/Resources/Legal/privacyPolicy.js");
const { TERMS_VERSION } = loadAppModule("src/Resources/Legal/termsOfUse.js");
const accepted = (more) => ({
  privacy_policy_version: PRIVACY_POLICY_VERSION,
  terms_version: TERMS_VERSION,
  home_gym_id: null,
  ...more,
});
const isNew = () => accepted({ onboarding_state: "pending" });
const LOOK = "Choose your look";
const GYM = "Where is your home gym?";
const HOME = "Choose your Home";
const kept = () => JSON.parse(phone.get("fitven.first-start.account-a") ?? "null");
const pickedLayout = () => JSON.parse(phone.get("fitven.home.layout.account-a") ?? "null");
const picked = (name) => loadAppModule("src/Utils/homeLayout.js").pickedStart(name);

async function open(settings = {}) {
  Object.assign(world, settings);

  const app = startApp();

  await quietly(() => app.settle());
  return app;
}

const checks = [];
const check = (name, run) => checks.push([name, run]);

/* ----------------------------------------------------------------- who sees it -- */

check("an old account on a new phone goes straight to Home, and is not asked about again", async () => {
  for (const state of [null, "done", "something from later"]) {
    resetWorld();

    let app = await open({ row: accepted({ onboarding_state: state }) });

    assert.ok(app.home(), `state ${state}`);
    assert.equal(app.drawn[0], app.drawn.find((step) => step.startsWith("home:")), "nothing before Home");
    assert.equal(pickedLayout(), null, "and no layout was picked for them");
    app.unmount();

    const readsBefore = world.reads;

    world.net = "silent";
    app = await open();
    assert.ok(app.home(), "the phone knows, also without an answer");
    assert.equal(world.reads, readsBefore);
    app.unmount();
  }
});

check("no net, or a server without the field: Home, and asked again next time", async () => {
  for (const settings of [{ net: "down" }, { hasColumn: false }]) {
    resetWorld();

    let app = await open({ row: isNew(), ...settings });

    assert.ok(app.home());
    assert.equal(kept(), null, "nothing is concluded from no answer");
    app.unmount();

    app = await open({ net: "up", hasColumn: true });
    assert.ok(app.has(LOOK));
    app.unmount();
  }
});

check("the calm page is over within two seconds at every start, whatever does not answer", async () => {
  const anyKey = () => true;
  const firstStartKey = (key) => key.startsWith("fitven.first-start.");

  for (const [name, settings] of [
    ["no net", { net: "down" }],
    ["no answer from the net", { net: "silent" }],
    ["the column is missing", { hasColumn: false }],
    ["the phone does not answer", { phoneHangs: anyKey }],
    ["neither answers", { phoneHangs: anyKey, net: "silent" }],
    ["only this one key does not", { phoneHangs: firstStartKey, net: "silent" }],
    ["the phone cannot write", { phoneHangs: (key, kind) => kind === "write" }],
    ["the storage fails", { phoneWorks: false, net: "silent" }],
  ]) {
    resetWorld();
    // An account from before the first start, that this phone has not asked about yet.
    Object.assign(world, { row: accepted({ onboarding_state: null }) }, settings);

    for (let start = 1; start <= 3; start++) {
      const service = loadAppModule("src/Services/firstStartService.js");
      const began = Date.now();
      const answer = await quietly(() => service.checkFirstStart({ userId: "account-a" }, "on"));

      assert.ok(Date.now() - began < 2300, `${name}, start ${start}: ${Date.now() - began} ms`);
      assert.deepEqual(answer, { view: "home" }, `${name}, start ${start}`);
    }
  }
});

check("without an answer, an old account sees the calm page and then Home, start after start", async () => {
  world.row = accepted({ onboarding_state: null });
  world.net = "silent";

  for (let start = 1; start <= 2; start++) {
    const app = startApp();

    await quietly(() => app.settle(300));
    assert.ok(!app.home() && !app.has(LOOK));
    await quietly(() => app.settle(2000));
    assert.ok(app.home(), `start ${start}`);
    app.unmount();
  }
});

check("a new account: the terms first, no glimpse of Home, and then the first start", async () => {
  world.slowTerms = true;

  const app = startApp();
  const seen = new Set();
  const watch = () => {
    if (app.home()) seen.add("home");
    if (app.has(LOOK)) seen.add("first start");
  };

  await quietly(() => app.settle(200, watch));
  assert.deepEqual([...seen], [], "neither before a yes to the terms");

  const accept = app.findAll((node) => node.props.onPress).at(-1);

  accept.props.onPress();
  await quietly(() => app.settle(200, watch));
  assert.deepEqual([...seen], ["first start"]);
  assert.ok(stepOf(app) === "1 of 3");
  app.unmount();
});

check("terms from an older version are asked for before it goes on", async () => {
  const app = await open({ row: { ...isNew(), terms_version: "old" } });

  assert.ok(!app.has(LOOK) && !app.home());
  app.unmount();
});

check("switched off, the server is not asked and nobody sees it", async () => {
  const service = loadAppModule("src/Services/firstStartService.js");
  const { isFirstStartOut } = loadAppModule("src/Utils/firstStart.js");

  world.row = isNew();
  assert.equal(service.isFirstStartOff({ userId: "account-a" }, "off"), true);
  assert.deepEqual(await service.checkFirstStart({ userId: "account-a" }, "off"), { view: "home" });
  assert.equal(world.reads, 0);
  assert.equal(isFirstStartOut("server", "old"), false);
  assert.equal(isFirstStartOut("server", "new"), true);
  assert.ok(/const SHOP_RELEASE = "off";/.test(read("src/Utils/homeChoice.js")));
});

/* ------------------------------------------------------------------- the steps -- */

check("closed halfway, it continues on the same step with the centre still chosen", async () => {
  let app = await open({ row: isNew() });

  await app.press("Dark");
  await app.press("Coral");
  await app.press("Next");
  assert.ok(app.has(GYM) && stepOf(app) === "2 of 3");
  await appState("background");
  app.unmount();

  app = await open();
  assert.ok(app.has(GYM));
  await app.type("south");
  await app.press("South Gym");
  assert.deepEqual(world.gymWrites, [8]);
  assert.ok(app.has(HOME));
  await appState("background");
  app.unmount();

  app = await open();
  assert.ok(app.has(HOME) && stepOf(app) === "3 of 3");
  await app.press("Back");
  assert.ok(app.has("South Gym"), "the chosen one stands first");
  assert.equal(phone.get("fitapp.theme-preference"), "dark");
  assert.equal(phone.get("fitapp.accent-theme"), "coral");
  app.unmount();
});

check("\"Skip\" all the way: Standard, and no answer is taken back", async () => {
  phone.set("fitapp.accent-theme", "volt");

  const app = await open({ row: { ...isNew(), home_gym_id: 7 } });

  await app.press("Skip");
  await app.press("Skip");
  assert.ok(app.has(HOME));
  await app.press("Skip");
  assert.ok(app.home());
  assert.equal(world.row.home_gym_id, 7);
  assert.deepEqual(world.gymWrites, []);
  assert.equal(phone.get("fitapp.accent-theme"), "volt");
  assert.deepEqual(pickedLayout(), picked("standard"));
  assert.equal(world.row.onboarding_state, "done");
  app.unmount();
});

check("the three ways without a centre go on, and take back one just chosen", async () => {
  for (const [label, search] of [
    ["I train in several places", null],
    ["I train at home", null],
    ["My gym is not on the list", "nowhere"],
  ]) {
    resetWorld();

    const app = await open({ row: isNew() });

    await app.press("Next");
    if (search) await app.type(search);
    await app.press(label);
    assert.ok(app.has(HOME), label);
    assert.deepEqual(world.gymWrites, [], "nothing to write");
    await app.press("Back");
    await app.press("I train in several places");
    await app.press("Back");
    await app.type("north");
    await app.press("North Gym");
    await app.press("Back");
    if (search) await app.type(search);
    await app.press(label);
    assert.deepEqual(world.gymWrites, [7, null]);
    app.unmount();
  }
});

check("a centre has its chain and town under the name, in the search and as the chosen one", async () => {
  const under = (app, label) => textOf(app.button(label)).slice(label.length).trim();
  const app = await open({ row: isNew() });

  await app.press("Next");
  for (const [label, search, line] of [
    ["North Gym", "north", "Chainfit · Northtown"],
    ["South Gym", "south", "Southtown"],
    ["East Gym", "east", "Chainfit"],
  ]) {
    await app.type(search);
    assert.equal(under(app, label), line);
    await app.press(label);
    await app.press("Back");
    assert.equal(under(app, label), line, "chosen");
  }
  app.unmount();
});

check("no small texts: not the step's number, and no second line under the ways without a centre", async () => {
  const { setLanguage } = loadAppModule("src/Localization/i18n.js");
  const page = loadAppModule("src/Pages/FirstStartPage/FirstStartPageStyle.js").default;
  const without = ["I train in several places", "I train at home", "My gym is not on the list"];
  const app = await open({ row: isNew() });

  setLanguage("en");
  for (const [index, title] of [LOOK, GYM, HOME].entries()) {
    assert.ok(app.has(title));
    assert.equal(stepOf(app), `${index + 1} of 3`, "a screen reader still gets it");
    assert.ok(!/\d of \d|nothing is saved/i.test(app.text()), app.text());
    if (title === GYM) {
      assert.ok(!/others in fitven|can see your/i.test(app.text()));
      for (const label of without.slice(0, 2)) assert.equal(textOf(app.button(label)), label);
      await app.type("nowhere");
      assert.equal(textOf(app.button(without[2])), without[2]);
    }
    if (title !== HOME) await app.press("Skip");
  }
  app.unmount();

  assert.ok(page.row.minHeight >= 44 && page.row.alignItems === "center");
  for (const language of fs.readdirSync(path.join(root, "src/Localization/locales"))) {
    const texts = loadAppModule(`src/Localization/locales/${language}/firstStart.js`).default;

    assert.ok(!("trial" in texts), language);
    assert.deepEqual(Object.keys(texts.gym).filter((key) => key === "seen" || key.endsWith("Meta")), [], language);
  }
  assert.ok(!/\bnote=/.test(read("src/Pages/FirstStartPage/FirstStartTrialPage.js")), "nor when looked at");
});

check("a centre that cannot be kept says so, and stays", async () => {
  const app = await open({ row: isNew() });

  await app.press("Next");
  await app.type("north");
  world.net = "down";
  await quietly(() => app.press("North Gym"));
  assert.ok(app.has(GYM) && app.has("could not be saved"));
  await app.press("Skip");
  assert.ok(app.has(HOME));
  app.unmount();
});

check("a new colour rebuilds the navigation, and the first start stands", async () => {
  const app = await open({ row: isNew() });

  await app.press("Coral");
  assert.ok(app.has(LOOK) && !app.home());
  await app.press("Next");
  await app.press("Back");
  await app.press("Ultraviolet");
  assert.ok(app.has(LOOK));
  assert.equal(
    app.findAll((node) => node.props.accessibilityState?.checked).map((n) => n.props.accessibilityLabel).join(),
    "Automatic,Ultraviolet"
  );
  app.unmount();
});

/* -------------------------------------------------------------------- the end -- */

check("both choices lead straight to a Home drawn with them, once old taps are cleared", async () => {
  for (const [name, button, isOwn] of [
    ["Standard", "Use Standard", false],
    ["Build your own", "Build your own", true],
  ]) {
    resetWorld();
    phone.set("fitven.first-start.account-a", JSON.stringify({ state: "open", step: "home" }));

    const app = await open({ row: isNew() });
    const { startLayout } = loadAppModule("src/Utils/homeLayout.js");
    const expected = startLayout(360, isOwn ? "own" : "standard").items.map((item) => item.kind).join();
    const radios = () => app.findAll((node) => node.props.accessibilityRole === "radio");

    assert.equal(radios()[0].props.accessibilityState.checked, true, "Standard is chosen beforehand");
    if (isOwn) {
      radios()[1].props.onPress();
      await app.settle();
    }

    const press = app.findAll((node) => node.props.onPress && textOf(node) === button).at(-1);

    // Twice at once is one answer.
    press.props.onPress();
    press.props.onPress();
    await app.settle();
    assert.deepEqual(app.drawn, ["cleared", `home:${expected}`], name);
    assert.equal(kept().state, "done");
    assert.equal(world.updates.length, 1);
    app.unmount();
  }
});

check("a phone that cannot keep the choice shows it all the same", async () => {
  phone.set("fitven.first-start.account-a", JSON.stringify({ state: "open", step: "home" }));

  const app = await open({ row: isNew() });

  app.findAll((node) => node.props.accessibilityRole === "radio")[1].props.onPress();
  await app.settle();
  world.phoneWorks = false;
  await quietly(async () => {
    app.findAll((node) => node.props.onPress && textOf(node) === "Build your own").at(-1).props.onPress();
    await app.settle();
  });
  assert.deepEqual(app.drawn, ["cleared", "home:friends"]);
  world.phoneWorks = true;
  await app.layouts.loadHomeLayout({ userId: "account-a", width: 360 });
  assert.deepEqual(pickedLayout(), picked("own"), "and it is kept when it can be");
  app.unmount();
});

check("finished without net: Home, and the account is told at the next start", async () => {
  phone.set("fitven.first-start.account-a", JSON.stringify({ state: "open", step: "home" }));

  let app = await open({ row: isNew() });

  world.net = "down";
  await quietly(() => app.press("Skip"));
  assert.ok(app.home());
  assert.deepEqual(kept(), { state: "done", sent: false });
  assert.equal(world.row.onboarding_state, "pending");
  app.unmount();

  app = await open({ net: "up" });
  assert.ok(app.home());
  assert.equal(world.row.onboarding_state, "done");
  assert.deepEqual(kept(), { state: "done", sent: true });
  app.unmount();
});

check("it never puts cards back: a layout of one's own survives every later start", async () => {
  phone.set("fitven.first-start.account-a", JSON.stringify({ state: "open", step: "home" }));

  let app = await open({ row: isNew() });

  await app.press("Skip");
  await app.layouts.saveHomeLayout({ v: 1, width: 360, snap: true, items: [] }, { userId: "account-a" });
  app.unmount();

  const mine = phone.get("fitven.home.layout.account-a");

  for (const row of [world.row, isNew()]) {
    app = await open({ row });
    assert.ok(app.home());
    assert.equal(phone.get("fitven.home.layout.account-a"), mine);
    app.unmount();
  }

  // Even when the phone forgot that it was done, and it is gone through again.
  phone.delete("fitven.first-start.account-a");
  app = await open({ row: isNew() });
  for (let i = 0; i < 2; i++) await app.press("Skip");
  assert.ok(app.home());
  assert.equal(phone.get("fitven.home.layout.account-a"), mine);
  app.unmount();
});

check("Android's back button: a step back, out of the app on the first, and never into it again", async () => {
  const app = await open({ row: isNew() });

  assert.equal(pressBack(), false, "the first step leaves the app");
  await app.press("Next");
  await app.press("Skip");
  assert.equal(pressBack(), true);
  await app.settle();
  assert.ok(app.has(GYM));
  await app.press("Skip");
  await app.press("Skip");
  assert.ok(app.home());
  assert.equal(listeners.back.size, 0, "nobody is left to answer it");
  assert.equal(pressBack(), false);
  app.unmount();
});

check("with the old Home there are two steps, and nothing about layouts", async () => {
  phone.set("fitven.home.choice.account-a", "old");

  let app = await open({ row: isNew() });

  assert.ok(stepOf(app) === "1 of 2");
  await app.press("Next");
  assert.ok(stepOf(app) === "2 of 2");
  await app.press("I train at home");
  assert.ok(app.home());
  assert.equal(pickedLayout(), null);
  assert.equal(world.cleared, 1);
  app.unmount();

  // It became the old one between two starts.
  phone.set("fitven.first-start.account-a", JSON.stringify({ state: "open", step: "home" }));
  app = await open({ row: isNew() });
  assert.ok(app.has(GYM));
  app.unmount();
});

/* ----------------------------------------------------- two phones, two accounts -- */

check("finished on another phone meanwhile: this one stops and writes nothing", async () => {
  let app = await open({ row: isNew() });

  await app.press("Next");
  await app.type("north");
  world.row = { ...world.row, onboarding_state: "done", home_gym_id: 8 };
  await app.press("North Gym");
  assert.ok(app.home());
  assert.equal(world.row.home_gym_id, 8);
  assert.deepEqual(world.gymWrites, []);
  assert.deepEqual(world.updates, []);
  app.unmount();

  resetWorld();
  app = await open({ row: isNew() });
  world.row = { ...world.row, onboarding_state: "done" };
  await appState("active");
  assert.ok(app.home(), "noticed when the app comes back");
  app.unmount();
});

check("another new account on the same phone gets its own", async () => {
  let app = await open({ row: isNew() });

  for (let i = 0; i < 3; i++) await app.press("Skip");
  app.unmount();

  app = await open({ user: { id: "account-b" }, row: isNew() });
  assert.ok(app.has(LOOK));
  await app.press("Next");
  app.unmount();

  const service = loadAppModule("src/Services/firstStartService.js");

  assert.equal(kept().state, "done");
  await service.forgetFirstStart({ userId: "account-b" });
  assert.equal(phone.has("fitven.first-start.account-b"), false);
});

/* ------------------------------------------------------ closed, killed, crashed -- */

const starts = () => JSON.parse(phone.get("fitven.home.starts.account-a") ?? "null")?.count ?? 0;
const onLastStep = () =>
  phone.set("fitven.first-start.account-a", JSON.stringify({ state: "open", step: "home" }));
const me = { userId: "account-a" };
// Nothing gets to run when the app is killed or crashes.
const kill = (app) => app.unmount();

check("killed on the first two steps, however often, all three are still there", async () => {
  for (const step of [LOOK, LOOK, LOOK, GYM, GYM, GYM]) {
    const app = await open({ row: isNew() });

    if (step === GYM && app.has(LOOK)) await app.press("Next");
    assert.ok(app.has(step) && stepOf(app).endsWith("of 3"), step);
    assert.equal(starts(), 0);
    kill(app);
  }

  const app = await open();

  await app.press("Skip");
  assert.ok(app.has(HOME));
  assert.equal(starts(), 1, "from its picture on, a crash counts");
  await app.press("Back");
  assert.equal(starts(), 0, "and no longer than it is there");
  await app.press("Skip");
  assert.equal(starts(), 1);
  await app.press("Use Standard");
  assert.deepEqual(pickedLayout(), picked("standard"));
  app.unmount();
});

check("killed twice on the last step: finished without it, and the next version has Standard", async () => {
  onLastStep();

  for (let count = 1; count <= 2; count++) {
    const app = await open({ row: isNew() });

    assert.ok(app.has(HOME));
    assert.equal(starts(), count);
    kill(app);
  }

  let app = await open();

  assert.ok(app.has(GYM) && stepOf(app) === "2 of 2");
  await app.press("Skip");
  assert.ok(app.home());
  assert.equal(await app.choice.openHome(me), "old");
  assert.equal(pickedLayout(), null);
  assert.equal(world.row.onboarding_state, "done");
  app.unmount();

  app = await open({ version: "2" });
  assert.ok(app.home() && !app.has(GYM));
  assert.equal(await app.choice.openHome(me), "new");

  const { startLayout } = loadAppModule("src/Utils/homeLayout.js");
  const kinds = ({ items }) => items.map(({ kind }) => kind);

  assert.deepEqual(kinds(await app.layouts.loadHomeLayout({ ...me, width: 360 })), kinds(startLayout(360, "standard")));
  app.unmount();
});

check("Home itself crashes right after the first start: the old one after two", async () => {
  onLastStep();

  let app = await open({ row: isNew() });

  await app.press("Use Standard");
  // What HomeSwitch asks before it draws.
  assert.equal(await app.choice.openHome(me), "new");
  assert.equal(starts(), 1, "the picture and Home are one start");
  kill(app);

  app = await open();
  assert.ok(app.home());
  assert.equal(await app.choice.openHome(me), "new");
  assert.equal(starts(), 2);
  kill(app);

  app = await open();
  assert.ok(app.home());
  assert.equal(await app.choice.openHome(me), "old");
  assert.deepEqual(pickedLayout(), picked("standard"), "what was chosen is kept for when it works");
  app.unmount();
});

check("put away on the last step is not a crash, and coming back to it can be one", async () => {
  onLastStep();

  for (let i = 0; i < 4; i++) {
    const app = await open({ row: isNew() });

    assert.ok(app.has(HOME), `start ${i + 1}`);
    await appState("background");
    assert.equal(starts(), 0);
    await appState("active");
    assert.equal(starts(), 1);
    await appState("background");
    app.unmount();
  }
});

check("a picture that cannot be drawn counts, also when the app is put away after it", async () => {
  const service = loadAppModule("src/Services/firstStartService.js");

  assert.equal(await service.openHomeStep(me), true);
  await service.failHomeStep(me);
  await service.leaveHomeStep(me);
  assert.equal(starts(), 1);
  assert.equal(await service.openHomeStep(me), false);
  assert.ok(/<ErrorGuard[^>]*onError=\{onPictureFailed\}/.test(read("src/Pages/FirstStartPage/Components/HomeStep.js")));
});

check("a phone too busy to note that the last step opens: Home now, that step next time", async () => {
  let app = await open({ row: isNew() });

  await app.press("Next");
  world.phoneHangs = (key, kind) => kind === "write" && key.startsWith("fitven.home.starts.");
  await quietly(async () => {
    await app.press("Skip");
    assert.ok(app.has(GYM) && !app.has(HOME), "not drawn before it is noted");
    await app.settle(2300);
  });
  assert.ok(app.home());
  assert.equal(world.row.onboarding_state, "pending", "it is not finished");
  app.unmount();

  app = await open({ phoneHangs: () => false });
  assert.ok(app.has(HOME));
  app.unmount();
});

check("Home already changed on this phone: nothing is asked that would not happen", async () => {
  const { pickedStart } = loadAppModule("src/Utils/homeLayout.js");
  const { picked: _picked, ...mine } = pickedStart("own");

  phone.set("fitven.home.layout.account-a", JSON.stringify(mine));

  let app = await open({ row: isNew() });

  assert.ok(stepOf(app) === "1 of 2");
  await app.press("Skip");
  assert.ok(stepOf(app) === "2 of 2");
  await app.press("Skip");
  assert.ok(app.home());
  assert.deepEqual(pickedLayout(), mine);
  assert.equal(world.row.onboarding_state, "done");
  app.unmount();

  // One only picked, and never changed, can still be picked again.
  resetWorld();
  phone.set("fitven.home.layout.account-a", JSON.stringify(pickedStart("own")));
  app = await open({ row: isNew() });
  assert.ok(stepOf(app) === "1 of 3");
  app.unmount();
});

/* ---------------------------------------------------- only looked at (test build) -- */

// Forgets every loaded file, so the next one is read as when the app starts.
const forget = () => loadAppModule.stubModule("expo-status-bar", { StatusBar: "StatusBar" });

check("looked at from the profile: every choice in every step, and nothing is written anywhere", async () => {
  // An old account with everything of its own.
  phone.set("fitapp.theme-preference", "light");
  phone.set("fitapp.accent-theme", "volt");
  phone.set("fitven.home.layout.account-a", JSON.stringify({ v: 1, width: 360, snap: true, items: [] }));
  world.row = accepted({ onboarding_state: null, home_gym_id: 7 });

  const before = JSON.stringify([[...phone], world.row]);
  const written = [];

  world.onWrite = (what) => written.push(what);
  forget();

  const { ThemeModeProvider, useThemeMode } = loadAppModule("src/Contexts/ThemeContext.js");
  const { AuthProvider } = loadAppModule("src/Contexts/AuthContext.js");
  const Trial = loadAppModule("src/Pages/FirstStartPage/FirstStartTrialPage.js").default;
  const choice = loadAppModule("src/Services/homeChoiceService.js");
  const { Colors } = loadAppModule("src/Resources/GlobalStyling/colors.js");
  let colours = null;

  const walk = async (steps) => {
    let left = 0;
    let look = null;

    function Around() {
      const { themeMode, accentTheme, isThemeLoading } = useThemeMode();

      look = `${themeMode} ${accentTheme}`;
      return isThemeLoading ? null : h(Trial, { navigation: { goBack: () => left++ } });
    }

    const app = drive(mini.mount(() => h(ThemeModeProvider, null, h(AuthProvider, null, h(Around)))));

    await app.settle();
    colours ??= JSON.stringify(Colors);
    await steps(app, () => left);
    assert.equal(look, "light volt", "the app looks as it did");
    assert.equal(JSON.stringify(Colors), colours);
    app.unmount();
  };

  await walk(async (app, left) => {
    for (const label of ["Automatic", "Light", "Dark", "Ember", "Volt", "Ultraviolet", "Coral"]) {
      await app.press(label);
      assert.ok(
        app
          .findAll((node) => node.props.accessibilityState?.checked)
          .some((node) => node.props.accessibilityLabel === label),
        `${label} shows as chosen`
      );
    }

    assert.equal(pressBack(), false, "back on the first step is the navigation's");
    await app.press("Next");
    for (const [label, search] of [
      ["I train in several places", null],
      ["I train at home", null],
      ["My gym is not on the list", "nowhere"],
      ["North Gym", "north"],
      ["South Gym", "south"],
      ["I train at home", null],
    ]) {
      if (search) await app.type(search);
      await app.press(label);
      assert.ok(app.has(HOME), label);
      await appState("background");
      await appState("active");
      assert.equal(pressBack(), true);
      await app.settle();
      assert.ok(app.has(GYM));
    }
    await app.press("Skip");
    await app.press("Use Standard");
    assert.equal(left(), 1);
  });

  await walk(async (app, left) => {
    for (let i = 0; i < 3; i++) await app.press("Skip");
    assert.equal(left(), 1);
  });

  await walk(async (app, left) => {
    await app.press("Next");
    await app.press("Skip");
    app.findAll((node) => node.props.accessibilityRole === "radio")[1].props.onPress();
    await app.settle();
    app.findAll((node) => node.props.onPress && textOf(node) === "Build your own").at(-1).props.onPress();
    await app.settle();
    assert.equal(left(), 1);
  });

  // Killed in the middle: there is nothing to put back.
  await walk(async (app) => {
    await app.press("Dark");
    await app.press("Coral");
  });

  assert.deepEqual(written, []);
  assert.equal(JSON.stringify([[...phone], world.row]), before);
  assert.equal(choice.getDecidedHome(me), null, "Home has not been decided, let alone tried");

  // The alarm itself works.
  await loadAppModule("src/Services/firstStartService.js").keepStep({ ...me, step: "gym" });
  await loadAppModule("src/Services/gymService.js").setHomeGym({ ...me, gymId: 8 });
  assert.equal(written.length, 2);
});

check("a shop build has neither the line nor the way in, also with the new Home on for everybody", async () => {
  const value = process.env.EXPO_PUBLIC_NEW_HOME;
  const inBuild = (setting, release) => {
    if (setting === undefined) delete process.env.EXPO_PUBLIC_NEW_HOME;
    else process.env.EXPO_PUBLIC_NEW_HOME = setting;
    forget();

    const homeChoice = loadAppModule("src/Utils/homeChoice.js");

    if (release) homeChoice.HOME_RELEASE = release;
    return [homeChoice.HOME_RELEASE, loadAppModule("src/Utils/firstStart.js").HAS_FIRST_START_TRIAL];
  };

  try {
    assert.deepEqual(inBuild(undefined), ["off", false]);
    assert.deepEqual(inBuild(undefined, "on"), ["on", false], "launch day");
    assert.deepEqual(inBuild(undefined, "server"), ["server", false]);
    assert.deepEqual(inBuild("1"), ["on", true]);
  } finally {
    process.env.EXPO_PUBLIC_NEW_HOME = value;
    forget();
  }

  const { production } = JSON.parse(read("eas.json")).build;

  assert.equal(production.env?.EXPO_PUBLIC_NEW_HOME, undefined);
  assert.equal(production.extends, undefined);

  // One switch, and both places stand behind it.
  const app = read("App.js");
  const profile = read("src/Pages/ProfilePage/ProfilePage.js");

  assert.ok(/HAS_FIRST_START_TRIAL = process\.env\.EXPO_PUBLIC_NEW_HOME === "1";/.test(read("src/Utils/firstStart.js")));
  assert.ok(/\{HAS_FIRST_START_TRIAL \? \(\s*<Stack\.Screen name=\{FIRST_START_TRIAL_ROUTE\}[^>]*>\s*\) : null\}/.test(app));
  assert.equal(app.match(/component=\{FirstStartTrialPage\}/g).length, 1);
  assert.ok(
    /\{HAS_FIRST_START_TRIAL \? \(\s*<View style=\{styles\.tileRow\}>\s*<SettingsTile\s+icon=[^\n]*\n\s*label=[^\n]*\n\s*value=[^\n]*\n\s*onPress=\{\(\) => navigation\.navigate\(FIRST_START_TRIAL_ROUTE\)\}\s*\/>\s*<\/View>\s*\) : null\}/.test(profile)
  );
  assert.equal(profile.match(/FIRST_START_TRIAL_ROUTE/g).length, 2, "its import and that line");
});

check("what is only looked at has a do-nothing answer for everything the pages call", async () => {
  const answers = loadAppModule("src/Pages/FirstStartPage/trialAnswers.js");
  const service = loadAppModule("src/Services/firstStartService.js");
  const pages = ["FirstStartPage", ...["GymStep", "HomeStep", "LookStep", "StepHeader"].map((name) => `Components/${name}`)]
    .map((name) => read(`src/Pages/FirstStartPage/${name}.js`))
    .join("\n");
  const called = [...new Set([...pages.matchAll(/\bservice\.(\w+)\(/g)].map(([, name]) => name))].sort();

  assert.ok(called.length > 5);
  assert.deepEqual(called, Object.keys(answers).sort());
  for (const name of called) assert.equal(typeof service[name], "function", name);
  assert.ok(!/firstStartService\.(?!checkFirstStart's)/.test(pages), "nothing goes around it");
  assert.ok(!/\bimport\b/.test(read("src/Pages/FirstStartPage/trialAnswers.js").replace(/\/\/.*$/gm, "")));
});

/* ----------------------------------------------------------- read, not run -- */

check("the wiring", async () => {
  const app = read("App.js");
  const gate = app.indexOf("<FirstStartGate onLeave={forgetEarlierTaps}>");
  const end = app.indexOf("</FirstStartGate>");
  const inside = app.slice(gate, end);

  assert.ok(app.indexOf("<PrivacyConsentGate>") < gate && end < app.indexOf("</PrivacyConsentGate>"));
  assert.ok(gate > 0 && inside.includes("<RootNavigator key=") && inside.includes("<WatchWalkPrompt />"));

  const forget = app.slice(app.indexOf("async function forgetEarlierTaps"), app.indexOf("const RUN_HEART_RATE_CHART_ROUTE"));

  assert.ok(forget.includes("notificationService.clearLastNotificationResponse()"));
  // The very key openLiveWorkoutFinish looks for.
  assert.ok(forget.includes("handledLiveWorkoutLinks.add(`initial:${url}`)"));
  assert.ok(app.includes("const linkKey = initial ? `initial:${url}` : null;"));

  const folder = "src/Pages/FirstStartPage";
  const files = [
    ...fs.readdirSync(path.join(root, folder)).filter((name) => name.endsWith(".js")),
    ...fs.readdirSync(path.join(root, folder, "Components")).map((name) => `Components/${name}`),
  ].map((name) => `${folder}/${name}`);

  // No question from the phone, and no screen that needs the navigation.
  for (const file of [...files, "src/Services/firstStartService.js"]) {
    assert.ok(!/GymsPage|locationService|getCurrentPosition|notificationService|useNavigation/.test(read(file)), file);
  }

  const calls = files.concat("src/Services/firstStartService.js", "App.js").filter((file) => /chooseStartLayout\(/.test(read(file)));

  assert.deepEqual(calls, ["src/Services/firstStartService.js"], "one place puts cards on Home");
  assert.ok(!/replace: true/.test(read("src/Services/firstStartService.js")));
  assert.ok(/firstStartService\.forgetFirstStart\(\{ userId \}\)/.test(read("src/Services/authService.js")));
});

(async () => {
  const only = process.argv[2];

  for (const [name, run] of checks) {
    if (only && !name.includes(only)) continue;
    resetWorld();
    try {
      await run();
    } catch (error) {
      console.error(`FAILED: ${name}`);
      throw error;
    }
  }

  console.log(`First start: ${checks.length} checks passed.`);
  process.exit(0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
