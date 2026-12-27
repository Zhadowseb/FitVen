// The phone's question about notifications: the app puts it by itself at most once per
// installation, when there is a reason to - the first follow, the first strength workout
// (test-notification-at-workout.js), or at login for somebody who already follows people -
// and never after a no.
//
// PushNotificationRegistrationSync registers on login and every time the app becomes
// active, and the question itself makes the app active again: on Android it is an activity
// of its own, so the app is paused under it and resumed by the answer. A no was once
// followed by the same question that way.
//
// The real sync component, the real notificationService and the pages' own follow
// functions run here against a phone that answers as the installed expo-notifications does
// (lib/notificationPhone.js).

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");
const babel = require("@babel/core");
const { createPhone, notificationsOn } = require("./lib/notificationPhone");

const root = path.resolve(__dirname, "..");
const ANNA = { id: "anna" };
const BO = { id: "bo" };
const ACTIVITY_CHANNEL = "activity";
// One launch of the app on a phone: the service and the sync loaded afresh. `follows` is
// how many people the account follows, or an error for no network.
function launch(phone, { user = null, follows = 0 } = {}) {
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
        getSession: async () => ({ data: { session: { access_token: "t", user: auth.user } }, error: null }),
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
  loadAppModule.stubModule("expo-notifications", notificationsOn(phone, {
    addPushTokenListener: (listener) => {
      tokenListeners.add(listener);
      return { remove: () => tokenListeners.delete(listener) };
    },
  }));
  loadAppModule.stubModule("expo-constants", {
    __esModule: true,
    default: { expoConfig: { extra: { eas: { projectId: "p" } } } },
  });
  loadAppModule.stubModule("react-native-url-polyfill/auto", {});
  loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
  loadAppModule.stubModule("expo-secure-store", {});

  const service = loadAppModule("src/Services/notificationService.js");
  let followReads = 0;
  const social = {
    getFollowCounts: async () => {
      followReads += 1;
      if (follows instanceof Error) {
        throw follows;
      }
      return { followers: 9, following: follows };
    },
  };
  const { render } = mountSync({ auth, service, social, appState });

  render();

  return {
    service,
    calls,
    followReads: () => followReads,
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
function mountSync({ auth, service, social, appState }) {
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
    "../Services": { notificationService: service, socialService: social },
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

// The follow of each page, as it is written there, with everything around it pretended.
function followOf(page, { service, followUser }) {
  const [file, from, until, names] = {
    profile: ["PublicProfilePage", "async (shouldFollow) => {", "\n    },\n    [isFollowBusy", "shouldFollow"],
    people: ["SocialUserListPage", "async (profile) => {", "\n  };\n", "profile"],
  }[page];
  const source = fs
    .readFileSync(path.join(root, `src/Pages/${file}/${file}.js`), "utf8")
    .replace(/\r\n/g, "\n");
  const start = source.indexOf(from, page === "people" ? source.indexOf("const handleToggleFollow") : 0);
  const end = source.indexOf(until, start);

  assert.ok(start > 0 && end > start, `${file} no longer has the follow where this test looks`);

  const seen = { errors: [], busy: [] };
  const state = {
    socialService: { followUser, unfollowUser: async () => {} },
    notificationService: service,
    viewerId: "anna",
    user: ANNA,
    profile: { id: "bo", isFollowing: false },
    isFollowBusy: false,
    isPreview: false,
    busyUserId: null,
    t: (key) => key,
    console: { error() {} },
    setProfile() {},
    setResults() {},
    setIsFollowBusy: (busy) => seen.busy.push(busy),
    setBusyUserId: (busy) => seen.busy.push(Boolean(busy)),
    setFollowError: (text) => text && seen.errors.push(text),
    setErrorMessage: (text) => text && seen.errors.push(text),
  };
  const outside = Object.keys(state).filter((name) => name !== names);
  const body = `${source.slice(start, end)}\n}`;
  const run = new Function(...outside, `return ${body}`)(...outside.map((name) => state[name]));

  return {
    seen,
    follow: () => run(page === "people" ? state.profile : true),
    unfollow: () => run(page === "people" ? { id: "bo", isFollowing: true } : false),
  };
}

/* ------------------------------------------------------------ at login -- */

test("login, and the app active again: nobody who follows nobody is asked", async () => {
  for (const os of ["android", "ios"]) {
    const phone = createPhone({ os, answers: ["no"] });
    const app = launch(phone);
    await settle();
    app.signIn(ANNA);
    await settle();
    app.becomeActive();
    app.newToken("token-2");
    await settle();
    assert.strictEqual(phone.requests, 0, os);
    assert.ok(!phone.channels.has(ACTIVITY_CHANNEL), "and nothing says it has been");
    assert.strictEqual(app.registered().length, 0);
  }
});

test("somebody who already follows people is asked at login on a phone never asked", async () => {
  for (const os of ["android", "ios"]) {
    const phone = createPhone({ os, answers: ["yes"] });
    const app = launch(phone, { user: ANNA, follows: 1 });
    await settle();
    app.becomeActive();
    await settle();
    assert.strictEqual(phone.dialogs, 1, os);
    assert.ok(app.registered().length >= 1, os);
  }
});

test("an answered phone does not even look up who is followed", async () => {
  const phone = createPhone({ answers: ["no"] });
  launch(phone, { user: ANNA, follows: 3 });
  await settle();
  const app = launch(phone, { user: ANNA, follows: 3 });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.strictEqual(app.followReads(), 0);
});

test("no network at login: not asked, and asked at the next start", async () => {
  const phone = createPhone({ answers: ["yes"] });
  launch(phone, { user: ANNA, follows: new Error("offline") });
  await settle();
  assert.strictEqual(phone.requests, 0);
  launch(phone, { user: ANNA, follows: 2 });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
});

/* ----------------------------------------------------- the first follow -- */

for (const page of ["profile", "people"]) {
  test(`${page}: the first follow asks once, after it has succeeded, and the second does not`, async () => {
    for (const os of ["android", "ios"]) {
      const phone = createPhone({ os, answers: ["no", "no"] });
      const app = launch(phone, { user: ANNA });
      await settle();
      const steps = [];
      const { follow, seen } = followOf(page, {
        service: app.service,
        followUser: async () => {
          await settle();
          assert.strictEqual(phone.requests, steps.length, "not before the follow is saved");
          steps.push("followed");
        },
      });

      await follow();
      await settle();
      assert.strictEqual(phone.dialogs, 1, os);
      await app.service.askForNotificationsOnce();
      const again = followOf(page, { service: app.service, followUser: async () => {} });
      await again.follow();
      await settle();
      assert.strictEqual(phone.requests, 1, `${os}: a no is a no`);
      assert.deepStrictEqual([seen.errors, again.seen.errors], [[], []]);
    }
  });

  test(`${page}: a question that is never answered, or fails, leaves the follow alone`, async () => {
    for (const break_ of [
      (phone) => (phone.answers = ["never"]),
      (phone) => (phone.request = async () => { throw new Error("no activity"); }),
      (phone) => (phone.read = () => { throw new Error("no answer"); }),
    ]) {
      const phone = createPhone({ os: "ios" });
      const app = launch(phone, { user: ANNA });
      await settle();
      break_(phone);
      const { follow, seen } = followOf(page, { service: app.service, followUser: async () => {} });

      await Promise.race([
        follow(),
        settle().then(() => assert.fail("the follow waits for the answer")),
      ]);
      await settle();
      assert.deepStrictEqual(seen, { errors: [], busy: [true, false] });
    }
  });

  test(`${page}: a follow that fails, and an unfollow, do not ask`, async () => {
    const phone = createPhone({ answers: ["yes"] });
    const app = launch(phone, { user: ANNA });
    await settle();
    const { follow, unfollow, seen } = followOf(page, {
      service: app.service,
      followUser: async () => { throw new Error("offline"); },
    });
    await follow();
    await unfollow();
    await settle();
    assert.strictEqual(phone.requests, 0);
    assert.strictEqual(seen.errors.length, 1);
  });
}

test("a yes registers the phone, and a push that fails to register does not matter", async () => {
  for (const os of ["android", "ios"]) {
    const phone = createPhone({ os, answers: ["yes"] });
    const app = launch(phone, { user: ANNA });
    await settle();
    assert.strictEqual(await app.service.askForNotificationsOnce(), true);
    await settle();
    const { user, expoPushToken, platform } = app.registered()[0];
    assert.deepStrictEqual([user, expoPushToken, platform], ["anna", "token-1", os]);
    assert.ok(os === "ios" || phone.channels.has(ACTIVITY_CHANNEL), "with the channel its pushes arrive in");
  }
});

test("two reasons at the same time are one question with one answer", async () => {
  const phone = createPhone({ answers: ["yes", "yes"] });
  const app = launch(phone, { user: ANNA, follows: 1 });
  const answers = await Promise.all([
    app.service.askForNotificationsOnce(),
    app.service.askForNotificationsOnce(),
    app.service.askForNotificationsAgain(),
  ]);
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.strictEqual(phone.requests, 1);
  assert.deepStrictEqual(answers, [true, true, { granted: true, mustOpenSettings: false }]);
});

test("asked in the very same moment, by the app and by the person, is one question too", async () => {
  for (const os of ["android", "ios"]) {
    for (const first of ["askForNotificationsOnce", "askForNotificationsAgain"]) {
      // The phone may take longer to answer the second one.
      for (const late of [0, 1, 3]) {
        const phone = createPhone({ os, answers: ["yes", "yes"] });
        const { service } = launch(phone, { user: ANNA });
        await settle();
        const one = service[first]();
        for (let turn = 0; turn < late; turn += 1) await null;
        const [, two] = await Promise.all([one, service.askForNotificationsAgain()]);
        assert.strictEqual(phone.requests, 1, `${os} ${first} ${late}`);
        assert.deepStrictEqual(two, { granted: true, mustOpenSettings: false }, `${os} ${first} ${late}`);
      }
    }
  }
});

test("Android 13+: not asked again in a later launch, or for another account", async () => {
  const phone = createPhone({ answers: ["no", "no"] });
  let app = launch(phone, { user: ANNA });
  await app.service.askForNotificationsOnce();
  app = launch(phone, { user: ANNA, follows: 4 });
  await settle();
  app.signIn(null);
  await settle();
  app.signIn(BO);
  await settle();
  await app.service.askForNotificationsOnce();
  assert.strictEqual(phone.dialogs, 1);
});

test("somebody who said no before the update is not asked again", async () => {
  // What every earlier version left behind: it made the channel, then asked.
  for (const noes of [1, 2]) {
    const phone = createPhone({ answers: ["no"] });
    Object.assign(phone, { asked: true, noes });
    phone.channels.set(ACTIVITY_CHANNEL, {});
    const app = launch(phone, { user: ANNA, follows: 1 });
    await settle();
    await app.service.askForNotificationsOnce();
    assert.strictEqual(phone.requests, 0);
  }
});

test("a phone restored from a backup is a new installation, and is asked", async () => {
  // Expo keeps "asked" in preferences a backup brings along; channels stay behind.
  const phone = createPhone({ answers: ["yes"] });
  phone.asked = true;
  assert.strictEqual(phone.read().canAskAgain, false);
  const app = launch(phone, { user: ANNA, follows: 1 });
  await settle();
  assert.strictEqual(phone.dialogs, 1);
  assert.ok(app.registered().length >= 1);
});

test("Android 12 and older: nothing to ask, registered at login while it is on", async () => {
  const phone = createPhone({ api: 32 });
  const app = launch(phone, { user: ANNA, follows: 1 });
  await settle();
  assert.strictEqual(app.registered().length, 1);
  phone.granted = false;
  app.becomeActive();
  await app.service.askForNotificationsOnce();
  await settle();
  assert.strictEqual(app.registered().length, 1);
  assert.strictEqual(phone.dialogs, 0);
});

test("the web is never asked", async () => {
  const phone = createPhone({ os: "web", answers: ["yes"] });
  const app = launch(phone, { user: ANNA, follows: 1 });
  await settle();
  assert.strictEqual(await app.service.askForNotificationsOnce(), false);
  assert.strictEqual((await app.service.askForNotificationsAgain()).granted, false);
  assert.strictEqual(phone.requests, 0);
});

/* ---------------------------------------- what must work as before -- */

test("permission given in the phone's settings registers on return", async () => {
  for (const os of ["android", "ios"]) {
    const phone = createPhone({ os });
    const app = launch(phone, { user: ANNA });
    await settle();
    assert.strictEqual(app.registered().length, 0);
    phone.granted = true;
    app.becomeActive();
    await settle();
    assert.strictEqual(app.registered().length, 1, os);
    assert.strictEqual(phone.requests, 0, os);
  }
});

test("a new device token is registered", async () => {
  const phone = createPhone();
  phone.granted = true;
  const app = launch(phone, { user: ANNA });
  await settle();
  app.newToken("token-2");
  await settle();
  assert.strictEqual(app.registered().at(-1).expoPushToken, "token-2");
});

test("logging out and in, and two accounts on one phone, register each time", async () => {
  const phone = createPhone();
  phone.granted = true;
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
  assert.strictEqual(phone.requests, 0);
});

/* ------------------------------------------ switched on by a person -- */

// Choosing another option goes through setWorkoutStartNotificationMode; the chosen one
// tapped again, likes and cheers through turnOnNotificationsHere.
const switches = {
  "another option": (app) => app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "custom" }),
  "the chosen option, likes or cheers": (app) => app.service.turnOnNotificationsHere({ user: ANNA }),
};

for (const [name, switchOn] of Object.entries(switches)) {
  test(`${name}: somebody never asked is asked, and a yes registers`, async () => {
    for (const os of ["android", "ios"]) {
      const phone = createPhone({ os, answers: ["yes"] });
      const app = launch(phone, { user: ANNA });
      await settle();
      const result = await switchOn(app);
      await settle();
      assert.strictEqual(phone.dialogs, 1, os);
      assert.ok(!result.skipped, os);
      assert.ok(app.registered().length >= 1, os);
    }
  });

  test(`${name}: Android asks again after a no, and then it is the phone's settings`, async () => {
    const phone = createPhone({ answers: ["no", "no", "yes"] });
    const app = launch(phone, { user: ANNA });
    await app.service.askForNotificationsOnce();
    const second = await switchOn(app);
    await settle();
    assert.strictEqual(phone.dialogs, 2);
    assert.deepStrictEqual([second.reason, second.mustOpenSettings], ["permission_denied", false]);
    const third = await switchOn(app);
    assert.strictEqual(phone.requests, 2, "Android has stopped showing it, so it is not asked");
    assert.deepStrictEqual([third.reason, third.mustOpenSettings], ["permission_denied", true]);
  });

  test(`${name}: an iPhone that has said no, and an older Android with it off, lead to the settings`, async () => {
    for (const phone of [createPhone({ os: "ios", answers: ["no"] }), createPhone({ api: 32 })]) {
      const app = launch(phone, { user: ANNA });
      await app.service.askForNotificationsOnce();
      phone.granted = false;
      const result = await switchOn(app);
      assert.deepStrictEqual([result.reason, result.mustOpenSettings], ["permission_denied", true], phone.os);
    }
  });
}

test("switching notifications off never asks", async () => {
  const phone = createPhone({ answers: ["no"] });
  const app = launch(phone, { user: ANNA });
  await app.service.setWorkoutStartNotificationMode({ user: ANNA, mode: "none" });
  await settle();
  assert.strictEqual(phone.requests, 0);
});

test("the settings page: every way of switching on goes through the phone", () => {
  const page = fs
    .readFileSync(path.join(root, "src/Pages/NotificationSettingsPage/NotificationSettingsPage.js"), "utf8")
    .replace(/\r\n/g, "\n");
  const part = (from, to) => {
    const start = page.indexOf(from);
    assert.ok(start > 0, from);
    return page.slice(start, page.indexOf(to, start));
  };
  const followUp = /followUpOnPhone\(await notificationService\.turnOnNotificationsHere\(\{ user \}\)\)/;

  assert.match(part("const togglePostLikes", "\n  };"), followUp);
  assert.match(part("const toggleCheers", "\n  };"), followUp);
  assert.match(part("if (mode === selectedMode) {", "\n    }\n"), followUp);
  assert.match(part("const toggleLockScreen", "\n  };"), /askForNotificationsAgain\(\)/);
  assert.match(part("const followUpOnPhone", "\n  };"), /if \(mustOpenSettings\) \{\s+Linking\.openSettings\(\)/);
  assert.match(page, /value=\{lockScreenEnabled === true && lockScreenVisible\}/);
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
