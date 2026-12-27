// "Edit Home" in the settings: only for whoever has the new Home, and one tap marks all
// its cards, once (Pages/ProfilePage/Components/EditHomeTile.js, WidgetHome.js).
const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");
const { React, drawTree, inert, stubReactNative } = require("./lib/drawTree");

// What Android's back button runs.
const back = [];
const BackHandler = { addEventListener: (_name, run) => (back.push(run), { remove() {} }) };

stubReactNative({ width: 360, more: { BackHandler } });

let layoutOnPhone = null;
const nav = { calls: [], routes: [], route: { params: undefined }, focus: [] };
const navigation = {
  getState: () => ({ routes: nav.routes }),
  navigate: (...to) => nav.calls.push(["navigate", ...to]),
  reset: (to) => nav.calls.push(["reset", to]),
  setParams(params) {
    nav.calls.push(["setParams", params]);
    nav.route = { params: { ...nav.route.params, ...params } };
  },
};

loadAppModule.stubModule("@supabase/supabase-js", inert());
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: { getItem: async (key) => (key.startsWith("fitven.home.layout.") ? layoutOnPhone : null), getAllKeys: async () => [], setItem: async () => {}, multiRemove: async () => {}, removeItem: async () => {} },
});
loadAppModule.stubModule("@react-navigation/native", inert({
  NavigationContext: React.createContext(),
  // Another object each time, which must not be taken for leaving the page.
  useNavigation: () => ({ ...navigation }),
  useRoute: () => nav.route,
  // Focused once, when it is first drawn; nav.focus holds what leaving it runs.
  // A new `run` ends the old one first, as in the app.
  useFocusEffect: (run) => {
    const ended = React.useRef(null);

    React.useEffect(() => {
      ended.current?.();
      ended.current = run();
      nav.focus.push(() => (ended.current?.(), (ended.current = null)));
    }, [run]);
  },
}));
loadAppModule.stubModule("expo-sqlite", inert({ useSQLiteContext: () => ({ getAllAsync: async () => [], getFirstAsync: async () => null }) }));

const services = loadAppModule("src/Services/index.js");
const { goHome } = loadAppModule("src/Utils/goHome.js");
const WidgetHome = loadAppModule("src/Pages/HomePage/WidgetHome.js").default;
const EditHomeTile = loadAppModule("src/Pages/ProfilePage/Components/EditHomeTile.js").default;
const L = loadAppModule("src/Utils/homeLayout.js");
const { translate: t } = loadAppModule("src/Localization/i18n.js");

const TITLE = t("home.widgets.edit.title");
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function theTile() {
  const { homeChoiceService } = services;
  const { getDecidedHome, decideHome } = homeChoiceService;
  const tile = async () => {
    const drawn = drawTree(React.createElement(EditHomeTile));

    drawn.layout({});
    await wait(5);
    drawn.layout({});
    return drawn.nodes().filter((node) => node.props?.onPress);
  };

  // As it is in the shop now: nothing, and no room for it either.
  assert.deepEqual(await tile(), []);

  homeChoiceService.getDecidedHome = () => null;
  for (const [home, count] of [["old", 0], ["new", 1]]) {
    homeChoiceService.decideHome = async () => home;
    assert.equal((await tile()).length, count, home);
  }

  const [button] = await tile();

  assert.equal(button.props.accessibilityRole, "button");

  // The Home on the stack is handed back with its key, so it is not built again.
  nav.routes = [{ key: "h", name: "HomePage", params: { a: 1 } }, { key: "p", name: "ProfilePage" }];
  button.props.onPress();
  assert.deepEqual(nav.calls.splice(0), [["reset", { index: 0, routes: [{ key: "h", name: "HomePage", params: { a: 1, edit: true } }] }]]);
  nav.routes = [];
  button.props.onPress();
  assert.deepEqual(nav.calls.splice(0), [["navigate", "HomePage", { edit: true }]]);

  // Everybody else who goes Home asks for nothing.
  nav.routes = [{ key: "h", name: "HomePage" }];
  goHome(navigation);
  assert.deepEqual(nav.calls.splice(0), [["reset", { index: 0, routes: [{ key: "h", name: "HomePage" }] }]]);

  Object.assign(homeChoiceService, { getDecidedHome, decideHome });
}

