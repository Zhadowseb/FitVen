#!/usr/bin/env node
// Error reports: that nothing a person wrote can get into one, that switched
// off means nothing at all happens, and that they cannot hold the app up.
// Everything below is made up, and nothing is sent: fetch is a stand-in.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const KEY = `https://${"0123456789abcdef".repeat(2)}@o1.ingest.de.sentry.io/42`;
const POLICY = "2099-01-01.1";
const SECRETS = [
  "Bænkpres med Åse", "Squat", "Jonas Testesen", "jonas@example.com", "102.5", "55.6761",
  "8b1f3c52-0000-4000-8000-000000000001", "ondt i knæet",
];

const tests = [];
const test = (name, run) => tests.push([name, run]);
const tick = () => new Promise((resolve) => setImmediate(resolve));

// A phone: a disk that survives launches, timers run by hand, a fake network.
function makePhone() {
  const phone = { disk: null, writes: 0, reads: 0, requests: [], reply: () => ({ ok: true, status: 200 }) };

  phone.launch = (options = {}) => {
    phone.timers = [];
    phone.handler = null;
    phone.rejection = null;
    phone.closed = [];
    phone.touched = 0;

    global.__DEV__ = false;
    global.ErrorUtils = {
      getGlobalHandler: () => (error, isFatal) => phone.closed.push([error, isFatal]),
      setGlobalHandler: (handler) => { phone.touched += 1; phone.handler = handler; },
    };
    global.HermesInternal = {
      enablePromiseRejectionTracker: (tracker) => { phone.touched += 1; phone.rejection = tracker; },
    };
    global.fetch = async (url, request) => {
      phone.requests.push({ url, request });
      return phone.reply(url, request);
    };

    loadAppModule.stubModule("react-native", { Platform: { OS: "ios" } });
    loadAppModule.stubModule("expo-constants", { default: { expoConfig: { version: "2.18.0" } } });
    loadAppModule.stubModule("expo-file-system", {
      Paths: { cache: "cache" },
      File: class {
        get exists() { phone.reads += 1; return phone.disk !== null; }
        textSync() { return phone.disk; }
        write(text) {
          phone.writes += 1;
          if (phone.diskFails) throw new Error("disk full");
          phone.disk = text;
        }
      },
    });

    phone.service = loadAppModule("src/Services/errorReportService.js");
    phone.isOn = withFakeTimers(phone, () =>
      phone.service.startErrorReports({ policyVersion: POLICY, allowed: true, key: KEY, ...options })
    );

    return phone;
  };

  phone.run = (work) => withFakeTimers(phone, work);
  phone.settle = async () => {
    for (const timer of phone.timers.splice(0)) {
      withFakeTimers(phone, timer);
    }
    for (let i = 0; i < 60; i += 1) await tick();
  };

  return phone;
}

function withFakeTimers(phone, work) {
  const real = global.setTimeout;
  global.setTimeout = (callback) => phone.timers.push(callback);
  try {
    return work();
  } finally {
    global.setTimeout = real;
  }
}

function eventOf(request) {
  return JSON.parse(request.request.body.split("\n")[2]);
}

function assertNoSecrets(text, label) {
  for (const secret of SECRETS) {
    assert.ok(!text.includes(secret), `${label}: "${secret}" got out in ${text}`);
  }
}

const frame = (name, at = 1234) => `    at ${name} (address at /var/containers/Bundle/Application/8b1f3c52-0000-4000-8000-000000000001/FitVen.app/main.jsbundle:1:${at})`;

function errorWith({ name = "Error", message = "", frames = [frame("syncSets")], ...rest }) {
  const error = new Error(message);
  error.name = name;
  error.stack = `${name}${message ? `: ${message}` : ""}\n${frames.join("\n")}`;
  return Object.assign(error, rest);
}

