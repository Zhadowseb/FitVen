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

/**
 * Stand-ins for react-native and what draws with it. Call before loading the component.
 * `more` is what a test wants to answer for itself.
 */
function stubReactNative({ width = 360, height = 800, fontScale = 1, scheme = "dark", os = "android", more = {} } = {}) {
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
    ...more,
  }));
  // Both threads are one here, and every movement is over at once.
  const same_ = (value) => value;
  const run = (work) => work;

  loadAppModule.stubModule("react-native-reanimated", inert({
    __esModule: true,
    default: { ...asIs(["View", "Text", "ScrollView", "Image"]), createAnimatedComponent: (type) => type },
    useSharedValue: (value) => React.useRef({ value }).current,
    useAnimatedRef: () => React.useRef(null),
    useAnimatedStyle: (style) => style(),
    useAnimatedReaction(prepare, react) {
      const was = React.useRef(null);
      const now = prepare();

      react(now, was.current);
      was.current = now;
    },
    useAnimatedScrollHandler: (on) => (event) => on(event.nativeEvent),
    useFrameCallback: (each) => {
      frames.each = each;
      return { setActive: (on) => (frames.isActive = on) };
    },
    withTiming: same_,
    withSpring: same_,
    withRepeat: same_,
    cancelAnimation() {},
    runOnJS: run,
    runOnUI: run,
    scrollTo: (_ref, _x, y) => frames.scrolled.push(y),
  }));
  loadAppModule.stubModule("react-native-gesture-handler", {
    Gesture: {
      Pan: () => gestureOf("pan"),
      Tap: () => gestureOf("tap"),
      Race: (...gestures) => ({ gestures }),
    },
    // What it is around gets the gesture as a prop, for touch() to find.
    GestureDetector: ({ gesture, children }) => React.cloneElement(children, { gesture }),
    GestureHandlerRootView: "View",
  });
  loadAppModule.stubModule("react-native-svg", inert({ ...asIs(svg), default: "Svg", __esModule: true }));
}

/** What useFrameCallback was given, and where scrollTo went. */
const frames = { each: null, isActive: false, scrolled: [] };

// A gesture that remembers what it was told, by the name it was told with.
function gestureOf(kind) {
  const told = { kind };
  const gesture = new Proxy(told, {
    get: (_target, key) =>
      key in told ? told[key] : (value) => {
        told[key] = value ?? true;
        return gesture;
      },
  });

  return gesture;
}

// How far a finger may move before Android gives up a hold on it.
const HOLD_SLOP = 8;

/**
 * A finger on a node that has a gesture, as the phones have it: only what the code itself
 * asks for wins the touch. `rest(ms)` is that long without moving, half a second if nothing
 * is said. `lift(false)` is a touch the phone took away. A finger that has moved further than
 * Android allows a hold, with nobody having it, is the page's to scroll with (`scrolls`).
 */
function touch(node, { x = 100, y = 100, inside = 20 } = {}) {
  const { gesture } = node.props;
  const all = Array.isArray(gesture.gestures) ? gesture.gestures : [gesture];
  const told = (one, key) => (Object.keys(one).includes(key) ? one[key] : null);
  const failed = new Set();
  let active = null;
  let at = { x, y };
  let rested = 0;
  let strayed = false;
  const event = () => ({ absoluteX: at.x, absoluteY: at.y, x: 20, y: inside, numberOfTouches: 1 });
  const start = (one) => {
    if (!active && !failed.has(one)) {
      active = one;
      told(one, "onStart")?.(event());
    }
  };
  const down = (numberOfTouches) =>
    all.forEach((one) => {
      if (!failed.has(one)) {
        told(one, "onTouchesDown")?.({ ...event(), numberOfTouches }, { fail: () => failed.add(one), activate: () => start(one) });
      }
    });

  down(1);
  return {
    isActive: () => active !== null,
    scrolls: () => active === null && strayed,
    rest(ms = 500) {
      const after = (one) => told(one, "activateAfterLongPress");

      rested += ms;
      all
        .filter((one) => after(one) && after(one) <= rested)
        .sort((a, b) => after(a) - after(b))
        .forEach(start);
    },
    move(dx, dy) {
      at = { x: at.x + dx, y: at.y + dy };
      if (active) told(active, "onUpdate")?.(event());
      else if (Math.hypot(at.x - x, at.y - y) > HOLD_SLOP) {
        strayed = true;
        all.forEach((one) => failed.add(one));
      }
    },
    second: () => down(2),
    lift(success = true) {
      const taps = (one) => one.kind === "tap" && !failed.has(one) && rested <= (told(one, "maxDuration") ?? 500);
      const one = active ?? all.find(taps);

      if (one) told(one, "onEnd")?.(event(), success);
    },
  };
}

const same = (a, b) => a && b && a.length === b.length && a.every((one, at) => Object.is(one, b[at]));

/**
 * -> { nodes(), text(), layout({ width, height }) }. A node's `where` is its place in the
 * tree: the same place in two drawings is the same view on the phone.
 *
 * Something that cannot be drawn is an error here, also when the app catches it and shows
 * something else instead. A test about just that says `mayFail`.
 */
function drawTree(element, { mayFail = false } = {}) {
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
      const node = { type, props, style: flatten(typeof props.style === "function" ? props.style({ pressed: false }) : props.style), parent, where: `${where}/${type}` };

      nodes.push(node);
      draw(props.children, `${where}/${type}`, node);
    } else if (type === React.Fragment) {
      draw(props.children, `${where}/f`, parent);
    } else if (typeof type === "function" && type.prototype?.isReactComponent) {
      const here = `${where}/${type.name}`;
      const one = new type(props);
      const [drawn, parts] = [nodes.length, effects.length];

      try {
        draw(one.render(), here, parent);
      } catch (error) {
        // What a class that catches does in React: what it had drawn goes, and it draws again.
        if (!type.getDerivedStateFromError || !mayFail) throw error;
        nodes.length = drawn;
        effects.length = parts;
        one.state = { ...one.state, ...type.getDerivedStateFromError(error) };
        one.componentDidCatch?.(error);
        draw(one.render(), here, parent);
      }
    } else if (typeof type === "function") {
      const here = `${where}/${type.name}`;

      if (!kept.has(here)) kept.set(here, []);

      const before = [hooks, at];

      hooks = kept.get(here);
      at = 0;
      let drawn;

      try {
        drawn = type(props);
      } finally {
        [hooks, at] = before;
      }

      draw(drawn, here, parent);
    } else if (type?.type || type?.render) {
      draw({ type: type.type ?? ((given) => type.render(given, null)), props }, where, parent);
    } else {
      // A context's provider: the context itself in React 19.
      const context = type?._context ?? type;
      const before = contexts;

      contexts = new Map(contexts).set(context, props.value);
      try {
        draw(props.children, `${where}/c`, parent);
      } finally {
        contexts = before;
      }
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

module.exports = { React, drawTree, frames, inert, stubReactNative, touch };
