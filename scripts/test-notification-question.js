// The phone's question about notifications: the app puts it by itself at most
// once per installation, and never after a no.
//
// PushNotificationRegistrationSync registers on login and every time the app
// becomes active, and the question itself makes the app active again: on
// Android it is an activity of its own, so the app is paused under it and
// resumed by the answer. Until this test, a no was followed by the same
// question, and once Android had stopped showing it, by a request each time.
//
// The real sync component and the real notificationService run here against a
// phone that answers as the installed expo-notifications does:
//   Android 13+  getPermissionsAsync says denied BOTH before the question has
//                ever been put (notifications are off until then) and after a
//                no; canAskAgain is true in both, and false once Android has
//                stopped asking. So the status cannot tell the two apart.
//   Android 12-  there is no question: on until switched off in the settings,
//                and asking only reads. canAskAgain follows the switch.
//   iPhone       undetermined until asked, then granted or denied for good.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");
const babel = require("@babel/core");

const root = path.resolve(__dirname, "..");
const ANNA = { id: "anna" };
const BO = { id: "bo" };
const ACTIVITY_CHANNEL = "activity";
// A runaway loop of requests is stopped here, so it fails instead of hanging.
const REQUEST_LIMIT = 12;

function createPhone({ os = "android", api = 34, answers = [] } = {}) {
  const phone = {
    os,
    api,
    answers: [...answers],
    granted: os === "android" && api < 33,
    asked: false,
    noes: 0,
    dialogs: 0,
    requests: 0,
    channels: new Map(),
    onActive: () => {},
  };
  const hasQuestion = () => os === "ios" || api >= 33;

  phone.read = () => {
    if (phone.granted) {
      return { status: "granted", granted: true, canAskAgain: true };
    }
    if (os === "ios") {
      return phone.asked
        ? { status: "denied", granted: false, canAskAgain: false, ios: { status: 1 } }
        : { status: "undetermined", granted: false, canAskAgain: true, ios: { status: 0 } };
    }
    if (api < 33) {
      return { status: "denied", granted: false, canAskAgain: false };
    }
    return { status: "denied", granted: false, canAskAgain: !phone.asked || phone.noes === 1 };
  };

  phone.request = async () => {
    phone.requests += 1;
    if (phone.requests > REQUEST_LIMIT || phone.granted || !hasQuestion()) {
      return phone.read();
    }
    const shown = os === "ios" ? !phone.asked : phone.noes < 2;
    phone.asked = true;
    if (shown) {
      phone.dialogs += 1;
      if (phone.answers.shift() === "yes") {
        phone.granted = true;
      } else {
        phone.noes += 1;
      }
    }
    // Android resumes the app whether or not anything was shown.
    if (shown || os === "android") {
      phone.onActive();
    }
    await Promise.resolve();
    return phone.read();
  };

  return phone;
}

