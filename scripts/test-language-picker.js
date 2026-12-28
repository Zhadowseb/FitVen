// The language on the profile page: a row with the one chosen, and a sheet where every
// language can be reached and chosen, however narrow the phone
// (src/Pages/ProfilePage/Components/LanguagePicker.js). Drawn by hand here; it was a row
// of buttons that ran off the screen, with the last ones out of reach.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const loadAppModule = require("./lib/loadAppModule");

const read = (file) => fs.readFileSync(path.join(__dirname, "..", file), "utf8");

/* ---------------------------------------------- the page gives it to the picker -- */

const page = read("src/Pages/ProfilePage/ProfilePage.js");
const setters = [...page.matchAll(/<(\w+)[^<>]*?onChange=\{setLanguageMode\}/g)].map((match) => match[1]);

assert.deepEqual(setters, ["LanguagePicker"], "the language is chosen in the sheet, not in one row of buttons");

/* ------------------------------------------------------------- a small renderer -- */

// A package that can be asked for anything and does nothing.
const nothing = new Proxy(function nothing() {}, {
  get: (_target, key) =>
    key === "__esModule" ? true : key === "then" ? undefined : key === Symbol.toPrimitive ? () => "" : nothing,
  apply: () => nothing,
  construct: () => nothing,
});
const withNothing = (known) =>
  new Proxy(known, { get: (target, key) => (key in target ? target[key] : nothing) });

let hooks = [];
let at = 0;
const slot = (make) => {
  const mine = at++;

  if (!(mine in hooks)) hooks[mine] = make();
  return hooks[mine];
};
const React = {
  Fragment: "Fragment",
  createElement: (type, props, ...children) => ({ type, props: { ...props, children: children.length ? children : props?.children } }),
  createContext: (value) => ({ value, Provider: "Provider" }),
  useContext: (context) => context.value,
  useState: (start) => {
    const one = slot(() => ({ value: typeof start === "function" ? start() : start }));

    return [one.value, (next) => (one.value = next)];
  },
  useRef: (current) => slot(() => ({ current })),
  useMemo: (make) => make(),
  useCallback: (run) => run,
  useEffect: () => slot(() => ({})),
  useLayoutEffect: () => slot(() => ({})),
  memo: (type) => type,
  forwardRef: (type) => type,
  lazy: () => nothing,
};

global.React = React;
loadAppModule.stubModule("react", withNothing({ ...React, default: React, __esModule: true }));
loadAppModule.stubModule("react-native", withNothing({
  ...Object.fromEntries(["View", "Text", "ScrollView", "Pressable", "TouchableOpacity", "Modal"].map((name) => [name, name])),
  Animated: withNothing({ View: "View" }),
  StyleSheet: { create: (styles) => styles, absoluteFillObject: {} },
  Platform: { OS: "android", select: (from) => from.android ?? from.default },
  useColorScheme: () => "dark",
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1.3 }),
}));
loadAppModule.stubModule("react-native-svg", withNothing({ default: "Svg", Path: "Path", __esModule: true }));
loadAppModule.stubModule("@react-native-async-storage/async-storage", nothing);
loadAppModule.stubModule("react-native-safe-area-context", withNothing({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

const LanguagePicker = loadAppModule("src/Pages/ProfilePage/Components/LanguagePicker.js").default;
const { LANGUAGE_MODES, SUPPORTED_LANGUAGES, detectSystemLanguage, setLanguage, translate } =
  loadAppModule("src/Localization/i18n.js");
const OWN_NAMES = { en: "English", da: "Dansk", sv: "Svenska", nb: "Norsk", de: "Deutsch", fr: "Français", es: "Español" };

/** Every node that is drawn, each with the ones around it. */
function draw(props) {
  const nodes = [];
  const walk = (what, around) => {
    if (Array.isArray(what)) return what.forEach((one) => walk(one, around));
    if (what === null || what === undefined || typeof what === "boolean") return undefined;
    if (typeof what !== "object") return nodes.push({ text: String(what), around });
    if (typeof what.type === "function" && what.type !== nothing) return walk(what.type(what.props), around);
    nodes.push({ ...what, around });
    return walk(what.props.children, [...around, what.type]);
  };

  at = 0;
  walk({ type: LanguagePicker, props }, []);
  return nodes;
}

const rowOf = (nodes) => nodes.find((node) => node.props?.accessibilityRole === "button");
const radiosOf = (nodes) => nodes.filter((node) => node.props?.accessibilityRole === "radio");
const textsIn = (nodes) => nodes.filter((node) => node.text !== undefined).map((node) => node.text);

/* ------------------------------------------------------ every language, in each -- */

for (const language of SUPPORTED_LANGUAGES) {
  setLanguage(language);

  const label = translate("profile.language.label");
  const followsPhone = translate("profile.language.system");
  const phone = OWN_NAMES[detectSystemLanguage()];

  assert.ok(![followsPhone, "System"].includes(label));

  for (const value of LANGUAGE_MODES) {
    const picked = [];
    const props = { value, onChange: (next) => picked.push(next) };

    hooks = [];

    // Closed: the one chosen, and for the phone's own which language that is.
    const closed = draw(props);
    const says = value === "system" ? [phone, followsPhone] : [OWN_NAMES[value]];

    assert.deepEqual(textsIn(closed), says);
    assert.equal(rowOf(closed).props.accessibilityLabel, [label, ...says].join(", "));
    assert.equal(radiosOf(closed).length, 0);

    for (const choice of LANGUAGE_MODES) {
      rowOf(draw(props)).props.onPress();

      const open = draw(props);
      const radios = radiosOf(open);

      assert.equal(radios.length, LANGUAGE_MODES.length, "all of them, once");
      // Under each other in what scrolls, so a small screen or large text hides none.
      radios.forEach((radio) => assert.ok(radio.around.includes("Modal") && radio.around.includes("ScrollView")));
      assert.ok(!open.some((node) => node.type === "ScrollView" && node.props.horizontal));

      // One is chosen, for the eye and for a screen reader.
      assert.equal(radios.filter((radio) => radio.props.accessibilityState.checked).length, 1);

      const name = choice === "system" ? `${followsPhone}, ${phone}` : OWN_NAMES[choice];
      const radio = radios.find((one) => one.props.accessibilityLabel === name);

      assert.ok(radio, `${choice} is found by its own name in ${language}`);
      assert.equal(radio.props.accessibilityState.checked, choice === value);
      radio.props.onPress();
      assert.equal(picked.pop(), choice);
      assert.equal(radiosOf(draw(props)).length, 0, "and the sheet closes, also on the one chosen already");
    }
  }
}

console.log("Language picker: every language can be reached and chosen, by its own name, in every language.");