/** Home, drawn. `asked` is before it is there; `ask()` is while it stands behind the settings. */
async function homeOf(layout, asked) {
  layoutOnPhone = JSON.stringify(layout);
  nav.route = { params: asked ? { edit: true } : undefined };
  nav.focus.length = 0;
  nav.calls.length = 0;

  const page = drawTree(React.createElement(WidgetHome));
  const draw = () => {
    for (let turn = 0; turn < 4; turn++) page.layout({ width: 360, height: 700 });
  };
  const has = (label) => page.nodes().some((node) => node.props?.accessibilityLabel === label || node.text === label);
  const home = {
    page,
    draw,
    isEdited: () => (draw(), has(TITLE)),
    // Held, tapped or read out: every card has one button that takes it away.
    marked: () => (draw(), page.nodes().filter((node) => /^Remove /.test(node.props?.accessibilityLabel ?? "")).length),
    done() {
      let node = page.nodes().find((one) => one.text === t("home.widgets.edit.done"));

      while (!node.props?.onPress) node = node.parent;
      node.props.onPress();
    },
    ask() {
      nav.route = { params: { edit: true } };
      draw();
    },
    async open() {
      // The tip has half a second to answer.
      for (let turn = 0; turn < 14; turn++) {
        await wait(50);
        draw();
      }
    },
    leave: () => nav.focus.splice(0).forEach((run) => run?.()),
  };

  return home;
}

async function askedBeforeItIsThere() {
  const layout = L.startLayout(360, "standard");
  const home = await homeOf(layout, true);

  await home.open();
  assert.equal(home.isEdited(), true);
  // Nobody trains now, and that card is marked like the others.
  assert.equal(home.marked(), layout.items.length);
  assert.ok(layout.items.some((item) => item.kind === "now"));
  assert.equal(nav.calls.filter(([what]) => what === "setParams").length, 1);
  assert.equal(nav.route.params.edit, undefined);

  // Android's back ends it, and does not leave Home.
  assert.equal(back.at(-1)(), true);
  assert.equal(home.isEdited(), false);
}

async function askedWhileItStands() {
  const home = await homeOf(L.startLayout(360, "standard"), false);

  await home.open();
  assert.equal(home.isEdited(), false);

  // Scrolled down before the settings were opened.
  const scroller = () => page.nodes().find((node) => node.props?.onScroll);
  const { page } = home;
  const went = [];

  scroller().props.onScroll({ nativeEvent: { contentOffset: { x: 0, y: 420 } } });
  scroller().props.ref.current = { scrollTo: (to) => went.push(to) };
  home.ask();
  assert.equal(home.isEdited(), true);
  assert.deepEqual(went[0], { y: 0, animated: false });
  await wait(90);
  assert.equal(went.length, 1, "it stays at the top");

  home.done();
  assert.equal(home.isEdited(), false);

  // Away and back the ordinary way.
  home.leave();
  assert.equal(home.isEdited(), false);
}

async function nothingToMark() {
  const home = await homeOf({ v: 1, width: 360, snap: true, items: [] }, true);

  await home.open();
  assert.equal(home.isEdited(), false);
  assert.equal(nav.route.params.edit, undefined);
  assert.ok(home.page.text().includes(t("home.widgets.emptyTitle")));
}

async function leftTooSoon() {
  const home = await homeOf(L.startLayout(360, "standard"), true);

  home.draw();
  assert.equal(home.isEdited(), false);
  home.leave();
  assert.equal(nav.route.params.edit, undefined);
  await home.open();
  assert.equal(home.isEdited(), false, "the next visit is an ordinary one");
}

theTile()
  .then(askedBeforeItIsThere)
  .then(askedWhileItStands)
  .then(nothingToMark)
  .then(leftTooSoon)
  .then(() => console.log("Edit Home from the settings: only with the new Home, all cards marked, from the top, and once."))
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
