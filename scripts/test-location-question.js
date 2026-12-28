// When the phone's question about location comes by itself for a strength workout: at the
// start, the first time, and never again. After a no it used to come once more at the
// finish, and on Android the second no is for good - then a walk cannot ask either.
//
// The real workout and centre services, on a pretend phone with Android's rules: a no can
// be asked about once more, a second one cannot. The app is started again for each case.
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");

process.env.EXPO_PUBLIC_SUPABASE_URL ??= "https://example.invalid";
process.env.EXPO_PUBLIC_SUPABASE_KEY ??= "test";
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ??= "test";

const wait = () => new Promise((resolve) => setTimeout(resolve, 10));

function phoneWith({ answers = [], status = "undetermined", refusals = 0, fix = true } = {}) {
  const phone = { asked: 0, reads: 0, status, refusals };
  const permission = () => ({
    status: phone.status,
    granted: phone.status === "granted",
    canAskAgain: phone.status !== "denied" || phone.refusals < 2,
  });

  phone.location = {
    __esModule: true,
    Accuracy: { Balanced: 3 },
    getForegroundPermissionsAsync: async () => permission(),
    requestForegroundPermissionsAsync: async () => {
      phone.asked += 1;
      phone.status = answers.shift() ? "granted" : "denied";
      if (phone.status === "denied") phone.refusals += 1;
      return permission();
    },
    hasServicesEnabledAsync: async () => true,
    getCurrentPositionAsync: async () => {
      phone.reads += 1;
      return fix ? { coords: { latitude: 55, longitude: 10, accuracy: 20 } } : null;
    },
    getLastKnownPositionAsync: async () => null,
  };
  return phone;
}

/** The app on that phone. The database knows a strength workout without a centre. */
function appOn(phone, { type = "Resistance" } = {}) {
  const inert = { __esModule: true, default: {} };
  const db = {
    getFirstAsync: async () => ({ workout_id: 1, workout_type: type, gym_id: null, done: 1 }),
    getAllAsync: async () => [],
    runAsync: async () => ({ changes: 1 }),
    execAsync: async () => {},
    isInTransactionAsync: async () => false,
  };

  loadAppModule.stubModule("expo-location", phone.location);
  loadAppModule.stubModule("react-native", {
    __esModule: true,
    Platform: { OS: "android", select: (one) => one.android ?? one.default },
    AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
    NativeModules: {},
  });
  loadAppModule.stubModule("@react-native-async-storage/async-storage", {
    __esModule: true,
    default: { getItem: async () => null, setItem: async () => {}, removeItem: async () => {}, getAllKeys: async () => [], multiRemove: async () => {} },
  });
  loadAppModule.stubModule("@supabase/supabase-js", {
    createClient: () => ({
      auth: {
        getUser: async () => ({ data: { user: null } }),
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
        startAutoRefresh() {},
        stopAutoRefresh() {},
      },
      rpc: async () => ({ data: [], error: null }),
    }),
  });
  for (const name of ["react-native-url-polyfill/auto", "expo-sqlite/localStorage/install", "expo-secure-store", "expo-sqlite", "expo-constants", "expo-notifications"]) {
    loadAppModule.stubModule(name, inert);
  }

  const gymService = loadAppModule("src/Services/gymService.js");

  return {
    gymService,
    start: () => gymService.matchWorkoutToGym(db, 1, { requestPermission: true, onlyFirstTime: true }),
    finish: () => gymService.finishWorkoutGymSyncBestEffort(db, 1),
  };
}

async function counts(phone, steps, options) {
  const app = appOn(phone, options);
  const seen = [];

  for (const step of steps) {
    await app[step]();
    await wait();
    seen.push(phone.asked);
  }
  return seen;
}

async function run() {
  // A no at the start: not again at the finish, nor at the next workout.
  let phone = phoneWith({ answers: [false, false, false] });
  assert.deepEqual(await counts(phone, ["start", "finish", "start", "finish"]), [1, 1, 1, 1]);
  assert.equal(phone.reads, 0);
  // So a walk, where the person asks for it, still can.
  assert.equal((await phone.location.getForegroundPermissionsAsync()).canAskAgain, true);

  // A no from an earlier version stands.
  phone = phoneWith({ status: "denied", refusals: 1, answers: [true] });
  assert.deepEqual(await counts(phone, ["start", "finish"]), [0, 0]);

  // Never asked, and the workout is finished without having been started here.
  phone = phoneWith({ answers: [true] });
  assert.deepEqual(await counts(phone, ["finish"]), [0]);
  assert.equal(phone.reads, 0);

  // A yes: read at the start.
  phone = phoneWith({ answers: [true] });
  assert.deepEqual(await counts(phone, ["start"]), [1]);
  assert.equal(phone.reads, 1);

  // Allowed already: no question, and the finish reads as it always did.
  phone = phoneWith({ status: "granted", fix: false });
  assert.deepEqual(await counts(phone, ["start", "finish"]), [0, 0]);
  assert.equal(phone.reads, 2);

  // A walk has its own question.
  phone = phoneWith({ answers: [true] });
  assert.deepEqual(await counts(phone, ["start", "finish"], { type: "Walk" }), [0, 0]);

  // Opening a page that asks for itself is as it was: it may ask about a no.
  phone = phoneWith({ status: "denied", refusals: 1, answers: [true] });
  await appOn(phone).gymService.getCurrentPosition();
  assert.equal(phone.asked, 1);

  // The start of a workout asks that way.
  const source = require("node:fs").readFileSync(require("node:path").join(__dirname, "../src/Services/workoutService.js"), "utf8");

  assert.equal(source.split("matchWorkoutToGym(").length, 2);
  assert.match(source, /matchWorkoutToGym\(db, workoutId, \{\s*requestPermission: true,\s*onlyFirstTime: true,\s*\}\)/);
}

run()
  .then(() => {
    console.log("Location: asked once by itself, at the first workout's start, and never at the finish.");
    process.exit(0);
  })
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
