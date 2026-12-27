// Tells the developer that the app failed for somebody, without telling who.
//
// OFF until three things are true, and then only in a build people install:
//
//   1. ERROR_REPORTS_IN_PRIVACY_POLICY below is true. The policy says today
//      that there is no crash reporting, so it changes in the same commit as
//      the policy text; scripts/test-error-report.js holds the two together,
//      and scripts/test-dev-dashboard.js looks for the old sentence.
//   2. The build has EXPO_PUBLIC_ERROR_REPORT_KEY, an environment variable on
//      EAS. It is never in the repo.
//   3. The person signed in has accepted the policy this build carries, the
//      same rule as AppOpenSync. PrivacyConsentGate says when they have.
//
// Without 1 and 2, startErrorReports() returns at once: no handler is
// installed, no file is read, nothing is sent, and every other function here
// returns on its first line.
//
// What a report holds is decided in src/Utils/errorReport.js, who gets it in
// errorReportProvider.js. This file only decides when.
//
// Nothing here may break the app or hold it up: every entrance catches
// everything, nothing is awaited by a caller, and the only work done while the
// app is failing is one small file written.
//
// Not in the Services barrel. index.js imports it before the rest of the app,
// and the barrel would pull all of the app in first.
import {
  SYNC_SIGNALS,
  buildErrorReport,
  buildSyncSignal,
  haveSameCloudRow,
  reportKey,
} from "../Utils/errorReport";
import { parseReportKey, sendReport } from "./errorReportProvider";

export { SYNC_SIGNALS };

export const ERROR_REPORTS_IN_PRIVACY_POLICY = false;

const STATE_FILE = "error-reports.json";
const DAY_MS = 24 * 60 * 60 * 1000;
const FIRST_SEND_DELAY_MS = 8000;
const PAUSE_MS = 6 * 60 * 60 * 1000;
const MAX_QUEUED = 10;
const MAX_PER_DAY = 10;
// An error in a loop can arrive thousands of times. Past this many in one
// launch they are not even looked at - except the ones that stopped the app or
// a screen, which a long day offline must not use up the room for.
const MAX_LOOKED_AT = 50;

let target = null;
let appInfo = null;
let state = null;
let lookedAt = 0;
let isSending = false;
let sendTimer = null;

function emptyState() {
  return { policy: null, day: 0, sent: 0, seen: [], pausedUntil: 0, queue: [] };
}

// The cache folder: it is not in a backup, and losing it loses nothing. The
// calls are the synchronous ones, because after a fatal error there is no
// "later" in which a promise could finish.
function stateFile() {
  const { File, Paths } = require("expo-file-system");

  return new File(Paths.cache, STATE_FILE);
}

function getState() {
  if (state) {
    return state;
  }

  state = emptyState();

  try {
    const file = stateFile();
    const stored = file.exists ? JSON.parse(file.textSync()) : null;

    if (stored && Array.isArray(stored.queue) && Array.isArray(stored.seen)) {
      state = { ...state, ...stored };
    }
  } catch {
    // Unreadable: start over.
  }

  return state;
}

function saveState() {
  try {
    stateFile().write(JSON.stringify(state));
  } catch {
    // Full disk, say. The report is still in memory and may get away.
  }
}

function startOfToday(now) {
  return Math.floor(now / DAY_MS);
}

function newReportId() {
  let id = "";

  while (id.length < 32) {
    id += Math.floor(Math.random() * 16).toString(16);
  }

  return id;
}

function scheduleSend(delayMs) {
  if (sendTimer) {
    return;
  }

  sendTimer = setTimeout(() => {
    sendTimer = null;
    void sendQueued();
  }, delayMs);
}

async function sendQueued() {
  if (isSending) {
    return;
  }

  isSending = true;

  try {
    const current = getState();

    while (current.policy && current.queue.length > 0 && Date.now() >= current.pausedUntil) {
      const report = current.queue[0];
      const result = await sendReport(target, report);

      // Offline or down. It stays, and the next error or launch tries again.
      if (result === "later") {
        break;
      }

      if (result === "wait") {
        current.pausedUntil = Date.now() + PAUSE_MS;
      } else {
        current.queue = current.queue.filter((queued) => queued.id !== report.id);
      }

      saveState();
    }
  } catch {
    // Never worth an error of its own.
  } finally {
    isSending = false;
  }
}