const report = loadAppModule("src/Utils/errorReport.js");
const nasty = [
  errorWith({ message: 'Set sync failed: "Bænkpres med Åse" 102.5 kg for jonas@example.com' }),
  errorWith({ name: "Jonas Testesen", message: "ondt i knæet" }),
  errorWith({ message: "x", code: "Squat", details: "Key (name)=(Squat)", hint: "Jonas Testesen" }),
  errorWith({ message: "x", code: "JONAS" }),
  errorWith({ message: `line one\n${frame("Squat")}\nline three` }),
  errorWith({ message: `"Bænkpres med Åse" refused\n${frame("Squat")}` }),
  errorWith({ message: "x", frames: [frame("Jonas Testesen"), frame("Bænkpres med Åse"), "    at ondt i knæet"] }),
  errorWith({ message: "x", frames: ["Jonas Testesen", frame("syncSets")] }),
  errorWith({ message: "x", frames: ["    at save (jonas@example.com:1:2)"] }),
  Object.assign(errorWith({ message: "ondt i knæet\n    at Squat (native)" }), { message: "changed later" }),
  Object.assign(errorWith({ message: "Squat\n    at Squat (native)" }), { message: "" }),
  errorWith({ message: "x", cause: { code: "Squat", message: "Jonas Testesen" } }),
  errorWith({ message: "Cannot read property 'Squat' of undefined" }),
  "Jonas Testesen 55.6761",
  { message: "ondt i knæet", stack: "Squat", user: "jonas@example.com" },
  ["Squat"], 102.5, null, undefined,
];

test("nothing written by a person gets into a report", () => {
  for (const [index, error] of nasty.entries()) {
    const built = report.buildErrorReport(error, { kind: "Squat", platform: "Squat", version: "Squat" });
    assertNoSecrets(JSON.stringify(built), `error ${index}`);
  }
});

test("a report still says what and where", () => {
  const built = report.buildErrorReport(
    errorWith({ name: "TypeError", message: "Cannot read property 'Squat' of undefined", frames: [frame("saveSet", 77), "    at forEach (native)", "    ... skipping 3 frames", frame("async run")] }),
    { kind: "fatal", platform: "android", version: "2.18.0" }
  );

  assert.deepStrictEqual(built, {
    kind: "fatal", type: "TypeError", code: "property-of-undefined", table: null, platform: "android", version: "2.18.0",
    frames: [
      { fn: "saveSet", file: "main.jsbundle", line: 1, column: 77 },
      { fn: "forEach", file: "native" },
      { fn: "run", file: "main.jsbundle", line: 1, column: 1234 },
    ],
  });
  assert.strictEqual(report.errorCodeOf({ code: "23505" }), "23505");
  assert.strictEqual(report.errorCodeOf({ code: "PGRST116" }), "PGRST116");
  assert.strictEqual(report.errorCodeOf({ message: "wrapped", cause: { code: "23503" } }), "23503");
});

test("no signal is not an error worth sending", () => {
  assert.strictEqual(report.buildErrorReport(new TypeError("Network request failed")), null);
});

test("sync signals hold a code and a table and nothing else", () => {
  const { ROW_REFUSED, SAME_CLOUD_ROW } = report.SYNC_SIGNALS;
  const refused = report.buildSyncSignal(ROW_REFUSED, "exercise_instance", {
    error: { code: "23503", message: "Squat", details: "Jonas Testesen" }, platform: "ios", version: "2.18.0",
  });

  assert.deepStrictEqual(refused, {
    kind: "signal", type: "row-refused", code: "23503", table: "exercise_instance", frames: [], platform: "ios", version: "2.18.0",
  });
  assert.strictEqual(report.buildSyncSignal(ROW_REFUSED, "set", { error: { code: "Squat" } }).code, "other");
  assert.strictEqual(report.buildSyncSignal(ROW_REFUSED, "set", { error: { message: "Network request failed" } }), null);
  assert.strictEqual(report.buildSyncSignal(ROW_REFUSED, "set", { error: { code: "PGRST204" } }), null);
  assert.strictEqual(report.buildSyncSignal(SAME_CLOUD_ROW, "Squat"), null);
  assert.strictEqual(report.buildSyncSignal("Squat", "set"), null);
});

test("two rows on one cloud row are noticed", () => {
  const rows = [{ id: 1, cloud: 7 }, { id: 2, cloud: null }, { id: 3, cloud: null }, { id: 4, cloud: 8 }];

  assert.strictEqual(report.haveSameCloudRow(rows, "cloud"), false);
  assert.strictEqual(report.haveSameCloudRow([...rows, { id: 5, cloud: "7" }], "cloud"), true);
  assert.strictEqual(report.haveSameCloudRow([...rows, { id: 5, cloud: 9, cloud_id: 7 }], "cloud"), true);
  assert.strictEqual(report.haveSameCloudRow([...rows, { id: 5, cloud: 7, deleted_at: "2026-01-01" }], "cloud"), false);
  assert.strictEqual(report.haveSameCloudRow(null, "cloud"), false);
});

