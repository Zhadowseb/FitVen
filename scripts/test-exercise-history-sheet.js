// The history sheet of an exercise in a running strength workout: what it
// reads, how it is laid out, and when it opens tall, short or not yet.
//
// The queries and the service run for real against the real schema in an
// in-memory SQLite. The hook behind the sheet runs for real too, on a small
// stand-in for React's hooks; nothing is drawn here.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
const loadAppModule = require("./lib/loadAppModule");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");
const ROW =
  "src/Pages/WorkoutPage/WorkoutTypes/Resistance/Components/ExerciseList/Components/ExerciseRow";

/* ------------------------------------------------------- a small React -- */

// Enough of React's hooks to run one custom hook: state, refs, memo and
// effects, drawn again until nothing changes.
function runHook(useHook) {
  const cells = [];
  let cursor = 0;
  let dirty = false;
  let unmounted = false;
  let effects = [];
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  const memo = (make, deps) => {
    const cell = (cells[cursor++] ??= {});

    if (!same(cell.deps, deps)) {
      cell.value = make();
      cell.deps = deps;
    }

    return cell.value;
  };

  const react = {
    useState(initial) {
      const cell = (cells[cursor++] ??= { value: initial });

      cell.set ??= (next) => {
        if (!Object.is(next, cell.value)) {
          cell.value = next;
          dirty = true;
        }
      };

      return [cell.value, cell.set];
    },
    useRef: (initial) => (cells[cursor++] ??= { current: initial }),
    useMemo: memo,
    useCallback: (callback, deps) => memo(() => callback, deps),
    useEffect(run, deps) {
      const cell = (cells[cursor++] ??= {});

      if (!same(cell.deps, deps)) {
        cell.deps = deps;
        effects.push(() => {
          cell.cleanup?.();
          cell.cleanup = run();
        });
      }
    },
  };
  const view = { current: null, history: [], props: null };

  view.render = (props = view.props) => {
    view.props = props;

    do {
      dirty = false;
      cursor = 0;
      effects = [];
      view.current = useHook(react, props);
      view.history.push(view.current);
      effects.forEach((effect) => effect());
    } while (dirty);

    return view.current;
  };
  // Until what is under way has landed, drawing as the state changes.
  view.settle = async (ms = 0) => {
    const until = Date.now() + ms;

    for (let turn = 0; turn < 20 || Date.now() < until; turn += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1));

      if (dirty && !unmounted) {
        view.render();
      }
    }

    return view.current;
  };
  view.unmount = () => {
    unmounted = true;
    cells.forEach((cell) => cell.cleanup?.());
  };

  return view;
}

/* ----------------------------------------------------- the real service -- */

const inert = new Proxy(function () {}, { get: () => inert, apply: () => inert });
let react = null;

loadAppModule.stubModule("react", {
  createContext: () => ({}),
  useCallback: (...args) => react.useCallback(...args),
  useEffect: (...args) => react.useEffect(...args),
  useMemo: (...args) => react.useMemo(...args),
  useRef: (...args) => react.useRef(...args),
  useState: (...args) => react.useState(...args),
});
loadAppModule.stubModule("@supabase/supabase-js", {
  createClient: () => ({ auth: { onAuthStateChange: () => {} }, from: () => inert }),
  processLock: () => {},
});
loadAppModule.stubModule("react-native", {
  Platform: { OS: "android", Version: 34, select: (options) => options.android ?? options.default },
  AppState: { currentState: "active", addEventListener: () => ({ remove() {} }) },
  Keyboard: { dismiss: () => {} },
  NativeModules: {},
});
loadAppModule.stubModule("@react-native-async-storage/async-storage", {
  __esModule: true,
  default: {
    getItem: async () => null,
    setItem: async () => {},
    removeItem: async () => {},
    getAllKeys: async () => [],
    multiRemove: async () => {},
  },
});
loadAppModule.stubModule("expo-location", { Accuracy: {} });
loadAppModule.stubModule("expo-notifications", {
  setNotificationHandler: () => {},
  AndroidImportance: {},
});
loadAppModule.stubModule("expo-constants", { default: {} });
loadAppModule.stubModule("react-native-url-polyfill/auto", {});
loadAppModule.stubModule("expo-sqlite/localStorage/install", {});
loadAppModule.stubModule("expo-secure-store", {});

