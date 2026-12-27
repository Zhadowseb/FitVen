// The rules behind the test builds' "save this phone's training database":
// when it is there, which files are training databases, and the one file they
// are packed into. The copying itself is Services/databaseExportService.js.

/**
 * Off unless the build was made with EXPO_PUBLIC_TEST_BUILD=1, which only
 * the `internal-test` profile in eas.json sets. Expo writes the value into the
 * bundle at build time, so the name has to stand here in full.
 */
export function isDatabaseExportEnabled() {
  return process.env.EXPO_PUBLIC_TEST_BUILD === "1";
}

// datab.db (from before each account had its own), datab-anon.db and
// datab-user-<id>.db, with SQLite's companions. Nothing else: the same folder
// can hold the key/value stores where a sign-in may be kept.
const TRAINING_DATABASE = /^(datab(?:-anon|-user-[A-Za-z0-9_-]+)?\.db)(-wal|-shm|-journal)?$/;

/** The database a file belongs to ("datab-anon.db-wal" -> "datab-anon.db"), or null when it is not one of ours. */
export function trainingDatabaseOf(fileName) {
  return TRAINING_DATABASE.exec(String(fileName))?.[1] ?? null;
}

let crcTable = null;

export function crc32(bytes) {
  if (!crcTable) {
    crcTable = [];

    for (let index = 0; index < 256; index += 1) {
      let value = index;

      for (let bit = 0; bit < 8; bit += 1) {
        value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
      }

      crcTable[index] = value >>> 0;
    }
  }

  let crc = 0xffffffff;

  for (let index = 0; index < bytes.length; index += 1) {
    crc = crcTable[(crc ^ bytes[index]) & 0xff] ^ (crc >>> 8);
  }

  return (crc ^ 0xffffffff) >>> 0;
}

/** ASCII only, which is all the names and the manifest are made of. */
export function asciiBytes(text) {
  return Uint8Array.from(text, (character) => character.charCodeAt(0) & 0x7f);
}

/**
 * A plain zip without compression: [{ name, bytes }] -> Uint8Array. Written
 * here because the app has no zip library, and a stored zip is only headers
 * around the files, so the databases lie in it byte for byte.
 */
export function buildZip(entries, date = new Date()) {
  const time = (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1);
  const day = ((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate();
  const files = entries.map(({ name, bytes }) => ({
    name: asciiBytes(name),
    bytes,
    crc: crc32(bytes),
  }));
  const total = files.reduce(
    (size, file) => size + 30 + 46 + 2 * file.name.length + file.bytes.length,
    22
  );
  const zip = new Uint8Array(total);
  const view = new DataView(zip.buffer);
  let at = 0;

  // The fields a file's own header and its line in the list at the end share.
  const writeCommon = (file) => {
    view.setUint16(at, 20, true);
    view.setUint16(at + 2, 0, true);
    view.setUint16(at + 4, 0, true);
    view.setUint16(at + 6, time, true);
    view.setUint16(at + 8, day, true);
    view.setUint32(at + 10, file.crc, true);
    view.setUint32(at + 14, file.bytes.length, true);
    view.setUint32(at + 18, file.bytes.length, true);
    view.setUint16(at + 22, file.name.length, true);
    at += 26;
  };

  for (const file of files) {
    file.offset = at;
    view.setUint32(at, 0x04034b50, true);
    at += 4;
    writeCommon(file);
    zip.set(file.name, at);
    at += file.name.length;
    zip.set(file.bytes, at);
    at += file.bytes.length;
  }

  const listStart = at;

  for (const file of files) {
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true);
    at += 6;
    writeCommon(file);
    // Comment length, disk number and attributes stay 0.
    view.setUint32(at + 10, file.offset, true);
    at += 14;
    zip.set(file.name, at);
    at += file.name.length;
  }

  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, files.length, true);
  view.setUint16(at + 10, files.length, true);
  view.setUint32(at + 12, at - listStart, true);
  view.setUint32(at + 16, listStart, true);

  return zip;
}

const twoDigits = (value) => String(value).padStart(2, "0");

export function exportFileName(date = new Date()) {
  const day = `${date.getFullYear()}${twoDigits(date.getMonth() + 1)}${twoDigits(date.getDate())}`;
  const time = `${twoDigits(date.getHours())}${twoDigits(date.getMinutes())}${twoDigits(date.getSeconds())}`;

  return `fitven-database-${day}-${time}.zip`;
}
