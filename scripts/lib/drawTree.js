// Draws a component the way React does, in plain Node, without a phone or a browser:
// what each View, Text and button is given, and nothing about how it looks. For a test
// that has to know that something can be drawn at all, and what is on it.
//
// State, memo, refs, effects and contexts work; an effect runs after the tree is drawn.
// `layout(size)` tells every onLayout how large it is, and draws again.
const Module = require("module");
const path = require("path");
const loadAppModule = require("./loadAppModule");

const projectRequire = Module.createRequire(path.resolve(__dirname, "..", "..", "package.json"));
const React = projectRequire("react");
const internals = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;

// The loader writes JSX as React.createElement, and the app's files do not import it.
global.React = React;

const flatten = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || {};

/** A package that can be loaded and asked for anything, and does nothing. */
function inert(known = {}) {
  const anything = new Proxy(function nothing() {}, {
    get: (_target, key) => (key === Symbol.toPrimitive ? () => "" : key === "then" ? undefined : anything),
    apply: () => anything,
    construct: () => anything,
  });

  return new Proxy(known, {
    get: (target, key) => (key in target ? target[key] : key === "__esModule" ? true : anything),
  });
}

/** Stand-ins for react-native and what draws with it. Call before loading the component. */
function stubReactNative({ width = 360, height = 800, fontScale = 1, scheme = "dark", os = "android" } = {}) {
  const names = ["View", "Text", "Image", "ScrollView", "Pressable", "TouchableOpacity", "TextInput", "ActivityIndicator", "FlatList", "SectionList", "Modal", "RefreshControl"];
  const svg = ["Svg", "Path", "Circle", "Rect", "G", "Line", "Defs", "LinearGradient", "RadialGradient", "Stop", "Ellipse", "ClipPath", "Mask", "Text"];
  const size = { width, height, fontScale, scale: 2 };
  const asIs = (list) => Object.fromEntries(list.map((name) => [name, name]));

  loadAppModule.standInForMissing(() => inert());
  loadAppModule.stubModule("react-native", inert({
    ...asIs(names),
    StyleSheet: { create: (styles) => styles, flatten, hairlineWidth: 1, absoluteFill: {}, absoluteFillObject: {} },
    Platform: { OS: os, Version: 35, select: (from) => from[os] ?? from.default },
    Dimensions: { get: () => size, addEventListener: () => ({ remove() {} }) },
    useWindowDimensions: () => size,
    useColorScheme: () => scheme,
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => false,
      addEventListener: () => ({ remove() {} }),
      announceForAccessibility() {},
    },
    Appearance: { getColorScheme: () => scheme, addChangeListener: () => ({ remove() {} }) },
  }));
  loadAppModule.stubModule("react-native-reanimated", inert({
    __esModule: true,
    default: { ...asIs(["View", "Text", "ScrollView", "Image"]), createAnimatedComponent: (type) => type },
    useSharedValue: (value) => ({ value }),
    useAnimatedStyle: (style) => style(),
  }));
  loadAppModule.stubModule("react-native-svg", inert({ ...asIs(svg), default: "Svg", __esModule: true }));
}

const same = (a, b) => a && b && a.length === b.length && a.every((one, at) => Object.is(one, b[at]));

/** -> { nodes(), text(), layout({ width, height }) } */
function drawTree(element) {
  const kept = new Map();
  let effects = [];
  let hooks = null;
  let at = 0;
  let contexts = new Map();
  let nodes = [];

  const slot = (make) => {
    if (!(at in hooks)) hooks[at] = make();
    return hooks[at++];
  };
  const memo = (make, deps) => {
    const one = slot(() => ({}));

    if (!("value" in one) || !same(one.deps, deps)) Object.assign(one, { value: make(), deps });
    return one.value;
  };
  const effect = (run, deps) => {
    const one = slot(() => ({}));

    if (!same(one.deps, deps)) effects.push(run);
    one.deps = deps;
  };
  const state = (start) => {
    const one = slot(() => {
      const made = { value: typeof start === "function" ? start() : start };

      made.set = (next) => {
        made.value = typeof next === "function" ? next(made.value) : next;
      };
      return made;
    });

    return [one.value, one.set];
  };
  const useContext = (context) => (contexts.has(context) ? contexts.get(context) : context._currentValue);
  const dispatcher = {
    useState: state,
    useReducer: (reduce, start) => {
      const [value, set] = state(start);

      return [value, (action) => set((now) => reduce(now, action))];
    },
    useMemo: memo,
    useCallback: (run, deps) => memo(() => run, deps),
    useRef: (start) => slot(() => ({ current: start })),
    useEffect: effect,
    useLayoutEffect: effect,
    useInsertionEffect: effect,
    useImperativeHandle: () => {},
    useContext,
    use: useContext,
    useId: () => slot(() => ({ id: `id${kept.size}` })).id,
    useSyncExternalStore: (_subscribe, read) => read(),
    useDebugValue: () => {},
  };

  const draw = (what, where, parent) => {
    if (what === null || what === undefined || typeof what === "boolean") return;

    if (Array.isArray(what)) {
      what.forEach((one, index) => draw(one, `${where}/${one?.key ?? index}`, parent));
      return;
    }

    if (typeof what !== "object") {
      nodes.push({ type: "#text", text: String(what), parent });
      return;
    }

    const { type, props } = what;

    if (typeof type === "string") {
      const node = { type, props, style: flatten(typeof props.style === "function" ? props.style({ pressed: false }) : props.style), parent };

      nodes.push(node);
      draw(props.children, `${where}/${type}`, node);
    } else if (type === React.Fragment) {
      draw(props.children, `${where}/f`, parent);
    } else if (typeof type === "function" && type.prototype?.isReactComponent) {
      draw(new type(props).render(), `${where}/${type.name}`, parent);
    } else if (typeof type === "function") {
      const here = `${where}/${type.name}`;

      if (!kept.has(here)) kept.set(here, []);

      const before = [hooks, at];

      hooks = kept.get(here);
      at = 0;
      const drawn = type(props);

      [hooks, at] = before;
      draw(drawn, here, parent);
    } else if (type?.type || type?.render) {
      draw({ type: type.type ?? ((given) => type.render(given, null)), props }, where, parent);
    } else {
      // A context's provider: the context itself in React 19.
      const context = type?._context ?? type;
      const before = contexts;

      contexts = new Map(contexts).set(context, props.value);
      draw(props.children, `${where}/c`, parent);
      contexts = before;
    }
  };
  const render = () => {
    const before = internals.H;

    nodes = [];
    effects = [];
    internals.H = dispatcher;
    try {
      draw(element, "", null);
    } finally {
      internals.H = before;
    }
    effects.forEach((run) => run());
  };

  render();
  return {
    nodes: () => nodes,
    text: () => nodes.filter((node) => node.type === "#text").map((node) => node.text),
    layout(size) {
      nodes.forEach((node) => node.props?.onLayout?.({ nativeEvent: { layout: { x: 0, y: 0, ...size } } }));
      render();
    },
  };
}

module.exports = { React, drawTree, inert, stubReactNative };
