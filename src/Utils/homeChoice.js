// Which Home somebody gets: the one with widgets, or the old one. Kept apart
// from the service (Services/homeChoiceService.js) so the rules can be tested.

/**
 * Who has the new Home:
 * - "off": nobody. The server is not asked either;
 * - "server": whoever the server says ("new"), and nobody without an answer;
 * - "on": everybody, unless the server says "old" or they chose the old one.
 *
 * The one line to change at launch.
 */
const SHOP_RELEASE = "off";

// A test build shows the new Home without that line being touched. The name has
// to be written out like this for Expo to put the value into the bundle.
export const HOME_RELEASE = process.env.EXPO_PUBLIC_NEW_HOME === "1" ? "on" : SHOP_RELEASE;

// This many starts in a row that never finished drawing the new Home, and the
// old one is shown until the app is updated or the new one is chosen again.
export const MAX_UNFINISHED_STARTS = 2;

export const NEW_HOME = "new";
export const OLD_HOME = "old";

const known = (value) => (value === NEW_HOME || value === OLD_HOME ? value : null);

/**
 * `server` and `choice` are "new", "old" or anything else for no answer. The
 * server's "old" beats the person's own choice: it is there for the day the new
 * Home does not work.
 */
export function pickHome({
  release = HOME_RELEASE,
  server = null,
  choice = null,
  unfinishedStarts = 0,
} = {}) {
  const wants = known(choice);
  const says = known(server);
  const isOut = release === "on" || (release === "server" && says === NEW_HOME);

  if (!isOut || says === OLD_HOME || wants === OLD_HOME) {
    return OLD_HOME;
  }

  // Not a number is not a reason to believe it went well.
  return unfinishedStarts < MAX_UNFINISHED_STARTS ? NEW_HOME : OLD_HOME;
}

/** The unfinished starts kept for this version of the app. Another version starts over. */
export function readStarts(stored, appVersion) {
  try {
    const starts = JSON.parse(stored ?? "null");

    return starts?.version === appVersion && Number.isInteger(starts.count) && starts.count > 0
      ? starts.count
      : 0;
  } catch {
    return 0;
  }
}

export function writeStarts(count, appVersion) {
  return JSON.stringify({ version: appVersion, count });
}