test("switched off, nothing happens at all", async () => {
  const cases = {
    "as shipped": { allowed: undefined, key: undefined },
    "policy says no": { allowed: false },
    "no key": { key: "" },
    development: { isDevelopment: true },
    "US key": { key: KEY.replace(".de.", ".us.") },
    "not Sentry": { key: `https://${"a".repeat(32)}@example.com/1` },
  };

  for (const [name, options] of Object.entries(cases)) {
    const phone = makePhone().launch(options);

    assert.strictEqual(phone.isOn, false, name);
    phone.run(() => {
      phone.service.setAcceptedPolicy(POLICY);
      phone.service.reportError(new Error("x"), "fatal");
      phone.service.reportSyncSignal("same-cloud-row", "set");
      phone.service.reportSharedCloudRows("set", [{ c: 1 }, { c: 1 }], "c");
    });
    assert.deepStrictEqual(
      [phone.touched, phone.reads, phone.writes, phone.timers.length, phone.requests.length],
      [0, 0, 0, 0, 0],
      name
    );
  }
});

test("off for as long as the privacy policy says there is no crash reporting", () => {
  const service = loadAppModule("src/Services/errorReportService.js");
  const policy = loadAppModule("src/Resources/Legal/privacyPolicy.js");
  const text = policy.PRIVACY_POLICY_SECTIONS.map((section) => section.body).join("\n");

  assert.strictEqual(
    service.ERROR_REPORTS_IN_PRIVACY_POLICY,
    !/no crash reporting/i.test(text) && /Sentry/.test(text),
    "ERROR_REPORTS_IN_PRIVACY_POLICY and the privacy policy have to change together"
  );
});

test("no key in the repo", () => {
  const root = path.resolve(__dirname, "..");
  for (const file of ["app.json", "eas.json", "package.json", "src/Services/errorReportService.js", "src/Services/errorReportProvider.js"]) {
    assert.ok(!/[0-9a-f]{32}@/.test(fs.readFileSync(path.join(root, file), "utf8")), file);
  }
});

test("nothing before the policy is accepted, and nothing left after signing out", async () => {
  const phone = makePhone().launch();

  phone.run(() => phone.handler(errorWith({ message: "x" }), false));
  await phone.settle();
  assert.strictEqual(phone.requests.length, 0);
  assert.strictEqual(phone.disk, null, "nothing is kept on the phone either");

  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    phone.service.reportError(errorWith({ message: "x" }));
    phone.service.setAcceptedPolicy(null);
  });
  await phone.settle();
  assert.strictEqual(phone.requests.length, 0);
  assert.deepStrictEqual(JSON.parse(phone.disk).queue, []);
});

test("a yes to an older policy is not a yes to this one", async () => {
  const phone = makePhone().launch();
  phone.run(() => phone.service.setAcceptedPolicy(POLICY));
  phone.launch({ policyVersion: "2099-02-02.1" });
  phone.run(() => phone.service.reportError(errorWith({ message: "x" })));
  await phone.settle();
  assert.strictEqual(phone.requests.length, 0);
});

test("a fatal error is on disk before the app closes, and sent at the next launch", async () => {
  const phone = makePhone().launch();
  const error = errorWith({ message: "Squat 102.5" });

  phone.run(() => phone.service.setAcceptedPolicy(POLICY));
  phone.run(() => phone.handler(error, true));
  assert.deepStrictEqual(phone.closed, [[error, true]], "the app's own handler still runs");
  assert.strictEqual(JSON.parse(phone.disk).queue.length, 1);
  assertNoSecrets(phone.disk, "the file on the phone");

  phone.launch();
  assert.strictEqual(phone.timers.length, 1);
  await phone.settle();
  assert.strictEqual(phone.requests.length, 1);
  assert.strictEqual(eventOf(phone.requests[0]).level, "fatal");
  assert.deepStrictEqual(JSON.parse(phone.disk).queue, []);
});

