// Test builds only: gets this phone's training databases out as one file, the
// way they were before this build touched them.
//
// Starting the app writes to the database - columns, repairs, and then the
// sync - so "export it from Settings" would always be a copy of something
// already changed. Instead App.js asks prepareDatabaseExport() before it mounts
// the database, which takes a raw copy of the files, once, and shows the
// export screen. The database is first opened when the person goes on.
//
// Until the person says go, FitVen also sends and fetches nothing
// (Utils/cloudHold.js), so the sync cannot change anything either.
//
// It only reads the databases and never uploads. Off in a store build, see
// Utils/databaseExport.js; with it off nothing here looks at the disk.

import { Directory, File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import * as SQLite from "expo-sqlite";
import { Platform } from "react-native";

import { t } from "@localization";
import { isCloudHeld, setCloudHeld } from "@utils/cloudHold";
import {
  asciiBytes,
  buildZip,
  crc32,
  exportFileName,
  isDatabaseExportEnabled,
  trainingDatabaseOf,
} from "@utils/databaseExport";

import { withTransaction } from "./shared";

const ZIP_MIME_TYPE = "application/zip";
const FIRST_COPY_FOLDER = "database-first-copy";
const UNFINISHED_COPY_FOLDER = "database-first-copy-unfinished";
const FIRST_COPY_MANIFEST = "first-copy.json";
// This build has opened the databases: from here on a copy is no longer raw.
const OPENED_MARKER = "database-export-opened";
// The person has saved the export and gone on, so the screen need not come back.
const EXPORTED_MARKER = "database-export-done";
// The person has said FitVen may talk to the cloud again.
const CLOUD_MARKER = "database-export-cloud-allowed";
const EXPORT_FOLDER = "database-export";
const CHECK_FOLDER = "database-export-check";

export const FIRST_COPY = {
  SAVED: "saved",
  FAILED: "failed",
};

// Where expo-sqlite keeps its databases, on both platforms.
const databaseFolder = () => new Directory(Paths.document, "SQLite");
const firstCopyFolder = () => new Directory(Paths.document, FIRST_COPY_FOLDER);
const marker = (name) => new File(Paths.document, name);

function trainingFilesIn(folder) {
  if (!folder.exists) {
    return [];
  }

  return folder
    .list()
    .map((entry) => entry.uri.replace(/\/+$/, "").split("/").pop())
    .filter((name) => trainingDatabaseOf(name))
    .sort();
}

function writeMarker(name) {
  try {
    marker(name).write(asciiBytes(new Date().toISOString()));
  } catch (error) {
    console.warn("Could not note the state of the database export:", error);
  }
}

/** The raw files as they are, companions included. Nothing may have a database open. */
function takeFirstCopy() {
  if (firstCopyFolder().exists) {
    return FIRST_COPY.SAVED;
  }

  if (marker(OPENED_MARKER).exists) {
    return FIRST_COPY.FAILED;
  }

  const source = databaseFolder();
  const unfinished = new Directory(Paths.document, UNFINISHED_COPY_FOLDER);

  if (unfinished.exists) {
    unfinished.delete();
  }

  unfinished.create();

  const files = trainingFilesIn(source).map((name) => {
    const original = new File(source, name);
    const copy = new File(unfinished, name);

    original.copy(copy);

    if (copy.size !== original.size || copy.md5 !== original.md5) {
      throw new Error(t("settings.databaseExport.incomplete"));
    }

    return { name, size: copy.size, md5: copy.md5 };
  });

  new File(unfinished, FIRST_COPY_MANIFEST).write(
    asciiBytes(JSON.stringify({ copiedAt: new Date().toISOString(), files }))
  );
  // Last, and in one step: the folder either is the whole copy or is not there.
  unfinished.rename(FIRST_COPY_FOLDER);

  return FIRST_COPY.SAVED;
}

let prepared = null;

/**
 * Called before any training database is opened. Never throws: whatever goes
 * wrong here, the app has to start.
 */
export function prepareDatabaseExport() {
  if (!isDatabaseExportEnabled()) {
    return { showExport: false, isExported: false, firstCopy: null };
  }

  if (prepared) {
    return prepared;
  }

  let hasDatabases = true;
  let firstCopy = FIRST_COPY.FAILED;

  try {
    hasDatabases = trainingFilesIn(databaseFolder()).length > 0;
    firstCopy = hasDatabases ? takeFirstCopy() : null;
  } catch (error) {
    console.warn("Could not take the first copy of the databases:", error);
  }

  let isDone = false;
  let isCloudAllowed = false;

  try {
    isDone = marker(EXPORTED_MARKER).exists;
    isCloudAllowed = marker(CLOUD_MARKER).exists;
  } catch {
    // Shown once too often, and held a little longer, is the safe way round.
  }

  // The screen comes back while the cloud is held, so nobody goes on for weeks
  // without a sync.
  prepared = {
    showExport: hasDatabases && !(isDone && isCloudAllowed),
    isExported: isDone,
    firstCopy,
  };
  setCloudHeld(hasDatabases && !isCloudAllowed);

  // A new installation: the app opens its database straight away.
  if (!prepared.showExport) {
    writeMarker(OPENED_MARKER);
  }

  if (!hasDatabases) {
    writeMarker(EXPORTED_MARKER);
    writeMarker(CLOUD_MARKER);
  }

  return prepared;
}

/** The person goes on into the app, which opens the databases. */
export function leaveDatabaseExport({ exported }) {
  writeMarker(OPENED_MARKER);

  if (exported) {
    writeMarker(EXPORTED_MARKER);
  }

  prepared = { ...prepared, showExport: false, isExported: exported };
}

/** FitVen may send and fetch again, now and at every later start. */
export function allowCloud() {
  writeMarker(CLOUD_MARKER);
  setCloudHeld(false);
}

export { isCloudHeld };

async function readCurrentDatabases(db) {
  const folder = databaseFolder();
  const files = trainingFilesIn(folder);
  const entries = [];
  let openName = db?.databasePath?.split("/").pop() ?? null;

  if (files.includes(openName)) {
    try {
      // Files of an open database can change between reading one and the next.
      // SQLite hands out the whole of it, what is still in the -wal included.
      const bytes = await withTransaction(db, () => db.serializeAsync());

      entries.push({ name: `current/${openName}`, bytes });
    } catch (error) {
      console.warn("Could not read the open database, copying its files:", error);
      openName = null;
    }
  }

  for (const name of files) {
    if (trainingDatabaseOf(name) !== openName) {
      entries.push({ name: `current/${name}`, bytes: await new File(folder, name).bytes() });
    }
  }

  return entries;
}

async function readFirstCopy() {
  const folder = firstCopyFolder();

  if (!folder.exists) {
    return [];
  }

  const names = [...trainingFilesIn(folder), FIRST_COPY_MANIFEST];

  return Promise.all(
    names.map(async (name) => ({
      name: `first-start/${name}`,
      bytes: await new File(folder, name).bytes(),
    }))
  );
}

/** Every account's database on the phone, twice: from the first start, and as it is now. */
async function buildExport(db) {
  let firstCopyError = null;
  const firstCopy = await readFirstCopy().catch((error) => {
    // The databases as they are now are still worth having.
    firstCopyError = String(error?.message ?? error);
    return [];
  });
  const entries = [...firstCopy, ...(await readCurrentDatabases(db))];

  if (entries.length === 0) {
    throw new Error(t("settings.databaseExport.nothing"));
  }

  const now = new Date();
  const manifest = {
    exportedAt: now.toISOString(),
    platform: Platform.OS,
    firstCopy: prepared?.firstCopy ?? null,
    firstCopyError,
    files: entries.map(({ name, bytes }) => ({ name, size: bytes.length, crc32: crc32(bytes) })),
  };

  return {
    entries,
    name: exportFileName(now),
    bytes: buildZip(
      [{ name: "export.json", bytes: asciiBytes(JSON.stringify(manifest, null, 2)) }, ...entries],
      now
    ),
  };
}

async function assertWritten(file, bytes) {
  const written = await file.bytes();

  if (written.length !== bytes.length || crc32(written) !== crc32(bytes)) {
    throw new Error(t("settings.databaseExport.incomplete"));
  }
}

/**
 * Opens every database in the export, from copies of its bytes in the cache.
 * Returns how many there are and how many opened and read cleanly.
 */
async function checkDatabases(entries) {
  const root = new Directory(Paths.cache, CHECK_FOLDER);
  let total = 0;
  let readable = 0;

  try {
    if (root.exists) {
      root.delete();
    }

    root.create();

    for (const part of ["first-start", "current"]) {
      const folder = new Directory(root, part);
      const files = entries
        .filter(({ name }) => name.startsWith(`${part}/`))
        .map(({ name, bytes }) => ({ name: name.slice(part.length + 1), bytes }))
        // SQLite makes the -shm anew from the -wal.
        .filter(({ name }) => trainingDatabaseOf(name) && !name.endsWith("-shm"));

      folder.create();
      files.forEach(({ name, bytes }) => new File(folder, name).write(bytes));

      for (const { name } of files.filter((file) => trainingDatabaseOf(file.name) === file.name)) {
        total += 1;
        readable += (await canReadDatabase(folder, name)) ? 1 : 0;
      }
    }
  } catch (error) {
    console.warn("Could not check the exported databases:", error);
  } finally {
    try {
      root.delete();
    } catch {
      // The cache; the next check removes it.
    }
  }

  return { total, readable };
}

async function canReadDatabase(folder, name) {
  let database = null;

  try {
    const directory = decodeURIComponent(folder.uri.replace(/^file:\/\//, "")).replace(/\/+$/, "");

    database = await SQLite.openDatabaseAsync(name, { useNewConnection: true }, directory);

    const rows = await database.getAllAsync("PRAGMA quick_check(1);");

    return rows.length === 1 && Object.values(rows[0])[0] === "ok";
  } catch {
    return false;
  } finally {
    await database?.closeAsync().catch(() => {});
  }
}

/** Android's share sheet often has nowhere to save a file without network, so there is a folder picker too. */
export const canSaveDatabaseToFolder = () => Platform.OS === "android";

const isCancelled = (error) =>
  /cancel/i.test(`${error?.code ?? ""} ${error?.message ?? ""}`);

/** Returns { name, size, check }, or null when the person closed the picker. */
export async function saveDatabaseExportToFolder(db) {
  let folder;

  try {
    folder = await Directory.pickDirectoryAsync();
  } catch (error) {
    if (isCancelled(error)) {
      return null;
    }

    throw error;
  }

  const { name, bytes, entries } = await buildExport(db);
  const file = folder.createFile(name, ZIP_MIME_TYPE);

  file.write(bytes);
  await assertWritten(file, bytes);

  return { name, size: bytes.length, check: await checkDatabases(entries) };
}

/** Returns { name, size, check }. The sheet does not say whether the person went through with it. */
export async function shareDatabaseExport(db) {
  if (!(await Sharing.isAvailableAsync())) {
    throw new Error(t("settings.databaseExport.noShare"));
  }

  const { name, bytes, entries } = await buildExport(db);
  const folder = new Directory(Paths.cache, EXPORT_FOLDER);

  // The last one goes now, not after sharing: the app it was shared to may
  // still be reading it when the sheet closes.
  if (folder.exists) {
    folder.delete();
  }

  folder.create();

  const file = new File(folder, name);

  file.write(bytes);
  await assertWritten(file, bytes);
  await Sharing.shareAsync(file.uri, { mimeType: ZIP_MIME_TYPE, UTI: "public.zip-archive" });

  return { name, size: bytes.length, check: await checkDatabases(entries) };
}
