// Just enough of React to run real screens in plain Node: there is no renderer among
// the packages. State, effects, context, class components that catch errors, and the
// one thing worth testing with it - what is kept and what starts over when the tree
// changes. It draws nothing: a test reads the tree and presses what is in it.
//
//   const mini = createMiniReact();
//   loadAppModule.stubModule("react", mini.react);
//   global.React = mini.react;               // the JSX the loader compiles
//   const app = mini.mount(() => React.createElement(App));
//   await app.settle();
//   app.find((node) => node.type === "Text");

const Fragment = Symbol("Fragment");
const FORWARD = Symbol("forwardRef");
const MEMO = Symbol("memo");

function createMiniReact() {
  let current = null;
  let schedule = () => {};
  const values = new Map();

  const sameDeps = (a, b) =>
    Boolean(a && b) && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

  function hook(create) {
    const index = current.next++;

    if (!(index in current.hooks)) current.hooks[index] = create();
    return current.hooks[index];
  }

  function useState(initial) {
    const own = current;
    const slot = hook(() => {
      const made = { value: typeof initial === "function" ? initial() : initial };

      made.set = (next) => {
        const value = typeof next === "function" ? next(made.value) : next;

        if (own.gone || Object.is(value, made.value)) return;
        made.value = value;
        schedule();
      };
      return made;
    });

    return [slot.value, slot.set];
  }

  function useMemo(make, deps) {
    const slot = hook(() => ({}));

    if (!sameDeps(slot.deps, deps)) Object.assign(slot, { value: make(), deps });
    return slot.value;
  }

  function useEffect(run, deps) {
    const slot = hook(() => ({ isEffect: true }));

    if (!sameDeps(slot.deps, deps)) Object.assign(slot, { pending: run, deps });
  }

  function createContext(value) {
    const context = { value };

    context.Provider = ({ value: given, children }) => ({ context, given, children });
    return context;
  }

  class Component {
    constructor(props) {
      this.props = props;
    }

    setState(next) {
      this.state = { ...this.state, ...(typeof next === "function" ? next(this.state) : next) };
      schedule();
    }
  }

  const react = {
    Fragment,
    Component,
    PureComponent: Component,
    createContext,
    createElement: (type, props, ...children) => ({
      type,
      key: props?.key ?? null,
      props: {
        ...props,
        ...(children.length > 0 && { children: children.length === 1 ? children[0] : children }),
      },
    }),
    forwardRef: (render) => ({ [FORWARD]: render }),
    memo: (type) => ({ [MEMO]: type }),
    isValidElement: (value) => Boolean(value?.type),
    lazy: () => () => null,
    useState,
    useReducer: (reduce, initial) => {
      const [state, set] = useState(initial);

      return [state, (action) => set((before) => reduce(before, action))];
    },
    useMemo,
    useCallback: (run, deps) => useMemo(() => run, deps),
    useRef: (value) => hook(() => ({ current: value })),
    useEffect,
    useLayoutEffect: useEffect,
    useContext: (context) => (values.get(context) ?? [context.value]).at(-1),
    useId: () => hook(() => ({ id: `:${Math.random()}:` })).id,
    useSyncExternalStore: (subscribe, read) => {
      const [, redraw] = useState(0);

      useEffect(() => subscribe(() => redraw((count) => count + 1)), [subscribe]);
      return read();
    },
  };

  react.default = react;
  react.__esModule = true;

  function mount(root) {
    let instances = new Map();
    let tree = null;
    let isDirty = false;

    function draw(element, path, seen) {
      if (Array.isArray(element)) {
        return element.flatMap((child, i) => draw(child, `${path}/${child?.key ?? i}`, seen));
      }

      if (element === null || element === undefined || typeof element === "boolean") return [];
      if (typeof element !== "object") return [String(element)];

      const { key, props } = element;
      let { type } = element;

      // A stand-in that answers everything with itself would go round for ever.
      for (let depth = 0; type?.[MEMO]; depth += 1) {
        if (depth > 10) throw new Error("A stand-in for a package is drawn as a component");
        type = type[MEMO];
      }
      if (type?.[FORWARD]) type = type[FORWARD];
      if (type === Fragment) return draw(props.children, `${path}/f`, seen);

      if (typeof type !== "function") {
        return [{ type, props, children: draw(props.children, `${path}/${String(type)}`, seen) }];
      }

      const at = `${path}/${type.name}${key === null ? "" : `#${key}`}`;
      const before = instances.get(at);
      const own = before?.type === type ? before : { type, hooks: [] };

      own.next = 0;
      seen.set(at, own);

      if (type.prototype instanceof Component) return drawClass(own, type, props, at, seen);

      const last = current;
      let made;

      current = own;
      try {
        made = type(props);
      } finally {
        current = last;
      }

      if (!made?.context) return draw(made, at, seen);

      const stack = values.get(made.context) ?? [made.context.value];

      values.set(made.context, [...stack, made.given]);
      try {
        return draw(made.children, at, seen);
      } finally {
        values.set(made.context, stack);
      }
    }

    function drawClass(own, type, props, at, seen) {
      const it = (own.instance ??= new type(props));
      const derive = () => {
        it.props = props;
        it.state = { ...it.state, ...type.getDerivedStateFromProps?.(props, it.state ?? {}) };
      };

      derive();
      try {
        return draw(it.render(), at, seen);
      } catch (error) {
        if (!type.getDerivedStateFromError) throw error;
        it.state = { ...it.state, ...type.getDerivedStateFromError(error) };
        it.componentDidCatch?.(error);
        return draw(it.render(), at, seen);
      }
    }

    function redraw() {
      const seen = new Map();

      isDirty = false;
      tree = draw(root(), "", seen);

      for (const [at, own] of instances) {
        if (seen.get(at) !== own) {
          own.gone = true;
          own.hooks.forEach((slot) => slot.isEffect && slot.cleanup?.());
        }
      }

      instances = seen;

      for (const own of [...seen.values()].reverse()) {
        for (const slot of own.hooks) {
          if (slot.isEffect && slot.pending) {
            slot.cleanup?.();
            const run = slot.pending;

            slot.pending = null;
            slot.cleanup = run() ?? undefined;
          }
        }
      }
    }

    schedule = () => {
      isDirty = true;
    };

    function flush() {
      for (let count = 0; isDirty; count++) {
        if (count > 200) throw new Error("It never stops drawing");
        redraw();
      }
    }

    function* walk(nodes) {
      for (const node of nodes) {
        yield node;
        if (node.children) yield* walk(node.children);
      }
    }

    redraw();
    flush();

    const app = {
      get tree() {
        return tree;
      },
      flush,
      /** Lets everything that is on its way arrive, and draws it. `onDraw` sees each one. */
      async settle(ms = 0, onDraw) {
        const until = Date.now() + ms;

        do {
          for (let i = 0; i < 40; i++) {
            await new Promise((resolve) => setImmediate(resolve));
            flush();
            onDraw?.(app);
          }
        } while (Date.now() < until);
      },
      findAll: (test) => [...walk(tree)].filter((node) => typeof node === "object" && test(node)),
      find: (test) => app.findAll(test)[0] ?? null,
      text: () => [...walk(tree)].filter((node) => typeof node === "string").join("|"),
      unmount() {
        instances.forEach((own) => {
          own.gone = true;
          own.hooks.forEach((slot) => slot.isEffect && slot.cleanup?.());
        });
        instances = new Map();
        tree = [];
      },
    };

    return app;
  }

  return { react, mount };
}

module.exports = createMiniReact;