test("what leaves the phone, field by field", async () => {
  const phone = makePhone().launch();
  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    phone.rejection.onUnhandled(1, errorWith({ message: "Squat", code: "23505" }));
  });
  await phone.settle();

  const [{ url, request }] = phone.requests;
  const event = eventOf(phone.requests[0]);

  assert.strictEqual(url, "https://o1.ingest.de.sentry.io/api/42/envelope/");
  assert.strictEqual(request.credentials, "omit");
  assert.deepStrictEqual(Object.keys(event).sort(), [
    "environment", "event_id", "exception", "fingerprint", "level", "platform", "release", "sdk", "tags", "timestamp", "user",
  ]);
  assert.match(event.event_id, /^[0-9a-f]{32}$/);
  assert.deepStrictEqual(event.sdk.settings, { infer_ip: "never" });
  assert.deepStrictEqual(event.user, { ip_address: "0.0.0.0" }, "or Sentry looks up a city from the connection");
  assert.deepStrictEqual(Object.keys(request.headers).sort(), ["Content-Type", "User-Agent", "X-Sentry-Auth"]);
  assert.strictEqual(request.headers["User-Agent"], "fitven");
  assert.deepStrictEqual(event.tags, { kind: "promise", app_platform: "ios", code: "23505" });
  assert.strictEqual(event.exception.values[0].value, "23505");
  assertNoSecrets(request.body, "the request");
});

test("the same fault once a day, ten a day, and a loop costs next to nothing", async () => {
  const phone = makePhone().launch();
  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    for (let i = 0; i < 5000; i += 1) phone.service.reportError(errorWith({ message: "x" }));
  });
  await phone.settle();
  assert.strictEqual(phone.requests.length, 1);
  assert.ok(phone.writes < 5, `${phone.writes} writes`);

  phone.launch();
  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    for (let i = 0; i < 40; i += 1) phone.service.reportError(errorWith({ message: "x", frames: [frame(`place${i}`)] }));
  });
  await phone.settle();
  assert.strictEqual(phone.requests.length, 10);
});

test("a day of offline errors does not hide the crash after them", async () => {
  const phone = makePhone().launch();
  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    for (let i = 0; i < 200; i += 1) phone.service.reportError(new TypeError("Network request failed"));
    phone.handler(errorWith({ message: "x" }), true);
  });
  await phone.settle();
  assert.strictEqual(phone.requests.length, 1);
});

test("offline or down it waits, refused it is dropped, and 429 is a pause", async () => {
  for (const [reply, left] of [
    [() => { throw new TypeError("Network request failed"); }, 1],
    [() => ({ ok: false, status: 503 }), 1],
    [() => ({ ok: false, status: 400 }), 0],
    [() => ({ ok: false, status: 429 }), 1],
  ]) {
    const phone = makePhone();
    phone.reply = reply;
    phone.launch();
    phone.run(() => {
      phone.service.setAcceptedPolicy(POLICY);
      phone.service.reportError(errorWith({ message: "x" }));
    });
    await phone.settle();
    assert.strictEqual(phone.requests.length, 1, "one try, no loop");
    assert.strictEqual(JSON.parse(phone.disk).queue.length, left);
  }

  const paused = makePhone();
  paused.reply = () => ({ ok: false, status: 429 });
  paused.launch();
  paused.run(() => {
    paused.service.setAcceptedPolicy(POLICY);
    paused.service.reportError(errorWith({ message: "x" }));
  });
  await paused.settle();
  paused.launch();
  await paused.settle();
  assert.strictEqual(paused.requests.length, 1, "still paused after a new launch");
});

test("a provider that never answers holds nothing up", async () => {
  const phone = makePhone();
  phone.reply = () => new Promise(() => {});
  phone.launch();
  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    assert.strictEqual(phone.service.reportError(errorWith({ message: "x" })), undefined);
  });
  await phone.settle();
  const error = errorWith({ message: "x", frames: [frame("other")] });
  phone.run(() => phone.handler(error, true));
  assert.deepStrictEqual(phone.closed, [[error, true]]);
});

test("a full disk, a broken file and an error that throws break nothing", async () => {
  const phone = makePhone();
  phone.disk = "{not json";
  phone.launch();
  phone.diskFails = true;
  phone.run(() => {
    phone.service.setAcceptedPolicy(POLICY);
    phone.service.reportError(errorWith({ message: "x" }));
    phone.service.reportError(new Proxy({}, { get() { throw new Error("no"); } }));
  });
  await phone.settle();
  assert.strictEqual(phone.requests.length, 1);
});

(async () => {
  for (const [name, run] of tests) {
    try {
      await run();
    } catch (error) {
      console.error(`FAILED: ${name}`);
      throw error;
    }
  }
  console.log(`Error report checks passed (${tests.length}).`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
