// The header of an exercise card in a strength workout: a name on one line,
// where it is cut and hit, and that the row is the same folded and open.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const ROW =
  "src/Pages/WorkoutPage/WorkoutTypes/Resistance/Components/ExerciseList/Components/ExerciseRow";
const read = (file) => fs.readFileSync(path.resolve(__dirname, "..", ROW, file), "utf8");
const rule = loadAppModule(`${ROW}/exerciseNameRule.js`);

/* ------------------------------------------------- the row it stands in -- */
{
  for (const scale of [0.85, 1, 1.3, 2]) {
    const line = rule.NAME_LINE_HEIGHT * scale;

    const row = rule.nameRow(scale);

    assert.ok(row.height >= 32 && row.height >= line, "the name is taller than its row");
    assert.ok(Math.abs(row.paddingTop * 2 + line - row.height) < 0.001, "the name is off its row's middle");
  }

  assert.deepStrictEqual(rule.nameRow(1), { height: 32, paddingTop: 3.5 });
}

/* ---------------------------------------------------------- where it cuts -- */
{
  const name = "Standing calf raise";
  // Every letter 10 wide and the "…" 12.
  const widths = [...Array.from(name, () => 10), 12];

  assert.strictEqual(rule.cutName(name, widths, 100).start, "Standing");
  assert.strictEqual(rule.cutName(name, widths, 124).start, "Standing ca");
  assert.strictEqual(rule.cutName(name, widths, 114).start, "Standing c");
  assert.strictEqual(rule.cutName(name, widths, 104).start, "Standing", "a space is left hanging before the …");

  for (let width = 40; width < 200; width += 1) {
    const { start, middle } = rule.cutName(name, widths, width);

    assert.ok(name.startsWith(start) && start.length * 10 + 12 <= width, `too long for ${width}`);
    assert.strictEqual(middle, start.length * 10 + 6, "the … is not where it is said to be");

    // 44 wide, over the whole "…", and it stops before the dots.
    const area = rule.cutTouchArea({ start, middle }, width);

    assert.ok(area.width === 44 && area.left <= middle - 6 && area.left + 44 >= middle + 6);
    assert.ok(area.left + 44 <= Math.max(44, width + rule.NAME_GAP));
  }

  // Not known yet, or no use: the line cuts itself.
  assert.strictEqual(rule.cutName(name, widths, 0), null);
  assert.strictEqual(rule.cutName(name, [10, 10], 100), null, "widths of another name are used");
  assert.strictEqual(rule.cutName(name, widths, 10), null);
  assert.strictEqual(rule.cutName(name, widths, 1000), null);
  assert.strictEqual(rule.cutName("", [12], 100), null);
  // A letter is never cut in half.
  assert.strictEqual(rule.cutName("A💪💪💪", [10, 20, 20, 20, 12], 46).start, "A💪");
  assert.deepStrictEqual(rule.nameLetters("e\u0301a👨‍👩‍👧💪🏽"), ["e\u0301", "a", "👨‍👩‍👧", "💪🏽"]);
  assert.strictEqual(rule.nameLetters("Fjällräven").join(""), "Fjällräven");
}

