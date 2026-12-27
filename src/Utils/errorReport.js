// What an error report may contain. Pure: no storage, no network.
//
// A report is built from nothing and only gets values that are on a list in
// this file, or that have the exact shape of a place in our own code. Nothing
// is copied and cleaned afterwards, because an error message can hold anything
// - the sync code puts exercise names in them, SQLite and Supabase put row
// values in them. So the message itself is never sent. What is sent instead is
// which of the known errors it was (`code`) and where in the code it happened
// (`frames`).
//
// To send something new, add it to a list here and to
// scripts/test-error-report.js, and check that the privacy policy covers it.

/** The kinds of report: how the error reached us. */
export const REPORT_KINDS = ["fatal", "error", "render", "promise", "signal"];

/** What the sync can say without saying anything about the row. */
export const SYNC_SIGNALS = {
  // The cloud answered no to a row this phone sent.
  ROW_REFUSED: "row-refused",
  // Two rows on this phone point at one row in the cloud: one of them is
  // about to be written over the other.
  SAME_CLOUD_ROW: "same-cloud-row",
  // The cloud row this phone's row points at holds another record now: an
  // older version of the app wrote over it.
  ROW_TAKEN_OVER: "row-taken-over",
  // This phone's number for a row already belongs to another row in the cloud.
  LOCAL_NUMBER_TAKEN: "local-number-taken",
};

/** The cloud tables a signal may name, as the cloud spells them. */
export const SYNC_TABLES = [
  "Program",
  "Mesocycle",
  "Microcycle",
  "Day",
  "workout_type_instance",
  "exercise_instance",
  "set",
];

const ERROR_TYPES = new Set([
  "Error", "TypeError", "RangeError", "ReferenceError", "SyntaxError",
  "URIError", "EvalError", "AggregateError", "AbortError", "TimeoutError",
  "PostgrestError", "StorageApiError", "FunctionsHttpError",
  "FunctionsRelayError", "FunctionsFetchError", "AuthApiError",
  "AuthSessionMissingError", "AuthRetryableFetchError", "CodedError",
]);

// Codes our own code, Postgres and PostgREST set. Postgres codes are listed
// one by one: "five capitals or digits" would also let a name through.
const ERROR_CODES = new Set([
  "sync-timeout",
  "22001", "22003", "22007", "22008", "22023", "22P02",
  "23502", "23503", "23505", "23514",
  "25006", "40001", "40P01",
  "42501", "42703", "42883", "42P01", "42P10", "42P17",
  "53300", "54001", "57014", "P0001", "P0002",
]);
const POSTGREST_CODE = /^PGRST\d{3}$/;

