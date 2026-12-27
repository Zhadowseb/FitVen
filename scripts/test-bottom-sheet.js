// The app's bottom sheet, which the whole app shares. `edgeToEdge` and
// `onLayout` came with the sheet for Home's cards: a sheet that uses neither
// must be drawn exactly as it was, and one that does must keep its content in
// the same place while its scroll area reaches the sides.
const assert = require("assert");
const loadAppModule = require("./lib/loadAppModule");

const flat = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flat)) : style || {};

global.React = {
  createElement: (type, props, ...children) => ({ type, props: { ...props, children } }),
};
loadAppModule.stubModule("react", {
  __esModule: true,
  default: global.React,
  useRef: (current) => ({ current }),
  useEffect() {},
  useMemo: (make) => make(),
  useState: (value) => [value, () => {}],
});
loadAppModule.stubModule("react-native", {
  Modal: "Modal",
  View: "View",
  Pressable: "Pressable",
  ScrollView: "ScrollView",
  Keyboard: { dismiss() {}, addListener: () => ({ remove() {} }) },
  Platform: { OS: "android" },
  StyleSheet: { create: (styles) => styles },
  useColorScheme: () => "dark",
  useWindowDimensions: () => ({ width: 360, height: 800 }),
  Animated: { View: "Animated.View", Value: class { setValue() {} }, spring: () => ({ start() {} }) },
  PanResponder: { create: () => ({ panHandlers: {} }) },
});
loadAppModule.stubModule("react-native-safe-area-context", {
  useSafeAreaInsets: () => ({ top: 0, bottom: 24, left: 0, right: 0 }),
});

const ThemedBottomSheet = loadAppModule("src/Resources/ThemedComponents/ThemedBottomSheet.js").default;
const { Colors } = loadAppModule("src/Resources/GlobalStyling/colors.js");

/** Our own components are called, so what is left is what React Native gets. */
function draw(element) {
  if (Array.isArray(element)) return element.flatMap(draw);
  if (element === null || element === undefined || element === false) return [];
  if (typeof element !== "object") return [element];
  if (typeof element.type === "function") return draw(element.type(element.props));

  return [{ ...element, children: draw(element.props.children) }];
}

const find = (nodes, type) => {
  for (const node of nodes) {
    if (node.type === type) return node;
    const inside = find(node.children ?? [], type);
    if (inside) return inside;
  }

  return null;
};
const parts = (props) => {
  const tree = draw(ThemedBottomSheet({ visible: true, onClose() {}, children: "content", ...props }));
  const sheet = find(tree, "Animated.View");

  return {
    onLayout: sheet.props.onLayout,
    sheet: flat(sheet.props.style),
    body: flat(sheet.children[1].props.style),
    scroll: flat(find(tree, "ScrollView").props.style),
    content: flat(find(tree, "ScrollView").props.contentContainerStyle),
    children: find(tree, "ScrollView").children,
    footer: sheet.children[1].children.slice(1),
  };
};

const plain = parts({ footer: "footer" });
const { transform, ...sheetStyle } = plain.sheet;

assert.strictEqual(plain.onLayout, undefined);
assert.strictEqual(transform.length, 1);
assert.deepStrictEqual(sheetStyle, {
  position: "absolute",
  bottom: 0,
  width: "100%",
  borderTopLeftRadius: 20,
  borderTopRightRadius: 20,
  paddingHorizontal: 16,
  paddingTop: 8,
  maxHeight: 680,
  backgroundColor: Colors.dark.cardBackground,
  paddingBottom: 36,
});
assert.deepStrictEqual(plain.body, { flexShrink: 1, minHeight: 0 }, "a plain sheet's body changed");
assert.deepStrictEqual(plain.scroll, { flexShrink: 1, minHeight: 0 });
assert.deepStrictEqual(plain.content, { paddingBottom: 24 }, "a plain sheet's content moved");
assert.deepStrictEqual([plain.children, plain.footer], [["content"], ["footer"]]);

const onLayout = () => {};
const wide = parts({ edgeToEdge: true, onLayout });

assert.strictEqual(wide.onLayout, onLayout);
assert.deepStrictEqual({ ...wide.sheet, transform: null }, { ...plain.sheet, transform: null });
assert.strictEqual(wide.body.marginHorizontal, -wide.sheet.paddingHorizontal);
assert.strictEqual(
  wide.sheet.paddingHorizontal + wide.body.marginHorizontal + wide.content.paddingHorizontal,
  plain.sheet.paddingHorizontal,
  "the content does not stand where it does in the other sheets"
);
assert.strictEqual(wide.content.paddingBottom, 24);
assert.deepStrictEqual(draw(ThemedBottomSheet({ visible: false })), []);

console.log("Bottom sheet: the same without the new props, and edge to edge with them.");
