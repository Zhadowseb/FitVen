// A phone that answers about notifications as the installed expo-notifications does, for
// the tests of when FitVen asks:
//   Android 13+  getPermissionsAsync says denied BOTH before the question has
//                ever been put (notifications are off until then) and after a
//                no; canAskAgain is true in both, and false once Android has
//                stopped asking. So the status cannot tell the two apart.
//   Android 12-  there is no question: on until switched off in the settings,
//                and asking only reads. canAskAgain follows the switch.
//   iPhone       undetermined until asked, then granted or denied for good.
// `answers` are what the person says, in turn: "yes", "no", or "never" for a question
// that is left standing and never answers.

const babel = require("@babel/core");

// These tests start the app afresh for every case. What Babel makes of a file is the same
// each time, so it is made once.
const compiled = new Map();
const { transformSync } = babel;

babel.transformSync = (source, options) => {
  const key = `${options.filename}\n${source}`;

  if (!compiled.has(key)) {
    compiled.set(key, transformSync(source, options));
  }

  return compiled.get(key);
};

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
      const answer = phone.answers.shift();

      phone.dialogs += 1;
      if (answer === "never") {
        return new Promise(() => {});
      }
      if (answer === "yes") {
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

/** expo-notifications as this phone has it; `more` is what else a test needs. */
const notificationsOn = (phone, more = {}) => ({
  setNotificationHandler() {},
  getPermissionsAsync: async () => phone.read(),
  requestPermissionsAsync: () => phone.request(),
  getNotificationChannelAsync: async (id) => phone.channels.get(id) ?? null,
  setNotificationChannelAsync: async (id, channel) => void phone.channels.set(id, channel),
  setNotificationCategoryAsync: async () => {},
  getExpoPushTokenAsync: async ({ devicePushToken }) => ({ data: devicePushToken ?? "token-1" }),
  AndroidImportance: { HIGH: 4 },
  IosAuthorizationStatus: { AUTHORIZED: 2, PROVISIONAL: 3, EPHEMERAL: 4 },
  ...more,
});

module.exports = { createPhone, notificationsOn };