// A known sentence inside a message becomes our own word for it. Only the word
// is sent, so whatever else the message says stays on the phone.
const MESSAGE_CODES = [
  [/Network request failed|Failed to fetch|NetworkError|network connection was lost|Internet connection appears to be offline/i, "network"],
  [/\bAborted\b|AbortError|timed out|\btimeout\b/i, "timeout"],
  [/Maximum update depth exceeded/, "max-update-depth"],
  [/Rendered (more|fewer) hooks than/, "hook-order"],
  [/Too many re-renders/, "too-many-renders"],
  [/Objects are not valid as a React child/, "object-as-child"],
  [/Text strings must be rendered within a <Text>/, "text-outside-text"],
  [/Element type is invalid/, "invalid-element"],
  [/Maximum call stack size exceeded/, "call-stack"],
  [/Cannot (read|set) propert(y|ies) .*of undefined/, "property-of-undefined"],
  [/Cannot (read|set) propert(y|ies) .*of null/, "property-of-null"],
  [/is not a function/, "not-a-function"],
  [/is not iterable|iterator method/, "not-iterable"],
  [/Property '.*' doesn't exist/, "unknown-variable"],
  [/JSON Parse error|Unexpected token/, "json-parse"],
  [/Invalid time value|Date value out of bounds/, "invalid-date"],
  [/database is locked/i, "sqlite-locked"],
  [/no such table/i, "sqlite-no-table"],
  [/no such column|has no column named/i, "sqlite-no-column"],
  [/UNIQUE constraint failed/i, "sqlite-unique"],
  [/FOREIGN KEY constraint failed/i, "sqlite-foreign-key"],
  [/NOT NULL constraint failed/i, "sqlite-not-null"],
  [/CHECK constraint failed/i, "sqlite-check"],
  [/disk image is malformed|file is not a database/i, "sqlite-corrupt"],
  [/database or disk is full/i, "disk-full"],
  [/disk I\/O error/i, "disk-io"],
  [/already released|Access to closed resource|database is closed/i, "sqlite-closed"],
];

// No signal, a server that did not answer: not a fault in the app, and the
// most common "error" there is.
const NOT_WORTH_REPORTING = new Set(["network", "timeout"]);

// Answers the sync code expects and handles: a column that is newer than the
// cloud's schema, and a session that has to be renewed.
const EXPECTED_REFUSALS = new Set(["42703", "PGRST204", "PGRST301", "PGRST303"]);

const MAX_FRAMES = 25;
const FRAME = /^\s+at (.+?)(?: \((native)\)?| \((?:address at )?(.*?):(\d+):(\d+)\))$/;
const SKIPPED_FRAMES = /^\s+\.\.\. skipping \d+ frames$/;
const FUNCTION_NAME = /^[A-Za-z_$][\w$]{0,59}(?:\.[A-Za-z_$][\w$]{0,59}){0,3}$/;
const BUNDLES = ["index.android.bundle", "main.jsbundle", "InternalBytecode.js"];

function textOf(value) {
  return typeof value === "string" ? value : "";
}

function knownCode(value) {
  const code = typeof value === "number" ? String(value) : textOf(value);

  return ERROR_CODES.has(code) || POSTGREST_CODE.test(code) ? code : null;
}

/** Which known error this is, or null. Never any of the error's own words. */
export function errorCodeOf(error) {
  const code = knownCode(error?.code) ?? knownCode(error?.cause?.code);

  if (code) {
    return code;
  }

  const message = textOf(typeof error === "string" ? error : error?.message);

  return MESSAGE_CODES.find(([pattern]) => pattern.test(message))?.[1] ?? null;
}

function errorTypeOf(error) {
  const name = textOf(error?.name);

  if (ERROR_TYPES.has(name)) {
    return name;
  }

  return error instanceof Error ? "Error" : "Unknown";
}

function toFrame(line) {
  const match = FRAME.exec(line);

  if (!match) {
    return { fn: "?", file: "app" };
  }

  const name = match[1].replace(/^async /, "");
  const fn = FUNCTION_NAME.test(name) ? name : "?";

  if (match[2]) {
    return { fn, file: "native" };
  }

  // On an iPhone the path holds the id of this installation of the app.
  const file = BUNDLES.find((bundle) => match[3].endsWith(bundle)) ?? "app";

  return { fn, file, line: Number(match[4]), column: Number(match[5]) };
}

/**
 * Where it happened, innermost first: names of our own functions and positions
 * in the bundle.
 *
 * A stack starts with the message, and a message can have several lines, one
 * of them shaped like a place in the code. So the message is cut off by its
 * length, and if it is not where it should be, or anything that is not a place
 * is left, there are no frames at all.
 */
export function stackFramesOf(error) {
  const stack = textOf(error?.stack);
  const message = textOf(error?.message);

  if (!stack) {
    return [];
  }

  const head = stack.split("\n", 1)[0];
  let places = stack.slice(head.length);

  if (message) {
    const start = stack.indexOf(message);

    // The name comes first ("TypeError: "), and nothing else does.
    if (start < 0 || start > head.length || !/^[\w$.]*(: )?$/.test(stack.slice(0, start))) {
      return [];
    }

    places = stack.slice(start + message.length);
  } else if (!/^[\w$.]*(: )?$/.test(head)) {
    return [];
  }

  const [rest, ...lines] = places.split("\n");
  const filled = lines.filter((line) => line.trim() && !SKIPPED_FRAMES.test(line));

  if (rest.trim() || filled.some((line) => !/^\s+at \S/.test(line))) {
    return [];
  }

  return filled.slice(0, MAX_FRAMES).map(toFrame);
}

/** The app's version, "2.18.0", or null for anything that is not one. */
export function cleanVersion(value) {
  const version = textOf(value);

  return /^\d{1,4}(\.\d{1,4}){1,3}$/.test(version) ? version : null;
}

/** The report for an error, or null when it is not worth sending. */
export function buildErrorReport(error, { kind = "error", platform, version } = {}) {
  const code = errorCodeOf(error);

  if (NOT_WORTH_REPORTING.has(code)) {
    return null;
  }

  return {
    kind: REPORT_KINDS.includes(kind) ? kind : "error",
    type: errorTypeOf(error),
    code,
    table: null,
    frames: stackFramesOf(error),
    platform: platform === "ios" || platform === "android" ? platform : null,
    version: cleanVersion(version),
  };
}

/**
 * The report for something the sync noticed, or null. `error` is the cloud's
 * answer when there is one; only its code is used, and one that was not a
 * refusal (no signal) or is expected gives no report.
 */
export function buildSyncSignal(signal, table, { error, platform, version } = {}) {
  if (!Object.values(SYNC_SIGNALS).includes(signal) || !SYNC_TABLES.includes(table)) {
    return null;
  }

  let code = null;

  if (signal === SYNC_SIGNALS.ROW_REFUSED) {
    if (!error?.code) {
      return null;
    }

    code = knownCode(error.code) ?? "other";

    if (EXPECTED_REFUSALS.has(code)) {
      return null;
    }
  }

  return {
    kind: "signal",
    type: signal,
    code,
    table,
    frames: [],
    platform: platform === "ios" || platform === "android" ? platform : null,
    version: cleanVersion(version),
  };
}

/**
 * Do two of these local rows point at the same row in the cloud? The id is read
 * the way the sync reads it (resolveSideBySideCloudId), and a deleted row does
 * not count: nothing is written over by it.
 */
export function haveSameCloudRow(localRows, cloudIdColumn) {
  const seen = new Set();

  for (const row of localRows ?? []) {
    const cloudId = row?.cloud_id ?? row?.[cloudIdColumn];

    if (row?.deleted_at || cloudId === null || cloudId === undefined || cloudId === "") {
      continue;
    }

    if (seen.has(String(cloudId))) {
      return true;
    }

    seen.add(String(cloudId));
  }

  return false;
}

/** The same fault gives the same key, so it is sent once and shown as one. */
export function reportKey(report) {
  const places = report.frames.slice(0, 3).map((frame) => frame.fn).join("<");

  return [report.kind, report.type, report.code ?? "-", report.table ?? "-", places].join("|");
}
