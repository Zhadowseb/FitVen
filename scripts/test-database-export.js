#!/usr/bin/env node
// The test builds' "save this phone's training data": it is off in a store
// build, the raw copy is taken before anything opens a database and is never
// replaced, and what comes out is byte for byte what was on the phone.
//
// expo-file-system is a stand-in on a temporary folder; the databases are real
// SQLite files, and everything in them is made up.

const assert = require("assert");
const { execFileSync } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { pathToFileURL, fileURLToPath } = require("url");
const { DatabaseSync } = require("node:sqlite");
const load = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const FLAG = "EXPO_PUBLIC_TEST_BUILD";

console.warn = () => {};

// ---- the phone's disk --------------------------------------------------------

const work = fs.mkdtempSync(path.join(os.tmpdir(), "fitven-export-"));
let phone = null;
let fail = {};
let touched = 0;

class Entry {
  constructor(...parts) {
    touched += 1;
    this.uri = parts.map((part) => (part.uri ?? part).replace(/\/+$/, "")).join("/");
  }
  get path() { return fileURLToPath(this.uri); }
  delete() { fs.rmSync(this.path, { recursive: true }); }
  rename(name) {
    const target = path.join(path.dirname(this.path), name);
    assert.ok(!fs.existsSync(target), "a rename never replaces anything");
    fs.renameSync(this.path, target);
  }
}
class Directory extends Entry {
  get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isDirectory(); }
  create() { fs.mkdirSync(this.path); }
  list() {
    // Android ends every uri with a slash, a file's too.
    return fs.readdirSync(this.path).map((name) => ({ uri: `${this.uri}/${name}/` }));
  }
  createFile(name) {
    const file = new File(this, name);
    fs.writeFileSync(file.path, "");
    return file;
  }
}
class File extends Entry {
  get exists() { return fs.existsSync(this.path) && fs.statSync(this.path).isFile(); }
  get size() { return fs.statSync(this.path).size; }
  get md5() { return crypto.createHash("md5").update(fs.readFileSync(this.path)).digest("hex"); }
  copy(target) {
    if (fail.copy && target.path.includes(fail.copy)) throw new Error("No space left on device");
    assert.ok(!fs.existsSync(target.path), "a copy never replaces anything");
    fs.copyFileSync(this.path, target.path);
  }
  write(bytes) { fs.writeFileSync(this.path, fail.write ? bytes.slice(0, bytes.length / 2) : bytes); }
  async bytes() { return new Uint8Array(fs.readFileSync(this.path)); }
}

const inPhone = (...parts) => path.join(phone, ...parts);
const shared = [];
const opened = [];
let platform = "android";
let picked = null;

