// The AI icon: one drawing, in the accent the person chose.
//
// It is the only mark that says "the AI is behind this", so there is one
// component, it takes no colour, and both ends of its gradient are tokens every
// accent theme sets - a theme without `aiIconGlow` would keep the previous
// accent's stars after a switch, since applyAccentTheme only writes the keys a
// theme has.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
let scheme = "dark";

// The app's preset adds the JSX runtime; this loader's plugin calls the global.
global.React = {
  createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
};
loadAppModule.stubModule("react", { useRef: (value) => ({ current: value }) });
loadAppModule.stubModule("react-native", { useColorScheme: () => scheme });
loadAppModule.stubModule("react-native-svg", {
  __esModule: true,
  default: "Svg",
  Defs: "Defs",
  LinearGradient: "LinearGradient",
  Path: "Path",
  Stop: "Stop",
});

const { Colors, AccentThemes, applyAccentTheme } = loadAppModule(
  "src/Resources/GlobalStyling/colors.js"
);
const AiIcon = loadAppModule("src/Resources/Icons/UI-icons/AiIcon.js").default;

function parts(element) {
  const [defs, bird, stars] = element.props.children;
  const gradient = defs.props.children[0];
  const [start, end] = gradient.props.children;

  return { gradient, start, end, bird, stars };
}

const birds = new Set();

for (const key of Object.keys(AccentThemes)) {
  applyAccentTheme(key);

  for (scheme of ["dark", "light"]) {
    const { gradient, start, end, bird, stars } = parts(AiIcon({ width: 20, height: 20 }));
    const accent = AccentThemes[key][scheme];

    assert.match(accent.aiIconGlow ?? "", /^#[0-9A-F]{6}$/i, `${key} ${scheme} sets aiIconGlow`);
    assert.strictEqual(bird.props.fill, accent.primaryText, `${key} ${scheme}: the bird`);
    assert.strictEqual(start.props.stopColor, accent.primaryText, `${key} ${scheme}: the stars start`);
    assert.strictEqual(end.props.stopColor, accent.aiIconGlow, `${key} ${scheme}: and lighten`);
    assert.strictEqual(stars.props.fill, `url(#${gradient.props.id})`);
    birds.add(`${scheme}${accent.primaryText}`);
  }
}

assert.strictEqual(birds.size, Object.keys(AccentThemes).length * 2, "no two themes share a bird");

// Two on one screen must not share a gradient: ids are global in the runtime.
assert.notStrictEqual(
  parts(AiIcon({})).gradient.props.id,
  parts(AiIcon({})).gradient.props.id,
  "each instance has its own gradient"
);

// The whole source: nothing left of the two purple sparks, no colour handed to
// the icon, and never under 20, the smallest size it is drawn for.
function sourceFiles(folder) {
  return fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);

    if (entry.isDirectory()) return sourceFiles(full);

    return entry.name.endsWith(".js") ? [full] : [];
  });
}

let uses = 0;

for (const file of sourceFiles(path.join(root, "src"))) {
  const source = fs.readFileSync(file, "utf8");
  const name = path.relative(root, file);

  assert.ok(!/UI-icons\/Sparkle"|aiBox\.icon/.test(source), `${name} still uses the old AI icon`);

  for (const [tag, props] of source.matchAll(/<AiIcon\b([^>]*)\/>/g)) {
    const size = /^ width=\{(\d+)\} height=\{(\d+)\} $/.exec(props);

    assert.ok(size && size[1] === size[2], `${name}: ${tag} takes a width and the same height, nothing else`);
    assert.ok(Number(size[1]) >= 20, `${name}: ${tag} is under 20`);
    uses += 1;
  }
}

assert.ok(uses > 0, "the icon is used");
assert.ok(!("icon" in Colors.dark.aiBox) && !("icon" in Colors.light.aiBox));

console.log(`AI icon: one drawing in ${uses} places, in every accent theme, dark and light.`);