// One launch of the app on a phone: the service and the sync loaded afresh.
function launch(phone, { user = null } = {}) {
  const calls = [];
  const appStateListeners = new Set();
  const tokenListeners = new Set();
  const auth = { user, isAuthenticated: Boolean(user), isAuthLoading: false };

  phone.onActive = () => appStateListeners.forEach((listener) => listener("active"));

  const query = {
    upsert: async () => ({ error: null }),
    select: () => ({
      eq: () => Object.assign(Promise.resolve({ data: [], error: null }), {
        maybeSingle: async () => ({ data: null, error: null }),
      }),
    }),
  };
  const appState = {
    addEventListener: (_, listener) => {
      appStateListeners.add(listener);
      return { remove: () => appStateListeners.delete(listener) };
    },
  };

  loadAppModule.stubModule("@supabase/supabase-js", {
    createClient: () => ({
      auth: {
        getSession: async () => ({ data: { session: { access_token: "t" } }, error: null }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        startAutoRefresh() {},
        stopAutoRefresh() {},
      },
      from: () => query,
      functions: {
        invoke: async (name, { body }) => {
          calls.push({ user: auth.user?.id, ...body });
          return { data: { enabled: true }, error: null };
        },
      },
    }),
    processLock: () => {},
  });
  loadAppModule.stubModule("react-native", {
    Platform: { OS: phone.os },
    AppState: appState,
    I18nManager: {},
    NativeModules: {},
  });
  loadAppModule.stubModule("@react-native-async-storage/async-storage", {
    __esModule: true,
    default: {
      getItem: async () => null,
      setItem: async () => {},
      removeItem: async () => {},
      getAllKeys: async () => [],
      multiRemove: async () => {},
    },
  });
  loadAppModule.stubModule("expo-notifications", {
    setNotificationHandler() {},
    getPermissionsAsync: async () => phone.read(),
    requestPermissionsAsync: () => phone.request(),
    getNotificationChannelAsync: async (id) => phone.channels.get(id) ?? null,
    setNotificationChannelAsync: async (id, channel) => void phone.channels.set(id, channel),
    setNotificationCategoryAsync: async () => {},
    getExpoPushTokenAsync: async ({ devicePushToken }) => ({ data: devicePushToken ?? "token-1" }),
    addPushTokenListener: (listener) => {
      tokenListeners.add(listener);
      return { remove: () => tokenListeners.delete(listener) };
    },
    AndroidImportance: { HIGH: 4 },
    IosAuthorizationStatus: { AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  });
  loadAppModule.stubModule("expo-constants", {
    __esModule: true,
    default: { expoConfig: { extra: { eas: { projectId: "p" } } } },
  });
  loadAppModule.stubModule("react-native-url-polyfill/auto", {});
  loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
  loadAppModule.stubModule("expo-secure-store", {});

  const service = loadAppModule("src/Services/notificationService.js");
  const { render } = mountSync({ auth, service, appState });

  render();

  return {
    service,
    calls,
    registered: () => calls.filter((call) => call.action === "register"),
    signIn(next) {
      Object.assign(auth, { user: next, isAuthenticated: Boolean(next) });
      render();
    },
    becomeActive: () => phone.onActive(),
    newToken: (token) => tokenListeners.forEach((listener) => listener(token)),
  };
}

// Runs the component's effects the way React does: refs last, and an effect
// runs again, after its cleanup, when what it depends on changed.
function mountSync({ auth, service, appState }) {
  const { code } = babel.transformSync(
    fs.readFileSync(path.join(root, "src/Sync/PushNotificationRegistrationSync.js"), "utf8"),
    {
      babelrc: false,
      configFile: false,
      plugins: [require.resolve("@babel/plugin-transform-modules-commonjs")],
    }
  );
  const slots = [];
  let index = 0;
  let pending = [];
  const react = {
    useRef: (current) => (slots[index] ??= { current }, slots[index++]),
    useEffect: (effect, deps) => {
      const slot = (slots[index++] ??= {});
      if (!slot.deps || deps.some((dep, at) => dep !== slot.deps[at])) {
        pending.push(() => {
          slot.cleanup?.();
          slot.cleanup = effect();
        });
      }
      slot.deps = deps;
    },
  };
  const modules = {
    react,
    "react-native": { AppState: appState },
    "../Contexts/AuthContext": { useAuth: () => auth },
    "../Services": { notificationService: service },
    // Named by a branch that is not merged yet; harmless here.
    "@localization": { subscribeToLanguage: () => () => {} },
  };
  const exported = {};

  new Function("require", "exports", code)((name) => {
    assert.ok(modules[name], `the sync imports ${name}, which this test does not know`);
    return modules[name];
  }, exported);

  return {
    render() {
      index = 0;
      pending = [];
      exported.default();
      pending.forEach((run) => run());
    },
  };
}

const settle = async () => {
  for (let turn = 0; turn < 60; turn += 1) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

const tests = [];
const test = (name, run) => tests.push([name, run]);

/* ------------------------------------------------- by itself, once -- */

test("Android 13+: login, no, the app active again: asked once", async () => {
  const phone = createPhone({ answers: ["no", "no"] });
  const app = launch(phone);
  await settle();
  assert.strictEqual(phone.dialogs, 0, "nobody is logged in, nothing is asked");

  app.signIn(ANNA);
  await settle();
  assert.strictEqual(phone.dialogs, 1);

  app.becomeActive();
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.strictEqual(phone.requests, 1, "and Android is not asked behind the scenes either");
  assert.strictEqual(app.registered().length, 0);
});

test("Android 13+: not asked again in a later launch, or after logging out and in", async () => {
  const phone = createPhone({ answers: ["no", "no"] });
  let app = launch(phone, { user: ANNA });
  await settle();
  app = launch(phone, { user: ANNA });
  await settle();
  app.signIn(null);
  await settle();
  app.signIn(ANNA);
  await settle();
  app.signIn(null);
  app.signIn(BO);
  await settle();
  assert.strictEqual(phone.dialogs, 1, "the second account on the phone is not asked either");
});

test("Android 13+: a yes registers the token", async () => {
  const phone = createPhone({ answers: ["yes"] });
  const app = launch(phone, { user: ANNA });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.ok(app.registered().length >= 1);
  const { user, expoPushToken, platform } = app.registered()[0];
  assert.deepStrictEqual([user, expoPushToken, platform], ["anna", "token-1", "android"]);
  assert.ok(phone.channels.has(ACTIVITY_CHANNEL), "with the channel its pushes arrive in");
});

test("somebody who said no before the update is not asked again", async () => {
  // What every earlier version left behind: it made the channel, then asked.
  for (const noes of [1, 2]) {
    const phone = createPhone({ answers: ["no"] });
    Object.assign(phone, { asked: true, noes });
    phone.channels.set(ACTIVITY_CHANNEL, {});
    const app = launch(phone, { user: ANNA });
    await settle();
    app.becomeActive();
    await settle();
    assert.strictEqual(phone.dialogs, 0);
    assert.strictEqual(phone.requests, 0);
  }
});

test("a phone restored from a backup is a new installation, and is asked", async () => {
  // Expo keeps "asked" in preferences a backup brings along; channels stay behind.
  const phone = createPhone({ answers: ["yes"] });
  phone.asked = true;
  assert.strictEqual(phone.read().canAskAgain, false);
  const app = launch(phone, { user: ANNA });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.ok(app.registered().length >= 1);
});

test("Android 12 and older: nothing to ask, registered while it is on", async () => {
  const phone = createPhone({ api: 32 });
  const app = launch(phone, { user: ANNA });
  await settle();
  assert.strictEqual(app.registered().length, 1);
  phone.granted = false;
  app.becomeActive();
  await settle();
  assert.strictEqual(app.registered().length, 1);
  assert.strictEqual(phone.dialogs, 0);
});

test("iPhone: asked once, also when the answer was given before the update", async () => {
  let phone = createPhone({ os: "ios", answers: ["no"] });
  let app = launch(phone, { user: ANNA });
  await settle();
  app.becomeActive();
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.strictEqual(phone.requests, 1);

  phone = createPhone({ os: "ios", answers: ["yes"] });
  app = launch(phone, { user: ANNA });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.ok(app.registered().length >= 1);
});

/* ---------------------------------------- what must work as before -- */

test("permission given later in the phone's settings registers on return", async () => {
  for (const os of ["android", "ios"]) {
    const phone = createPhone({ os, answers: ["no"] });
    const app = launch(phone, { user: ANNA });
    await settle();
    assert.strictEqual(app.registered().length, 0);
    phone.granted = true;
    app.becomeActive();
    await settle();
    assert.strictEqual(app.registered().length, 1, os);
    assert.strictEqual(phone.dialogs, 1, os);
  }
});

test("a new device token is registered", async () => {
  const phone = createPhone({ answers: ["yes"] });
  const app = launch(phone, { user: ANNA });
  await settle();
  app.newToken("token-2");
  await settle();
  assert.strictEqual(app.registered().at(-1).expoPushToken, "token-2");
});

test("logging out and in, and two accounts on one phone, register each time", async () => {
  const phone = createPhone({ answers: ["yes"] });
  const app = launch(phone, { user: ANNA });
  await settle();
  const first = app.registered().length;
  await app.service.disableCurrentPushTokenForUser({ user: ANNA });
  app.signIn(null);
  await settle();
  assert.strictEqual(app.registered().length, first, "nothing is registered while logged out");
  app.signIn(ANNA);
  await settle();
  app.signIn(BO);
  await settle();
  assert.deepStrictEqual(app.registered().slice(first).map((call) => call.user), ["anna", "bo"]);
  assert.strictEqual(phone.dialogs, 1);
});

/* ------------------------------------------ switched on by a person -- */

test("switching notifications on asks again while the phone still will", async () => {
  const phone = createPhone({ answers: ["no", "no", "yes"] });
  const app = launch(phone, { user: ANNA });
  await settle();
  assert.strictEqual(phone.dialogs, 1);

  const result = await app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "following" });
  await settle();
  assert.strictEqual(phone.dialogs, 2, "once, and the answer does not bring it back");
  assert.strictEqual(result.reason, "permission_denied", "the screen says it was not granted");

  const again = await app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "custom" });
  await settle();
  assert.strictEqual(phone.requests, 2, "Android has stopped showing it, so it is not asked");
  assert.strictEqual(again.reason, "permission_denied");
});

test("switching notifications on, and yes, registers", async () => {
  const phone = createPhone({ answers: ["no", "yes"] });
  const app = launch(phone, { user: ANNA });
  await settle();
  const result = await app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "following" });
  await settle();
  assert.ok(!result.skipped);
  assert.ok(app.registered().length >= 1);
});

test("switching on while the question is up does not put a second one", async () => {
  const phone = createPhone({ answers: ["no", "no"] });
  const app = launch(phone, { user: ANNA });
  await app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "following" });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
});

test("switching notifications off never asks", async () => {
  const phone = createPhone({ answers: ["no", "no"] });
  const app = launch(phone, { user: ANNA });
  await settle();
  await app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "none" });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
});

(async () => {
  console.info = () => {};
  console.warn = () => {};
  let failed = 0;

  for (const [name, run] of tests) {
    try {
      await run();
    } catch (error) {
      failed += 1;
      console.error(`FAILED: ${name}\n  ${error.message}`);
    }
  }

  if (failed) {
    console.error(`${failed} of ${tests.length} failed.`);
    process.exit(1);
  }

  console.log(`Notification question: ${tests.length} checks passed.`);
})();
