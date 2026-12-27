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
// the icon, never under 14 (the smallest size it was looked at in), and none of
// the fixed purple AI had before.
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

  assert.ok(!/UI-icons\/Sparkle"/.test(source), `${name} still uses the old AI icon`);
  assert.ok(!/theme\.aiBox/.test(source), `${name} still uses the AI's old purple`);

  for (const [tag, props] of source.matchAll(/<AiIcon\b([^>]*)\/>/g)) {
    const size = /^ width=\{(\d+)\} height=\{(\d+)\} $/.exec(props);

    assert.ok(size && size[1] === size[2], `${name}: ${tag} takes a width and the same height, nothing else`);
    assert.ok(Number(size[1]) >= 14, `${name}: ${tag} is under 14`);
    uses += 1;
  }
}

assert.ok(uses > 0, "the icon is used");
assert.ok(!("aiBox" in Colors.dark) && !("aiBox" in Colors.light), "the purple tokens are gone");

// "Written with AI" and the tile behind the icon in the chat. The box is a
// neutral card with neutral text; the accent is in its border and the icon.
// A box filled with the accent would be the chat's error notice in Coral.
const article = fs.readFileSync(
  path.join(root, "src/Pages/KnowledgeArticlePage/KnowledgeArticlePage.js"),
  "utf8"
);
const box = article.slice(article.indexOf("written by AI: last"), article.indexOf("article.aiFooter"));

assert.match(box, /backgroundColor: theme\.cardBackground, borderColor: withAlpha\(theme\.primary, 0\.35\)/);
assert.match(box, /styles\.aiText\} setColor=\{theme\.text\}/);
assert.match(box, /styles\.aiStrong\]\} setColor=\{theme\.title\}/);

for (const [file, tile] of [
  ["AnswerMessage", "avatarTile"],
  ["ChatNotices", "avatarTile"],
  ["EmptyState", "emptyIcon"],
]) {
  const source = fs.readFileSync(path.join(root, `src/Pages/AskPage/Components/${file}.js`), "utf8");

  assert.ok(
    source.includes(`styles.${tile}, { backgroundColor: theme.fields }`),
    `${file}: the tile behind the icon follows the accent`
  );
}

// WCAG 2 contrast, a see-through colour laid over what is under it first.
function rgba(color) {
  if (color.startsWith("#")) {
    return [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16)).concat(1);
  }

  return color.match(/[\d.]+/g).map(Number);
}

function over(top, under) {
  const [r, g, b, alpha] = rgba(top);

  return [r, g, b].map((value, index) => value * alpha + under[index] * (1 - alpha));
}

function contrast(a, b) {
  const [light, dark] = [a, b]
    .map((rgb) => {
      const [r, g, blue] = rgb.map((value) => {
        const channel = value / 255;

        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });

      return 0.2126 * r + 0.7152 * g + 0.0722 * blue;
    })
    .sort((x, y) => y - x);

  return (light + 0.05) / (dark + 0.05);
}

const measured = [];

for (const key of Object.keys(AccentThemes)) {
  applyAccentTheme(key);

  for (const mode of ["dark", "light"]) {
    const theme = Colors[mode];
    const card = rgba(theme.cardBackground);
    const tile = over(theme.fields, rgba(theme.background));
    const row = {
      theme: `${key} ${mode}`,
      text: contrast(rgba(theme.text), card),
      strong: contrast(rgba(theme.title), card),
      iconOnBox: contrast(rgba(theme.primaryText), card),
      iconOnTile: contrast(rgba(theme.primaryText), tile),
    };

    assert.ok(row.text >= 4.5 && row.strong >= 4.5, `${row.theme}: the AI box's text is under 4.5:1`);
    // A drawing, not text: 3:1.
    assert.ok(row.iconOnBox >= 3 && row.iconOnTile >= 3, `${row.theme}: the AI icon is under 3:1`);
    measured.push(row);
  }
}

if (process.argv.includes("--table")) {
  console.table(
    measured.map((row) =>
      Object.fromEntries(
        Object.entries(row).map(([name, value]) => [name, name === "theme" ? value : value.toFixed(2)])
      )
    )
  );
}

console.log(`AI icon: one drawing in ${uses} places, in every accent theme, dark and light.`);