function enqueue(report) {
  const current = getState();
  const now = Date.now();
  const today = startOfToday(now);

  if (!report || !current.policy) {
    return;
  }

  if (current.day !== today) {
    current.day = today;
    current.sent = 0;
    current.seen = [];
  }

  const key = reportKey(report);

  // The same fault once a day from one phone: a row the cloud refuses is
  // refused again on every sync.
  if (
    current.seen.includes(key) ||
    current.sent >= MAX_PER_DAY ||
    current.queue.length >= MAX_QUEUED
  ) {
    return;
  }

  current.seen.push(key);
  current.sent += 1;
  current.queue.push({ ...report, key, id: newReportId(), at: Math.floor(now / 1000) });
  saveState();
  scheduleSend(1000);
}

function mayLook(kind) {
  const stoppedSomething = kind === "fatal" || kind === "render";

  if (!target || (lookedAt >= MAX_LOOKED_AT && !stoppedSomething)) {
    return false;
  }

  lookedAt += 1;
  return true;
}

/** Reports an error. `kind` is one of REPORT_KINDS. Safe to call anywhere. */
export function reportError(error, kind = "error") {
  if (!mayLook(kind)) {
    return;
  }

  try {
    enqueue(buildErrorReport(error, { ...appInfo, kind }));
  } catch {
    // An error report must never be the thing that fails.
  }
}

/**
 * Something the sync noticed: a code from SYNC_SIGNALS and the cloud table's
 * name. `error` is the cloud's answer, and only its code is used.
 */
export function reportSyncSignal(signal, table, error = null) {
  if (!mayLook("signal")) {
    return;
  }

  try {
    enqueue(buildSyncSignal(signal, table, { ...appInfo, error }));
  } catch {
    // As above.
  }
}

/** Reports when two of the phone's rows point at one row in the cloud. */
export function reportSharedCloudRows(table, localRows, cloudIdColumn) {
  if (!target) {
    return;
  }

  try {
    if (haveSameCloudRow(localRows, cloudIdColumn)) {
      reportSyncSignal(SYNC_SIGNALS.SAME_CLOUD_ROW, table);
    }
  } catch {
    // As above.
  }
}

/**
 * Which privacy policy the person signed in has accepted, or null when they
 * have not or nobody is signed in. With null nothing is collected, and what
 * was waiting is thrown away.
 */
export function setAcceptedPolicy(version) {
  if (!target) {
    return;
  }

  try {
    const current = getState();
    const policy = version ?? null;

    if (current.policy === policy) {
      return;
    }

    current.policy = policy;

    if (!policy) {
      current.queue = [];
    }

    saveState();
  } catch {
    // As above.
  }
}

function installHandlers() {
  const previous = global.ErrorUtils?.getGlobalHandler?.();

  global.ErrorUtils?.setGlobalHandler?.((error, isFatal) => {
    reportError(error, isFatal ? "fatal" : "error");
    previous?.(error, isFatal);
  });

  // A release build does not tell anybody about a promise nobody caught.
  global.HermesInternal?.enablePromiseRejectionTracker?.({
    allRejections: true,
    onUnhandled: (_id, reason) => reportError(reason, "promise"),
    onHandled: () => {},
  });
}

function readAppInfo() {
  const { Platform } = require("react-native");
  const Constants = require("expo-constants").default;

  return { platform: Platform.OS, version: Constants?.expoConfig?.version };
}

/**
 * Called once from index.js. Returns whether reports are on. The options are
 * for the test; the app passes `policyVersion` only.
 */
export function startErrorReports({
  policyVersion,
  allowed = ERROR_REPORTS_IN_PRIVACY_POLICY,
  key = process.env.EXPO_PUBLIC_ERROR_REPORT_KEY,
  isDevelopment = __DEV__,
} = {}) {
  if (!allowed || !key || isDevelopment || target) {
    return false;
  }

  try {
    const parsed = parseReportKey(key);

    if (!parsed) {
      return false;
    }

    appInfo = readAppInfo();
    target = parsed;

    // Accepted for an older policy: that is not a yes to this one.
    if (getState().policy !== policyVersion) {
      setAcceptedPolicy(null);
    }

    installHandlers();

    // After the app is up, whatever the last launch left behind.
    if (getState().queue.length > 0) {
      scheduleSend(FIRST_SEND_DELAY_MS);
    }

    return true;
  } catch {
    target = null;
    return false;
  }
}
