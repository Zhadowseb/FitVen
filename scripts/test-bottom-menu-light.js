// The light over the selected tab in the bottom menu (BottomMenuLight).
//
// It is drawn once for the whole menu, behind the tabs, and placed by the
// selected tab's number. Two things can go wrong without anything failing on
// its own: the menu gets a tab more or less and the light stands over the
// wrong one, or a colour stops following the accent theme.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8").replace(/\r\n/g, "\n");
const nav = read("src/Resources/ThemedComponents/ThemedBottomNavigation.js");
const light = read("src/Resources/Components/BottomMenuLight.js");

/* ---------------------------------- 1. the slots match the row drawn -- */

const slots = JSON.parse(/const MENU_SLOTS = (\[[^\]]*\]);/.exec(nav)[1]);
const row = nav.slice(nav.indexOf("<View style={styles.itemsRow}>"), nav.indexOf("<StartWorkoutSheet"));
const drawn = [...row.matchAll(/style=\{styles\.tab\}|styles\.plusSlot,|t\("nav\.tabs\.(\w+)"\)/g)];
const names = { home: "home", train: "library", feed: "feed", explore: "explore" };
const inOrder = drawn
  .filter(([text]) => text !== "style={styles.tab}")
  .map(([, tab]) => (tab ? names[tab] : "plus"));

assert.strictEqual(
  drawn.filter(([text]) => text === "style={styles.tab}").length + (row.includes("styles.plusSlot,") ? 1 : 0),
  slots.length,
  "MENU_SLOTS has as many slots as the menu draws"
);
assert.deepStrictEqual(inOrder, slots, "MENU_SLOTS is in the order the menu draws");
assert.ok(!slots.includes("profile"), "Profile has no tab, so it gets no light");

/* -------------------------------------- 2. behind the tabs, in place -- */

assert.ok(
  nav.indexOf("<BottomMenuLight") < nav.indexOf("<View style={styles.itemsRow}>"),
  "the light is drawn before the tabs, so it lies behind them"
);
assert.ok(/inset=\{MENU_SIDE_PADDING\}/.test(nav) && /paddingHorizontal: MENU_SIDE_PADDING/.test(nav));

/* ------------------------------------------- 3. colours and Android -- */

assert.ok(/color=\{theme\.primary\}/.test(nav) && /lineColor=\{lightLineColor\}/.test(nav));
assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(/i.test(light), "no fixed colour in BottomMenuLight");
assert.ok(!/BlurView|shadow[A-Z]|elevation|Animated/.test(light), "no blur, shadow or animation");

// The gradients take the accent as it is, so every theme has to have one
// react-native-svg can read in both schemes.
const { Colors, AccentThemes, applyAccentTheme } = loadAppModule("src/Resources/GlobalStyling/colors.js");

for (const key of Object.keys(AccentThemes)) {
  applyAccentTheme(key);

  for (const color of [Colors.dark.primary, Colors.light.primary, Colors.light.primaryDark]) {
    assert.ok(/^#[0-9a-f]{6}$/i.test(color) || /^rgb\(\d+, \d+, \d+\)$/.test(color), `${key}: ${color}`);
  }
}

console.log("Bottom menu light: over the right tab, behind the icons, in the accent colour.");