/** The app starts: every module is new, the disk is what it was. */
function startApp({ enabled = true } = {}) {
  if (enabled) process.env[FLAG] = "1";
  else delete process.env[FLAG];

  Directory.pickDirectoryAsync = async () => {
    if (!picked) throw new Error("The file picker was cancelled by the user");
    return new Directory(pathToFileURL(picked).href);
  };
  load.stubModule("expo-file-system", {
    Directory,
    File,
    Paths: {
      get document() { return new Directory(pathToFileURL(inPhone("files")).href); },
      get cache() { return new Directory(pathToFileURL(inPhone("cache")).href); },
    },
  });
  load.stubModule("expo-sharing", {
    isAvailableAsync: async () => true,
    shareAsync: async (uri) => { shared.push(fileURLToPath(uri)); },
  });
  load.stubModule("expo-sqlite", {
    openDatabaseAsync: async (name, options, directory) => {
      const file = path.join(process.platform === "win32" ? directory.replace(/^\//, "") : directory, name);
      assert.ok(file.startsWith(inPhone("cache")), "only a copy is opened");
      opened.push(name);
      const sqlite = new DatabaseSync(file);
      return {
        getAllAsync: async (sql) => sqlite.prepare(sql).all(),
        closeAsync: async () => sqlite.close(),
      };
    },
  });
  load.stubModule("react-native", { Platform: { get OS() { return platform; } }, I18nManager: {}, NativeModules: {} });
  load.stubModule("@react-native-async-storage/async-storage", { __esModule: true, default: {} });

  return load("src/Services/databaseExportService.js");
}

const USER_DB = "datab-user-00000000-0000-4000-8000-000000000001.db";
const OTHER_DB = "datab-user-00000000-0000-4000-8000-000000000002.db";
const values = (file) => {
  const db = new DatabaseSync(file);
  const found = db.prepare("SELECT value FROM Made_Up ORDER BY rowid").all().map((row) => row.value);
  db.close();
  return found;
};

/** A database as a force-stopped app leaves it: the last rows are only in the -wal. */
function forceStopped(target, rows) {
  const source = path.join(fs.mkdtempSync(path.join(work, "source-")), "a.db");
  const db = new DatabaseSync(source);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0; CREATE TABLE Made_Up (value TEXT)");
  db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
  rows.forEach((value) => db.prepare("INSERT INTO Made_Up VALUES (?)").run(value));
  for (const suffix of ["", "-wal", "-shm"]) fs.copyFileSync(source + suffix, target + suffix);
  db.close();
  assert.ok(fs.statSync(`${target}-wal`).size > 0, "the rows are only in the -wal");
}

function newPhone({ empty = false } = {}) {
  phone = fs.mkdtempSync(path.join(work, "phone-"));
  fail = {};
  picked = null;
  platform = "android";
  fs.mkdirSync(inPhone("files"));
  fs.mkdirSync(inPhone("cache"));

  if (!empty) {
    fs.mkdirSync(inPhone("files", "SQLite"));
    forceStopped(inPhone("files", "SQLite", USER_DB), ["one", "only in the wal"]);
    forceStopped(inPhone("files", "SQLite", OTHER_DB), ["someone else"]);
    forceStopped(inPhone("files", "SQLite", "datab-anon.db"), ["signed out"]);
    forceStopped(inPhone("files", "SQLite", "datab.db"), ["old shared"]);
    // What must never come along.
    fs.writeFileSync(inPhone("files", "SQLite", "ExpoSQLiteStorage"), "a made-up session");
    fs.writeFileSync(inPhone("files", "SQLite", "RKStorage"), "a made-up session");
    fs.writeFileSync(inPhone("files", "SQLite", "datab-session.db"), "a made-up session");
  }
}

function snapshot(folder) {
  return Object.fromEntries(
    fs.readdirSync(folder).sort().map((name) => [name, fs.readFileSync(path.join(folder, name)).toString("base64")])
  );
}
const databases = () => snapshot(inPhone("files", "SQLite"));
const ours = () => Object.fromEntries(Object.entries(databases()).filter(([name]) => /^datab(-anon|-user-.*)?\.db/.test(name)));
const firstCopy = () => {
  const { "first-copy.json": manifest, ...files } = snapshot(inPhone("files", "database-first-copy"));
  assert.ok(manifest, "the copy says what it holds");
  return files;
};

/** Reads a zip by the list at its end, the way an unzip program does. */
function unzip(file) {
  const zip = fs.readFileSync(file);
  const end = zip.length - 22;
  assert.strictEqual(zip.readUInt32LE(end), 0x06054b50, "the zip ends as a zip");
  const { crc32 } = load("src/Utils/databaseExport.js");
  const files = {};
  let at = zip.readUInt32LE(end + 16);

  for (let index = 0; index < zip.readUInt16LE(end + 10); index += 1) {
    assert.strictEqual(zip.readUInt32LE(at), 0x02014b50);
    const size = zip.readUInt32LE(at + 24);
    const nameLength = zip.readUInt16LE(at + 28);
    const name = zip.toString("latin1", at + 46, at + 46 + nameLength);
    const local = zip.readUInt32LE(at + 42);
    assert.strictEqual(zip.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + zip.readUInt16LE(local + 26);
    const bytes = zip.subarray(start, start + size);
    assert.strictEqual(crc32(bytes), zip.readUInt32LE(at + 16), `${name} is whole`);
    files[name] = Buffer.from(bytes);
    at += 46 + nameLength;
  }

  assert.strictEqual(at, end, "the list ends where the zip says");
  return files;
}
const under = (files, folder) =>
  Object.fromEntries(
    Object.entries(files)
      .filter(([name]) => name.startsWith(`${folder}/`) && !name.endsWith("first-copy.json"))
      .map(([name, bytes]) => [name.slice(folder.length + 1), bytes.toString("base64")])
  );

/** What the fixed build does on its way in: opens the database and writes to it. */
function openAndWrite(name, value) {
  const db = new DatabaseSync(inPhone("files", "SQLite", name));
  db.prepare("INSERT INTO Made_Up VALUES (?)").run(value);
  db.close();
}

// ---- the cases ---------------------------------------------------------------

const cases = {
  "a store build has no export and does not look at the disk": async () => {
    newPhone();
    const before = databases();

    for (const value of [undefined, "", "0", "true"]) {
      const service = startApp({ enabled: false });
      if (value !== undefined) process.env[FLAG] = value;
      touched = 0;
      assert.deepStrictEqual(service.prepareDatabaseExport(), { showExport: false, isExported: false, firstCopy: null });
      assert.strictEqual(touched, 0, "nothing was looked at");
    }

    assert.deepStrictEqual(fs.readdirSync(inPhone("files")), ["SQLite"]);
    assert.deepStrictEqual(databases(), before);
  },

  "only the internal-test profile switches it on": () => {
    const { build } = JSON.parse(read("eas.json"));
    const withFlag = Object.keys(build).filter((name) => JSON.stringify(build[name]).includes(FLAG));

    assert.deepStrictEqual(withFlag, ["internal-test"]);
    // A store build, so the phone takes it as an update of the installed app: an
    // APK signed with another key would make the person uninstall it first.
    assert.strictEqual(build["internal-test"].distribution, "store");
    assert.strictEqual(build["internal-test"].android.buildType, "app-bundle");
    assert.ok(!build.production.extends, "production takes nothing over");
    assert.ok(read("scripts/release-android.js").includes('"--profile", "production"'));
    assert.ok(!read("app.json").includes(FLAG));

    const mentions = execFileSync("git", ["grep", "-l", FLAG, "--", ".env*", "*.js", "*.json", "*.yml", "*.toml"], { cwd: root, encoding: "utf8" })
      .trim().split("\n").filter((file) => !file.startsWith("scripts/test-"));
    assert.deepStrictEqual(mentions.filter((file) => !["eas.json", "src/Utils/databaseExport.js"].includes(file)), []);
    // Expo only replaces the name when it is written out like this.
    assert.ok(read("src/Utils/databaseExport.js").includes(`process.env.${FLAG} === "1"`));
  },

  "the app asks before it mounts a database, and mounts none while the screen is there": () => {
    const app = read("App.js");
    const body = app.slice(app.indexOf("function UserScopedDatabaseApp"));
    const ask = body.indexOf("prepareDatabaseExport()");
    const screen = body.indexOf("<DatabaseExportScreen");
    const wait = body.indexOf("<RestoringSession");
    const provider = body.indexOf("<SQLiteProvider");

    assert.ok(ask > 0 && ask < screen && screen < wait && wait < provider);

    // The two early returns, tried with every combination of the flags: while
    // the export is shown, one of them is always taken before the provider.
    const conditions = [...body.slice(ask, provider).matchAll(/\n  if \(([^\n]+)\) \{\n    return </g)].map((match) => match[1]);
    const flags = ["isExportShown", "isAuthLoading", "isThemeLoading", "isLanguageLoading"];
    const reachesProvider = new Function(...flags, `return !(${conditions.map((text) => `(${text})`).join(" || ")});`);

    assert.strictEqual(conditions.length, 2);
    for (let bits = 0; bits < 16; bits += 1) {
      const values = flags.map((_, index) => Boolean(bits & (1 << index)));
      assert.strictEqual(reachesProvider(...values), bits === 0, `a database is mounted with ${flags.filter((_, index) => values[index])}`);
    }
    assert.ok(!/isAuthLoading|isAuthenticated/.test(body.slice(body.indexOf("if (isExportShown &&"), screen)), "no login needed");
    for (const page of ["src/Pages/LoginPage/LoginPage.js", "src/Pages/ProfilePage/ProfilePage.js"]) {
      assert.ok(read(page).includes("<DatabaseExportCard db={db}"), page);
    }
  },

  "the first copy is the raw files, companions included, and nothing else": () => {
    newPhone();
    const before = databases();
    assert.deepStrictEqual(startApp().prepareDatabaseExport(), { showExport: true, isExported: false, firstCopy: "saved" });
    assert.deepStrictEqual(firstCopy(), ours());
    assert.deepStrictEqual(databases(), before, "the databases themselves were not touched");
    assert.deepStrictEqual(values(inPhone("files", "database-first-copy", USER_DB)), ["one", "only in the wal"]);
  },

  "the first copy is never replaced, and the screen stays until the file is saved": () => {
    newPhone();
    const raw = ours();
    let service = startApp();
    service.prepareDatabaseExport();
    service.leaveDatabaseExport({ exported: false });
    openAndWrite(USER_DB, "written by the new build");

    service = startApp();
    assert.deepStrictEqual(service.prepareDatabaseExport(), { showExport: true, isExported: false, firstCopy: "saved" });
    assert.deepStrictEqual(firstCopy(), raw);
    service.leaveDatabaseExport({ exported: true });

    service = startApp();
    assert.deepStrictEqual(service.prepareDatabaseExport(), { showExport: true, isExported: true, firstCopy: "saved" });
    service.allowCloud();

    service = startApp();
    assert.deepStrictEqual(service.prepareDatabaseExport(), { showExport: false, isExported: true, firstCopy: "saved" });
    assert.deepStrictEqual(firstCopy(), raw);
  },

  "a copy the phone was turned off in the middle of is made again": () => {
    newPhone();
    fs.mkdirSync(inPhone("files", "database-first-copy-unfinished"));
    fs.writeFileSync(inPhone("files", "database-first-copy-unfinished", USER_DB), "half");
    assert.strictEqual(startApp().prepareDatabaseExport().firstCopy, "saved");
    assert.deepStrictEqual(firstCopy(), ours());
  },

  "a copy that fails: the app starts, and a later copy is never called the first": async () => {
    newPhone();
    fail = { copy: OTHER_DB };
    let service = startApp();
    assert.deepStrictEqual(service.prepareDatabaseExport(), { showExport: true, isExported: false, firstCopy: "failed" });
    assert.ok(!fs.existsSync(inPhone("files", "database-first-copy")), "half a copy is not a copy");

    // The databases are still unopened, so they can be saved as they are.
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    const { name } = await service.saveDatabaseExportToFolder(null);
    const files = unzip(path.join(picked, name));
    assert.deepStrictEqual(under(files, "current"), ours());
    assert.strictEqual(JSON.parse(files["export.json"]).firstCopy, "failed");

    // Not opened yet: the next start may try again.
    fail = {};
    assert.strictEqual(startApp().prepareDatabaseExport().firstCopy, "saved");

    newPhone();
    fail = { copy: USER_DB };
    service = startApp();
    service.prepareDatabaseExport();
    service.leaveDatabaseExport({ exported: false });
    fail = {};
    assert.strictEqual(startApp().prepareDatabaseExport().firstCopy, "failed");
  },

  "a new installation goes straight in": () => {
    newPhone({ empty: true });
    assert.deepStrictEqual(startApp().prepareDatabaseExport(), { showExport: false, isExported: false, firstCopy: null });
  },

  "the file has every account's database twice, and no sign-in": async () => {
    newPhone();
    const raw = ours();
    const service = startApp();
    service.prepareDatabaseExport();
    service.leaveDatabaseExport({ exported: true });
    openAndWrite(USER_DB, "written by the new build");
    const now = ours();
    const before = databases();

    picked = fs.mkdtempSync(path.join(work, "picked-"));
    const { name, size } = await service.saveDatabaseExportToFolder(null);
    const files = unzip(path.join(picked, name));

    assert.strictEqual(fs.statSync(path.join(picked, name)).size, size);
    assert.deepStrictEqual(under(files, "first-start"), raw);
    assert.deepStrictEqual(under(files, "current"), now);
    assert.ok(!Object.keys(files).some((file) => /storage|session/i.test(file)));
    assert.ok(!fs.readFileSync(path.join(picked, name)).includes("made-up session"));
    assert.deepStrictEqual(databases(), before, "exporting only reads");

    await service.shareDatabaseExport(null);
    assert.deepStrictEqual(under(unzip(shared.at(-1)), "first-start"), raw);
  },

  "the database the app has open comes out whole, through SQLite": async () => {
    newPhone();
    const service = startApp();
    service.prepareDatabaseExport();
    service.leaveDatabaseExport({ exported: true });

    const file = inPhone("files", "SQLite", USER_DB);
    const sqlite = new DatabaseSync(file);
    sqlite.exec("PRAGMA wal_autocheckpoint = 0");
    sqlite.prepare("INSERT INTO Made_Up VALUES (?)").run("open and only in the wal");
    let broken = false;
    const db = {
      databasePath: file.replace(/\\/g, "/"),
      execAsync: async (sql) => sqlite.exec(sql),
      isInTransactionAsync: async () => sqlite.isTransaction,
      serializeAsync: async () => {
        if (broken) throw new Error("database disk image is malformed");
        assert.ok(sqlite.isTransaction, "no write can come in the middle");
        const copy = path.join(fs.mkdtempSync(path.join(work, "serialize-")), "copy.db");
        const other = new DatabaseSync(file);
        other.prepare("VACUUM INTO ?").run(copy);
        other.close();
        return new Uint8Array(fs.readFileSync(copy));
      },
    };

    picked = fs.mkdtempSync(path.join(work, "picked-"));
    const { name } = await service.saveDatabaseExportToFolder(db);
    const files = unzip(path.join(picked, name));
    assert.deepStrictEqual(Object.keys(files).filter((entry) => entry.startsWith(`current/${USER_DB}`)), [`current/${USER_DB}`]);
    const out = path.join(picked, "out.db");
    fs.writeFileSync(out, files[`current/${USER_DB}`]);
    assert.deepStrictEqual(values(out), ["one", "only in the wal", "open and only in the wal"]);

    // SQLite cannot read it: the files as they are, rather than nothing.
    broken = true;
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    const second = await service.saveDatabaseExportToFolder(db);
    assert.ok(unzip(path.join(picked, second.name))[`current/${USER_DB}-wal`].length > 0);
    sqlite.close();
  },

  "a file that was not written whole is an error, and closing the picker is not": async () => {
    newPhone();
    const service = startApp();
    service.prepareDatabaseExport();
    assert.strictEqual(await service.saveDatabaseExportToFolder(null), null);
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    fail = { write: true };
    await assert.rejects(() => service.saveDatabaseExportToFolder(null), /not written correctly/);
    await assert.rejects(() => service.shareDatabaseExport(null), /not written correctly/);
  },

  "the export is opened again, from a copy, and a damaged database is told": async () => {
    newPhone();
    let service = startApp();
    service.prepareDatabaseExport();
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    opened.length = 0;
    assert.deepStrictEqual((await service.saveDatabaseExportToFolder(null)).check, { total: 8, readable: 8 });
    assert.strictEqual(opened.length, 8);
    assert.deepStrictEqual(fs.readdirSync(inPhone("cache")), [], "the copies are gone again");

    newPhone();
    for (const suffix of ["-wal", "-shm"]) fs.rmSync(inPhone("files", "SQLite", USER_DB + suffix));
    fs.writeFileSync(inPhone("files", "SQLite", USER_DB), "not a database, but long enough to look at".repeat(200));
    service = startApp();
    service.prepareDatabaseExport();
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    assert.deepStrictEqual((await service.saveDatabaseExportToFolder(null)).check, { total: 8, readable: 6 });
  },

  "nothing goes to the cloud but a sign-in until the person says so": async () => {
    const hold = () => load("src/Utils/cloudHold.js").isRequestHeld;
    const data = "https://made-up.test/rest/v1/set";
    const signIn = "https://made-up.test/auth/v1/token?grant_type=refresh_token";

    newPhone();
    startApp({ enabled: false }).prepareDatabaseExport();
    assert.strictEqual(hold()(data), false, "a store build holds nothing");

    let service = startApp();
    assert.strictEqual(hold()(data), true, "held before anyone has asked");
    service.prepareDatabaseExport();
    service.leaveDatabaseExport({ exported: true });
    assert.strictEqual(hold()(data), true);
    assert.strictEqual(hold()({ url: data }), true);
    assert.strictEqual(hold()(signIn), false);

    service = startApp();
    service.prepareDatabaseExport();
    assert.strictEqual(hold()(data), true, "still, after a restart");
    service.allowCloud();
    assert.strictEqual(hold()(data), false);

    service = startApp();
    service.prepareDatabaseExport();
    assert.strictEqual(hold()(data), false);

    newPhone({ empty: true });
    startApp().prepareDatabaseExport();
    assert.strictEqual(hold()(data), false, "a new installation has nothing to save");

    // The one place a request leaves from.
    const client = read("src/Database/supaBaseClient.js");
    const fetchBody = client.slice(client.indexOf("async function retryingFetch"));
    assert.ok(fetchBody.indexOf("isRequestHeld(input)") < fetchBody.indexOf("fetchWithTimeout("));
    assert.ok(/fetch: (watchConnection\()?retryingFetch/.test(client));
  },

  "offline with a login that has run out: every account's file comes out, and no file is made": async () => {
    newPhone();
    const before = databases();
    const service = startApp();
    assert.strictEqual(service.prepareDatabaseExport().showExport, true);
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    // No session, no user id and no database: the files on the phone are the list.
    const { name } = await service.saveDatabaseExportToFolder(null);
    const files = unzip(path.join(picked, name));
    for (const file of [USER_DB, OTHER_DB, "datab-anon.db", "datab.db"]) {
      assert.ok(files[`first-start/${file}`] && files[`current/${file}`], file);
    }
    assert.match(name, /^fitven-database-\d{8}-\d{6}\.zip$/);
    assert.deepStrictEqual(databases(), before, "no database was made or changed");

    // Signed out, the app has the database for nobody open; the others are still found.
    const anon = { databasePath: "/data/SQLite/datab-anon.db", execAsync: async () => {}, isInTransactionAsync: async () => false, serializeAsync: async () => new Uint8Array(4096) };
    service.leaveDatabaseExport({ exported: true });
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    const second = unzip(path.join(picked, (await service.saveDatabaseExportToFolder(anon)).name));
    assert.ok(second[`current/${USER_DB}`] && second[`current/${OTHER_DB}-wal`]);

    newPhone({ empty: true });
    const none = startApp();
    none.prepareDatabaseExport();
    picked = fs.mkdtempSync(path.join(work, "picked-"));
    await assert.rejects(() => none.saveDatabaseExportToFolder(null), /no training database/);
    assert.ok(!fs.existsSync(inPhone("files", "SQLite")), "none is made to have something to export");
    assert.deepStrictEqual(fs.readdirSync(picked), []);

    const source = read("src/Services/databaseExportService.js");
    assert.ok(!/authService|AuthContext|getDatabaseNameForUserId|signOut/.test(source));
  },

  "offline with a login that has run out: the login itself stays on the phone": async () => {
    const { createClient } = require("@supabase/supabase-js");
    const session = JSON.stringify({
      access_token: "made-up", refresh_token: "made-up", token_type: "bearer", expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) - 86400, user: { id: "00000000-0000-4000-8000-000000000001" },
    });
    const kept = new Map([["login", session]]);
    const wait = globalThis.setTimeout;
    const log = console.error;
    globalThis.setTimeout = (run, ms, ...rest) => wait(run, 0, ...rest); // its retries take half a minute
    console.error = () => {};
    try {
      const { auth } = createClient("https://made-up.test", "made-up", {
        global: { fetch: async () => { throw new TypeError("Network request failed"); } },
        auth: {
          storageKey: "login", autoRefreshToken: false, persistSession: true, detectSessionInUrl: false,
          storage: { getItem: async (key) => kept.get(key) ?? null, setItem: async (key, value) => { kept.set(key, value); }, removeItem: async (key) => { kept.delete(key); } },
        },
      });
      const { data, error } = await auth.getSession();
      assert.strictEqual(data.session, null, "the app shows the login page");
      assert.ok(error);
      assert.strictEqual(kept.get("login"), session, "but the login is not thrown away");
    } finally {
      globalThis.setTimeout = wait;
      console.error = log;
    }
  },

  "the code never uploads": () => {
    for (const file of ["src/Services/databaseExportService.js", "src/Utils/databaseExport.js"]) {
      assert.ok(!/supabase|fetch\(|https?:|XMLHttpRequest/i.test(read(file)), file);
    }
  },
};

(async () => {
  try {
    for (const [name, run] of Object.entries(cases)) {
      try {
        await run();
        console.log(`ok - ${name}`);
      } catch (error) {
        console.error(`not ok - ${name}`);
        throw error;
      }
    }
    console.log("database export: all checks passed");
  } finally {
    delete process.env[FLAG];
    fs.rmSync(work, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
