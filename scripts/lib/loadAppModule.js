// Loads a real application module in plain Node, so a test script can exercise
// it instead of reading it as text.
//
// The existing test scripts import a source file through a base64 data: URL,
// which only works for a module with no imports of its own. Anything that
// imports a util or uses a path alias could not be tested at all - which is a
// large part of why the sync engine had no coverage.
//
// This compiles on demand with the project's own Babel setup, so aliases and
// ESM resolve the same way they do in the app.

const fs = require("fs");
const path = require("path");
const Module = require("module");
const { createRequire } = require("module");

const root = path.resolve(__dirname, "..", "..");
const projectRequire = createRequire(path.join(root, "package.json"));
const babel = projectRequire("@babel/core");

const babelConfig = require(path.join(root, "babel.config.js"))({
  cache: () => {},
});
const moduleResolver = (babelConfig.plugins ?? []).find(
  (plugin) => Array.isArray(plugin) && plugin[0] === "module-resolver"
);

const EXTENSIONS = [".js", ".json"];
const cache = new Map();
let followsDynamicImports = false;

// `await import("./x")` as a require through this loader. Off by default:
// Node gets those as they are and fails to load them, which is what keeps the
// background uploads out of most tests.
function dynamicImportToRequire({ types: t, template }) {
  const build = template.expression("Promise.resolve().then(() => require(SOURCE))");
  const replace = (path, source) => path.replaceWith(build({ SOURCE: t.cloneNode(source) }));

  return {
    visitor: {
      CallExpression(path) {
        if (path.node.callee.type === "Import") replace(path, path.node.arguments[0]);
      },
      ImportExpression(path) {
        replace(path, path.node.source);
      },
    },
  };
}
// Stand-ins for packages a test wants to drive rather than avoid - a fake
// secure store, say. Keyed by the specifier the module imports.
const stubs = new Map();
// The compiled source per file. It does not depend on the stubs, so a test that
// loads the app several times compiles it once.
const compiledCode = new Map();

function resolveFile(target) {
  if (fs.existsSync(target) && fs.statSync(target).isFile()) return target;

  for (const extension of EXTENSIONS) {
    if (fs.existsSync(target + extension)) return target + extension;
  }

  const index = path.join(target, "index.js");

  return fs.existsSync(index) ? index : null;
}

function transform(file) {
  const key = `${followsDynamicImports}:${file}`;

  if (compiledCode.has(key)) return compiledCode.get(key);

  const source = fs.readFileSync(file, "utf8");
  const { code } = babel.transformSync(source, {
    filename: file,
    babelrc: false,
    configFile: false,
    plugins: [
      moduleResolver,
      ...(followsDynamicImports ? [dynamicImportToRequire] : []),
      // The barrels (Services/index.js, Repository/index.js) are
      // `export * as x from`, which the app's preset transforms and the
      // CommonJS plugin alone refuses. Without it nothing that imports a
      // barrel - any service - could be loaded here.
      projectRequire.resolve("@babel/plugin-transform-export-namespace-from"),
      // `await import("./x")`, which the services use against import cycles, is
      // left as it is by the CommonJS plugin, and a compiled module cannot run
      // it. The same require as a static import, a tick later.
      ({ template }) => ({
        visitor: {
          CallExpression(callPath) {
            if (callPath.node.callee.type !== "Import") return;

            callPath.replaceWith(
              template.expression("Promise.resolve().then(() => require(SOURCE))")({
                SOURCE: callPath.node.arguments[0],
              })
            );
          },
        },
      }),
      projectRequire.resolve("@babel/plugin-transform-modules-commonjs"),
      // A pure module may sit behind a barrel that also exports a component -
      // Utils/dateUtils.js imports from @localization, whose index re-exports
      // the provider. The JSX has to parse; it never renders here.
      projectRequire.resolve("@babel/plugin-transform-react-jsx"),
    ],
  });

  compiledCode.set(key, code);

  return code;
}

function compile(file) {
  if (cache.has(file)) return cache.get(file).exports;

  const code = transform(file);
  const compiled = new Module(file, null);
  compiled.filename = file;
  compiled.paths = Module._nodeModulePaths(path.dirname(file));
  cache.set(file, compiled);

  // Anything the module pulls in that is not ours - react-native, expo-sqlite -
  // is replaced by an inert stub. A pure module never touches them; one that
  // does will fail loudly rather than quietly using a half-real dependency.
  compiled.require = (specifier) => {
    if (specifier.startsWith(".") || specifier.startsWith("/")) {
      const resolved = resolveFile(path.resolve(path.dirname(file), specifier));

      if (!resolved) throw new Error(`Cannot resolve ${specifier} from ${file}`);

      return compile(resolved);
    }

    if (stubs.has(specifier)) {
      return stubs.get(specifier);
    }

    try {
      return projectRequire(specifier);
    } catch {
      return new Proxy(
        {},
        {
          get() {
            throw new Error(
              `${file} reached for "${specifier}" at test time; this loader only handles pure modules`
            );
          },
        }
      );
    }
  };

  compiled._compile(code, file);

  return compiled.exports;
}

/** `loadAppModule("src/Services/cloudSync/cloudSyncFields.js")` */
function loadAppModule(relativePath) {
  const file = resolveFile(path.join(root, relativePath));

  if (!file) throw new Error(`No such module: ${relativePath}`);

  return compile(file);
}

/**
 * Replaces a package with a test double for every module loaded afterwards.
 * Call it before loadAppModule; the compiled-module cache is cleared so a
 * module already loaded without the stub is rebuilt with it.
 */
loadAppModule.stubModule = function stubModule(specifier, replacement) {
  stubs.set(specifier, replacement);
  cache.clear();
};

/** For a test that runs a service reaching another with `await import(...)`. */
loadAppModule.followDynamicImports = function followDynamicImports() {
  followsDynamicImports = true;
  cache.clear();
};

module.exports = loadAppModule;