const service = loadAppModule("src/Services/weightliftingService.js");
const table = loadAppModule("src/Utils/exerciseHistoryTable.js");
const { setLanguage } = loadAppModule("src/Localization/i18n.js");
const { programSchemaSql } = loadAppModule("src/Database/schema/program.js");
const { weightliftingSchemaSql } = loadAppModule("src/Database/schema/weightlifting.js");

setLanguage?.("en");

/* ----------------------------------------------------------- the phone -- */

function openPhone() {
  const raw = new DatabaseSync(":memory:");

  raw.exec(programSchemaSql);
  raw.exec(weightliftingSchemaSql);
  // The indexes a phone has on the tables read here come from db.js.
  for (const [index] of read("src/Database/db.js").matchAll(
    /CREATE INDEX IF NOT EXISTS \w+\s+ON (?:Exercise_Instance|"Set"|Workout_Type_Instance)\([^)]*\);/g
  )) {
    raw.exec(index);
  }

  const statements = [];
  const db = {
    getAllAsync: async (sql, params = []) => {
      statements.push(sql);
      return raw.prepare(sql).all(...params);
    },
    getFirstAsync: async (sql, params = []) => {
      statements.push(sql);
      return raw.prepare(sql).get(...params) ?? null;
    },
  };
  let nextId = 1;

  // One workout with one exercise in it. Dates in either spelling.
  const workout = ({ date, name = "Cable Row", mode = null, sets = [] }) => {
    const id = nextId++;

    raw.prepare("INSERT INTO Day (day_id, date, Weekday) VALUES (?, ?, 'Monday')").run(id, date);
    raw
      .prepare("INSERT INTO Workout_Type_Instance (workout_id, day_id, date, done) VALUES (?, ?, ?, 1)")
      .run(id, id, date);
    raw
      .prepare(
        "INSERT INTO Exercise_Instance (exercise_instance_id, workout_type_instance_id, exercise_name, weight_mode) VALUES (?, ?, ?, ?)"
      )
      .run(id, id, name, mode);
    sets.forEach(([weight, reps, extra = {}], index) => {
      raw
        .prepare(
          `INSERT INTO "Set" (exercise_instance_id, set_number, weight, reps, done, failed, set_type, personal_record)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          index + 1,
          weight,
          reps,
          extra.done ?? 1,
          extra.failed ?? 0,
          extra.type ?? "working",
          extra.record ? 1 : 0
        );
    });

    return id;
  };

  return { raw, db, workout, statements };
}

const isoDay = (daysAgo) => {
  const date = new Date();

  date.setHours(12, 0, 0, 0);
  date.setDate(date.getDate() - daysAgo);

  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part) => String(part).padStart(2, "0"))
    .join("-");
};

/* ------------------------------------- how long ago, on one line of 74 -- */

{
  // Roboto Bold, the date column's own letters: their width in 1/1000 of the
  // text size.
  const LETTERS = { " ": 249, "j": 260, "il": 264, "í": 272, ".": 290, "r": 367, "y": 503, "v": 506, "s": 514, "c": 521, "akå": 535, "e": 540, "hu": 560, "n": 561, "do": 564, "g": 571, "0123456789": 574, "T": 620, "w": 734, "m": 866, "MW": 875 };
  const widthOf = (text) =>
    [...text].reduce((sum, letter) => {
      const [, width] = Object.entries(LETTERS).find(([letters]) => letters.includes(letter)) ?? [];

      assert.ok(width, `the width of "${letter}" is not known: ${text}`);
      return sum + width;
    }, 0) * 0.011;
  const dates = loadAppModule("src/Utils/dateUtils.js");
  const now = new Date(2026, 11, 24, 12).getTime();
  const ago = (days) => new Date(2026, 11, 24 - days, 12).getTime();
  const { dateWidth } = table.historyLayout(328, 1);

  for (const language of ["en", "da", "de", "es", "fr", "nb", "sv"]) {
    setLanguage(language);

    for (const days of [2, 6, 7, 21, 30, 31, 60, 299, 400, 2990]) {
      const short = dates.formatRelativeDayShort(ago(days), now);

      // The Spanish months are half a point over and drawn that much smaller.
      assert.ok(widthOf(short) <= dateWidth * 1.02, `${language}: "${short}" takes two lines`);
      assert.match(short, /\d/);
    }
  }

  setLanguage("da");
  assert.strictEqual(dates.formatRelativeDayShort(ago(31), now), "1 md. siden");
  assert.strictEqual(dates.formatRelativeDayShort(ago(400), now), "13 mdr. siden");
  // The feed and the trophy room, and the screen reader here, say it in full.
  assert.strictEqual(dates.formatRelativeDay(ago(400), now), "13 måneder siden");
  assert.match(
    read(`${ROW}/ExerciseHistorySheet.js`),
    /accessibilityLabel=\{session\.relativeLabelFull\}\s+numberOfLines=\{1\}\s+adjustsFontSizeToFit/
  );
  setLanguage("en");
}

/* ----------------------------------------------------------- the layout -- */

{
  const phone = table.historyLayout(328, 1);

  assert.deepStrictEqual(
    { columns: phone.columns, stacked: phone.stacked, date: phone.dateWidth },
    { columns: 3, stacked: false, date: 74 },
    "a 360 point phone is not laid out as drawn"
  );
  assert.strictEqual(table.historyLayout(288, 1).columns, 3, "a 320 point phone lost its third set");
  assert.ok(table.historyLayout(328, 1.2).columns < 3, "larger text is squeezed into three columns");
  assert.strictEqual(table.historyLayout(328, 1.5).stacked, true);

  for (const width of [288, 328, 380, 600, 900]) {
    for (const scale of [0.85, 1, 1.15, 1.3, 1.6, 2, 3]) {
      const layout = table.historyLayout(width, scale);
      const used =
        layout.columns * layout.cellWidth +
        (layout.columns - 1) * table.HISTORY_CELL_GAP +
        (layout.stacked ? 0 : layout.dateWidth + table.HISTORY_CELL_GAP);

      assert.ok(layout.columns >= 1 && used <= width, `the sets run off a ${width} wide list at ${scale}`);
    }
  }
}

(async () => {
  /* --------------------------------------------------------- the pages -- */
  {
    const { db, workout } = openPhone();
    const old = workout({ date: "03.02.2025", sets: [[40, 10], [42.5, 8, { record: true }]] });
    const sameDayA = workout({ date: "2026-01-05", sets: [[45, 10], [45, 9], [45, 8], [42.5, 10], [40, 12]] });
    const sameDayB = workout({ date: "05.01.2026", sets: [[45, 6]] });

    workout({ date: "2026-01-06", sets: [[20, 10, { type: "warmup" }]] });
    workout({ date: "2026-01-07", sets: [[60, 3, { failed: 1 }], [60, 3, { done: 0 }]] });
    workout({ date: "2026-01-08", name: "Lat Pulldown", sets: [[70, 10]] });

    const perSide = workout({
      date: "2026-01-09",
      name: "cable row",
      mode: "per_side",
      sets: [[10, 10, { type: "warmup" }], [22.5, 10], [25, 8]],
    });
    const now = workout({ date: "2026-01-12", sets: [[47.5, 5]] });
    const target = { exerciseId: now, exerciseName: "Cable Row" };
    const all = await service.getExerciseHistoryPage(db, target);

    assert.deepStrictEqual(
      all.sessions.map((session) => session.id),
      [perSide, sameDayB, sameDayA, old],
      "the sessions are not every earlier time, newest first, without today's"
    );
    assert.strictEqual(all.hasMore, false);
    assert.strictEqual(all.sessions[2].sets.length, 5, "a day with five sets does not show all five");
    assert.deepStrictEqual(all.sessions[0].sets.map((set) => set.weight), [22.5, 25], "a warm-up is shown");
    assert.strictEqual(all.sessions[0].weightMode, "per_side", "per side is not said about the session");
    assert.deepStrictEqual(all.sessions[3].sets.map((set) => set.personalRecord), [false, true]);
    assert.ok(all.sessions.every((session) => session.dateLabel !== "--" && session.relativeLabel && session.relativeLabelFull));

    // Page by page is the same list, two sessions on one day included.
    const paged = [];

    for (let offset = 0; ; offset += 1) {
      const page = await service.getExerciseHistoryPage(db, { ...target, limit: 1, offset });

      paged.push(...page.sessions.map((session) => session.id));
      assert.strictEqual(page.hasMore, offset < 3, `page ${offset} is wrong about there being more`);

      if (!page.hasMore) break;
    }

    assert.deepStrictEqual(paged, all.sessions.map((session) => session.id));
    assert.deepStrictEqual(
      table.appendHistorySessions(all.sessions.slice(0, 2), all.sessions.slice(1)).map(({ id }) => id),
      paged,
      "a session read twice is listed twice"
    );

    // Last time's weight for the weight bar, in the mode it is asked for in.
    assert.strictEqual(table.lastHistoryWeight(all.sessions, "per_side"), 25);
    assert.strictEqual(table.lastHistoryWeight(all.sessions, "total"), 50);
    assert.strictEqual(table.lastHistoryWeight([], "total"), null);
  }

  /* ------------------------------------------------------ the best lift -- */
  {
    const { raw, db, workout } = openPhone();

    assert.strictEqual(await service.getBestLift(db, "Cable Row"), null);

    workout({ date: "2025-03-04", sets: [[60, 5], [60, 6]] });
    workout({ date: "10.03.2025", mode: "per_side", sets: [[30, 6]] });
    workout({ date: "2025-03-20", sets: [[80, 2, { type: "warmup" }], [70, 4, { type: "drop" }], [90, 1, { failed: 1 }]] });

    const old = await service.getHeaviestLift(db, "Cable Row");
    const best = await service.getBestLift(db, "Cable Row");

    assert.deepStrictEqual(
      { weight: best.weight, reps: best.reps, weightMode: best.weightMode },
      old,
      "Best is another number than the one the app showed"
    );
    assert.deepStrictEqual({ weight: best.weight, reps: best.reps }, { weight: 60, reps: 6 });
    assert.match(best.dateLabel, /4\.3\.2025$/, "Best is not dated to the first day it was lifted, with its year");

    // The same lift in the other weight mode keeps its day.
    raw.prepare("INSERT INTO Exercise (name, weight_mode) VALUES ('Cable Row', 'per_side')").run();

    const switched = await service.getBestLift(db, "Cable Row");

    assert.deepStrictEqual(
      [switched.weight, switched.weightMode, switched.dateLabel],
      [30, "per_side", best.dateLabel]
    );

    workout({ date: isoDay(0), sets: [[65, 3]] });
    assert.doesNotMatch(
      (await service.getBestLift(db, "Cable Row")).dateLabel,
      new RegExp(`${new Date().getFullYear()}$`),
      "a lift from this year carries the year"
    );
  }

  /* ------------------------------------------------------ the first time -- */
  {
    const { db, workout } = openPhone();
    const pullUps = workout({ date: "2026-01-02", name: "Pull-up", sets: [[null, 8], [0, 7]] });

    workout({ date: "2026-01-03", name: "Plank", sets: [[null, null]] });
    workout({ date: "2026-01-04", name: "Curl", sets: [[20, 10, { done: 0 }]] });

    const asked = async (exerciseName) => {
      const exerciseId = workout({ date: "2026-01-10", name: exerciseName, sets: [[10, 10]] });
      const target = { exerciseId, exerciseName };

      return {
        page: await service.getExerciseHistoryPage(db, target),
        elsewhere: await service.hasDoneExerciseElsewhere(db, target),
      };
    };
    const bodyweight = await asked("Pull-up");

    assert.deepStrictEqual(
      bodyweight.page.sessions.map(({ id, sets }) => [id, sets.map(({ weight, reps }) => [weight, reps])]),
      [[pullUps, [[0, 8], [0, 7]]]],
      "an exercise done without a weight has no history"
    );
    assert.strictEqual(table.lastHistoryWeight(bodyweight.page.sessions, "total"), null);

    const plank = await asked("Plank");

    assert.deepStrictEqual([plank.page.sessions.length, plank.elsewhere], [0, true], "a plank is called new");

    const curl = await asked("Curl");

    assert.deepStrictEqual([curl.page.sessions.length, curl.elsewhere], [0, false], "a planned set counts as done");
  }

  /* ----------------------------------------------------------- the sheet -- */
  {
    loadAppModule.stubModule("src/Services/index.js", { weightliftingService: service });

    const hooks = loadAppModule(`${ROW}/useExerciseHistorySheet.js`);
    const mount = (db, props) => {
      const view = runHook((hooksOfReact, current) => {
        react = hooksOfReact;
        return hooks.default(db, current);
      });

      view.render({ isCardOpen: true, exerciseName: "Cable Row", ...props });

      return view;
    };

    const phone = openPhone();
    const ids = [];

    for (let index = 0; index < 45; index += 1) {
      ids.unshift(phone.workout({ date: isoDay(400 - index * 7), sets: [[40 + index, 10]] }));
    }

    const now = phone.workout({ date: isoDay(0), sets: [] });
    const view = mount(phone.db, { exerciseId: now });

    await view.settle();
    assert.strictEqual(phone.statements.length, 0, "the history is read before anybody asks for it");
    assert.strictEqual(view.current.visible, false);

    view.current.open();
    await view.settle();
    assert.deepStrictEqual([view.current.visible, view.current.isShort], [true, false]);
    assert.strictEqual(view.current.sessions.length, 20, "the first page is not one page");
    assert.strictEqual(view.current.best.weight, 84);
    assert.ok(
      view.history.filter((state) => state.visible).every((state) => state.sessions.length > 0),
      "the sheet was on screen before its sessions"
    );

    view.current.loadMore();
    view.current.loadMore();
    await view.settle();
    assert.strictEqual(view.current.sessions.length, 40, "the end of the list was read twice, or not at all");

    // Closed, the sessions stay for the weight bar; opened again they are
    // there at once, as far down as before, with what is new.
    view.current.close();
    await view.settle();
    assert.strictEqual(view.current.visible, false);
    assert.strictEqual(table.lastHistoryWeight(view.current.sessions, "total"), 84);

    phone.raw.prepare('UPDATE "Set" SET weight = 99 WHERE exercise_instance_id = ?').run(ids[0]);
    view.current.open();
    view.current.loadMore(); // The list's end is in sight while it is read again.
    view.render();
    assert.deepStrictEqual([view.current.visible, view.current.sessions.length], [true, 40]);
    await view.settle();
    assert.strictEqual(view.current.best.weight, 99, "a record set since is not the best");
    assert.deepStrictEqual(view.current.sessions.map(({ id }) => id), ids, "pages were lost or doubled");
    assert.strictEqual(view.current.hasMore, false);

    // After a switch of weight mode the old best is never on screen.
    view.current.close();
    view.current.forgetBest();
    view.current.open();
    view.render();
    assert.strictEqual(view.current.visible, false, "the best from before the switch is shown");
    await view.settle();
    assert.strictEqual(view.current.visible, true);

    // Folding the card takes the sheet with it.
    view.render({ ...view.props, isCardOpen: false });
    assert.strictEqual(view.current.visible, false);
    view.unmount();

    // Never done: a short sheet, once that is known.
    const fresh = mount(phone.db, {
      exerciseId: phone.workout({ date: isoDay(0), name: "Cable Fly" }),
      exerciseName: "Cable Fly",
    });

    fresh.current.open();
    await fresh.settle();
    assert.deepStrictEqual(
      [fresh.current.visible, fresh.current.isShort, fresh.current.isFirstTime],
      [true, true, true]
    );
    fresh.unmount();

    // A slow phone: tall and loading, and it stays tall whatever comes.
    // The read waits until the test lets it through.
    let letThrough;
    let gate;
    const shut = () => {
      gate = new Promise((resolve) => {
        letThrough = resolve;
      });
    };
    const slowDb = {
      getAllAsync: async (...args) => {
        await gate;
        return phone.db.getAllAsync(...args);
      },
      getFirstAsync: phone.db.getFirstAsync,
    };
    const slow = mount(slowDb, { exerciseId: 999999, exerciseName: "Cable Fly" });

    shut();
    slow.current.open();
    await slow.settle(300);
    assert.deepStrictEqual([slow.current.visible, slow.current.isShort, slow.current.isLoading], [true, false, true]);
    letThrough();
    await slow.settle(50);
    assert.deepStrictEqual([slow.current.isShort, slow.current.isLoading], [false, false], "the sheet changed size");

    // Closed while it was still being read, it does not come up by itself.
    slow.current.close();
    shut();
    slow.current.open();
    slow.current.close();
    await slow.settle(300);
    letThrough();
    await slow.settle(50);
    assert.strictEqual(slow.current.visible, false, "a closed sheet opened itself");
    slow.unmount();

    // A failed read says so, and can be tried again.
    let broken = true;
    const failing = mount(
      {
        getAllAsync: async (...args) => {
          if (broken) throw new Error("read failed on purpose");
          return phone.db.getAllAsync(...args);
        },
        getFirstAsync: phone.db.getFirstAsync,
      },
      { exerciseId: now }
    );
    const { error } = console;

    console.error = () => {};
    failing.current.open();
    await failing.settle();
    console.error = error;
    assert.deepStrictEqual([failing.current.visible, failing.current.hasError], [true, true]);
    assert.strictEqual(failing.current.isFirstTime, false, "a failed read is called the first time");
    broken = false;
    failing.current.retry();
    await failing.settle();
    assert.deepStrictEqual([failing.current.hasError, failing.current.sessions.length], [false, 20]);
    failing.unmount();
  }

  /* --------------------------------------------------------- many years -- */
  {
    const { raw, db, workout } = openPhone();

    raw.exec("BEGIN");
    for (let index = 0; index < 1500; index += 1) {
      const sets = Array.from({ length: 5 }, () => [50, 8]);

      workout({ date: isoDay(1500 - index), sets });
      workout({ date: isoDay(1500 - index), name: "Bench press", sets });
    }
    raw.exec("COMMIT");

    const started = process.hrtime.bigint();
    const page = await service.getExerciseHistoryPage(db, { exerciseId: -1, exerciseName: "Cable Row" });

    await service.getBestLift(db, "Cable Row");

    const took = Number(process.hrtime.bigint() - started) / 1e6;

    assert.strictEqual(page.sessions.length, 20);
    assert.ok(took < 5000, `1500 sessions took ${Math.round(took)} ms to open`);
    console.log(`1500 sessions: the first page and the best lift in ${Math.round(took)} ms.`);
  }

  /* ---------------------------------------------------------- the wiring -- */
  {
    const row = read(`${ROW}/ExerciseRow.js`);
    const sheet = read(`${ROW}/ExerciseHistorySheet.js`);

    assert.ok(!/ExerciseHistoryPanel/.test(row), "the history still unfolds inside the card");
    assert.ok(/lastHistoryWeight\(historySheet\.sessions/.test(row), "the weight bar lost last time's weight");
    assert.ok(/scroll=\{sheet\.isShort\}/.test(sheet), "the list sits inside the sheet's own ScrollView");
  }

  console.log("Exercise history sheet: pages, the best lift, the first time and the opening passed.");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