/* ------------------------------------------------------- the note's badge -- */
{
  const { hasNoteText } = loadAppModule(`${ROW}/exerciseNoteRule.js`);

  for (const empty of [undefined, null, "", "   ", "\n \t\n"]) {
    assert.strictEqual(hasNoteText(empty), false, `${JSON.stringify(empty)} is called a note`);
  }

  for (const text of ["Slow on the way down", " x ", "0"]) {
    assert.strictEqual(hasNoteText(text), true);
  }

  const actions = read("ExerciseCardActions.js");

  assert.ok(/label=\{hasNote \? t\("workout\.note\.titleWritten"\) : t\("workout\.note\.title"\)\}/.test(actions), "a screen reader is not told of the note");
  assert.ok(/\{hasNote \? <NoteBadge/.test(actions));
  assert.ok(/hasNoteText\(noteDraft \?\? exerciseNote\)/.test(read("ExerciseRow.js")), "the badge waits for the save");

  // A single set's note button follows the same rule, on what is being written.
  const sheet = read("SetList/SetTypeSheet.js");

  assert.ok(/const hasNote = hasNoteText\(note\);/.test(sheet) && /\{hasNote \? \(\s+<NoteBadge/.test(sheet));
  assert.ok(/noteOpen && \{ backgroundColor: noteButton\.surface\.backgroundColor \}/.test(sheet), "an open note does not show on its icon");
  assert.ok(!/hitSlop/.test(sheet.slice(sheet.indexOf("styles.headerActions"), sheet.indexOf("{noteOpen ? ("))), "the note's and delete's touch areas reach into each other");

  for (const locale of ["en", "da", "de", "es", "fr", "nb", "sv"]) {
    const { setType } = loadAppModule(`src/Localization/locales/${locale}/workout.js`).default;

    assert.ok([setType.noteFor, setType.noteForWritten, setType.deleteSet].every((text) => text.includes("{label}")), `${locale}: a label does not say which set`);
    assert.ok(setType.noteForWritten.startsWith(setType.noteFor) && setType.noteForWritten !== setType.noteFor);
  }

  // The set row's own note icon, in the column that can be turned on.
  assert.ok(
    /case "note":\s+return hasNoteText\(set\.note\) \? \(\s+<TouchableOpacity\s+accessibilityRole="button"\s+accessibilityLabel=\{t\("workout\.note\.titleWritten"\)\}/.test(read("SetList/SetList.js")),
    "the set row shows an icon for a note of spaces, or one with no label"
  );

  for (const locale of ["en", "da", "de", "es", "fr", "nb", "sv"]) {
    const { note } = loadAppModule(`src/Localization/locales/${locale}/workout.js`).default;

    assert.ok(note.titleWritten.startsWith(note.title) && note.titleWritten !== note.title, `${locale}: the two labels sound the same`);
  }

  // It can be told from the button, the card and its own "!" in both themes.
  const { Colors } = loadAppModule("src/Resources/GlobalStyling/colors.js");
  const { contrastRatio } = loadAppModule("src/Utils/categoryFormat.js");

  // The buttons follow the accent, whatever it is: readable on every card, the
  // same for a note or none, and an open one told from a shut one.
  const colors = loadAppModule("src/Resources/GlobalStyling/colors.js");
  const { mixHexColors } = loadAppModule("src/Utils/colorMix.js");
  const { actionButtonColors } = loadAppModule(`${ROW}/actionButtonColors.js`);

  for (const accent of Object.keys(colors.AccentThemes)) {
    colors.applyAccentTheme(accent);

    for (const scheme of ["dark", "light"]) {
      const theme = colors.Colors[scheme];
      const shut = actionButtonColors(theme, false);
      const open = actionButtonColors(theme, true);
      const cards = {
        card: theme.cardBackground,
        done: mixHexColors(theme.background, theme.secondary, 0.07),
        record: mixHexColors(theme.background, scheme === "dark" ? "#F2C14E" : "#C08A12", 0.05),
      };

      assert.ok(shut.ink === theme.primaryText && open.ink === shut.ink, "the button is not in the accent");
      assert.deepStrictEqual(shut.surface, { backgroundColor: colors.withAlpha(theme.primary, 0.1), borderColor: colors.withAlpha(theme.primary, 0.35) });
      assert.deepStrictEqual(open.surface, { backgroundColor: colors.withAlpha(theme.primary, 0.24), borderColor: colors.withAlpha(theme.primary, 0.9) });

      for (const [name, card] of Object.entries(cards)) {
        for (const share of [0.1, 0.24]) {
          const ratio = contrastRatio(shut.ink, mixHexColors(card, theme.primary, share));

          assert.ok(ratio >= 3, `${accent}, ${scheme}, ${name}: the icon is ${ratio.toFixed(2)}:1`);
        }
      }

      // The word "Note" in a set's sheet, on the sheet's own colour.
      assert.ok(contrastRatio(shut.ink, mixHexColors(cards.card, theme.primary, 0.1)) >= 4.5, `${accent}, ${scheme}: the word is hard to read`);
      // The "!" on its yellow, which no accent changes.
      assert.ok(contrastRatio(theme.planned, scheme === "dark" ? theme.background : theme.title) >= 4.5);
    }
  }

  colors.applyAccentTheme("ember");

  assert.ok(contrastRatio(Colors.dark.planned, Colors.dark.cardBackground) >= 3);
  assert.ok(contrastRatio(Colors.light.planned, Colors.light.cardBackground) >= 3);
  assert.ok(contrastRatio(Colors.dark.planned, Colors.dark.background) >= 4.5);
  assert.ok(contrastRatio(Colors.light.planned, Colors.light.title) >= 4.5);
}

/* ------------------------------------------------------------- the wiring -- */
{
  const row = read("ExerciseRow.js");
  const name = read("ExerciseName.js");
  const actions = read("ExerciseCardActions.js");

  assert.ok(/accessibilityLabel=\{name\}/.test(name), "a screen reader gets the cut name");
  assert.ok(/onTextLayout=\{\(event\) => setIsCut\(event\.nativeEvent\.lines\.length > 1\)\}/.test(name), "whether the name is cut is guessed from a height");
  assert.ok(/onPress=\{showsFull \? .*setIsFull\(false\).* : onFold\}/.test(name), "a name with nothing more to show does not fold the card");
  assert.ok(/handleCardPress\(historySheet\.open\)/.test(row) && /handleCardPress\(toggleNotePanel\)/.test(row));
  assert.ok(!/headerMainExpanded|textAlign: "center"/.test(row + read("ExerciseRowStyle.js")), "the name moves as the card opens");
  assert.ok(/t\("workout\.note\.title"\)/.test(actions) && /t\("workout\.history\.title"\)/.test(actions));

  // The note lies on the card itself: no frame and no fill, also as a field.
  const panel = read("ExerciseNotePanel.js");
  const panelStyle = read("ExerciseNotePanelStyle.js");

  assert.ok(!/borderColor|surface/.test(panel) && !/borderStyle|borderWidth: [1-9]/.test(panelStyle), "the note is in a box again");
  assert.ok(/borderWidth: 0/.test(panelStyle) && /backgroundColor: "transparent"/.test(panel), "the note's field is framed");

  const { touch } = (() => {
    loadAppModule.stubModule("react-native", { StyleSheet: { create: (styles) => styles } });
    return loadAppModule(`${ROW}/ExerciseCardActionsStyle.js`).default;
  })();

  assert.ok(touch.width >= 44 && touch.height >= 44, "the note and the history are too small to hit");

  const { headerButton, headerActions } = loadAppModule(`${ROW}/SetList/SetTypeSheetStyle.js`).default;

  assert.ok(headerButton.width >= 44 && headerButton.height >= 44 && headerActions.gap >= 8, "a set's note and delete are too small, or too close");
}

/* ------------------------------------------- a deleted set can come back -- */
// The set list's own functions, cut out of it and run on a clock of our own.
{
  const list = read("SetList/SetList.js").replace(/\r\n/g, "\n");
  const cut = (name) => {
    const start = list.indexOf(`  const ${name} = `);
    const end = list.indexOf("\n  };\n", start);

    assert.ok(start > 0 && end > start, `${name} is gone from the set list`);
    return list.slice(start, end + 5);
  };
  const open = () => {
    const deleted = [];
    const timers = new Map();
    const shown = { pending: null, sheet: true };
    const scope = {
      pendingDeleteRef: { current: null },
      deletedSetIdsRef: { current: new Set() },
      updateUIRef: {},
      onWorkoutMetadataChangeRef: {},
      db: {},
      weightliftingService: { deleteSet: async (_, setId) => deleted.push(setId) },
      setPendingDelete: (next) => { shown.pending = typeof next === "function" ? next(shown.pending) : next; },
      setSetOptionsVisible: (visible) => { shown.sheet = visible; },
      labelBySetId: new Map([[7, { label: "2" }], [8, { label: "3" }]]),
      UNDO_DELETE_MS: 5000,
      setTimeout: (run) => { timers.set(timers.size + 1, run); return timers.size; },
      clearTimeout: (timer) => timers.delete(timer),
    };
    const make = new Function(
      ...Object.keys(scope),
      `let selectedSet; ${["isPersistedSet", "commitPendingDelete", "undoPendingDelete"].map((name) =>
        name === "isPersistedSet" ? "const isPersistedSet = (setId) => Number.isFinite(Number(setId));" : cut(name)
      ).join("\n")}\n${cut("deleteSelectedSet")}\nreturn { remove: (set) => { selectedSet = set; deleteSelectedSet(); }, undo: undoPendingDelete };`
    );

    return { ...make(...Object.values(scope)), deleted, shown, timers, runOut: () => [...timers.values()].forEach((run) => run()) };
  };

  const undone = open();

  undone.remove({ sets_id: 7 });
  assert.deepStrictEqual([undone.shown.sheet, undone.shown.pending, undone.deleted], [false, { setId: 7, label: "2" }, []], "nothing is deleted before the undo runs out");
  undone.undo();
  assert.ok(undone.shown.pending === null && undone.timers.size === 0);
  undone.runOut();
  assert.deepStrictEqual(undone.deleted, [], "a set that was taken back is deleted anyway");

  const kept = open();

  kept.remove({ sets_id: 7 });
  kept.runOut();
  assert.deepStrictEqual(kept.deleted, [7], "the set is not deleted when the undo runs out");

  const two = open();

  two.remove({ sets_id: 7 });
  two.remove({ sets_id: 8 });
  assert.deepStrictEqual(two.deleted, [7], "a second delete does not make the first final");
  two.undo();
  two.runOut();
  assert.deepStrictEqual(two.deleted, [7], "undo takes back the wrong set");

  assert.ok(/onUndo=\{undoPendingDelete\}/.test(list) && /onDelete=\{deleteSelectedSet\}/.test(list));
}

console.log("Exercise card header: the name's line, its cut, where it is hit and the two buttons passed.");
