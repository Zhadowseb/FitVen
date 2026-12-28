// The header of an exercise card in a strength workout: a name on one line,
// in full when the card is open, and the two buttons that take the dots' place.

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
    // The text stops growing at 1.3, and so does the room made for it.
    const drawn = Math.min(scale, 1.3);
    const line = rule.NAME_LINE_HEIGHT * drawn;
    const row = rule.nameRow(scale);
    const open = rule.openNameRow(scale);

    assert.ok(row.minHeight >= 32 && row.minHeight >= line, "the name is taller than its row");
    assert.ok(Math.abs(row.paddingTop * 2 + line - row.minHeight) < 0.001, "the name is off its row's middle");
    // One line in the middle of the open header is where the folded one is.
    assert.strictEqual(open.minHeight, row.minHeight + 2 * rule.HEADER_PADDING, "the card's header changes height as it opens");
    assert.ok(rule.OPEN_NAME_LINE_HEIGHT * drawn + 2 * open.paddingVertical <= open.minHeight, "one line makes the open header taller");
  }

  assert.deepStrictEqual(rule.nameRow(1), { minHeight: 32, paddingTop: 3.5 });
  assert.deepStrictEqual(rule.nameRow(2), rule.nameRow(1.3), "the row grows past the text");
  assert.deepStrictEqual(rule.openNameRow(2), rule.openNameRow(1.3), "the open header grows past the text");

  // Two lines at the normal text size, in a header as tall as the folded one.
  const open = rule.openNameRow(1);

  assert.ok(2 * rule.OPEN_NAME_LINE_HEIGHT + 2 * open.paddingVertical <= open.minHeight, "a name on two lines makes the header taller");
}

/* ----------------------------------------------- the name, folded and open -- */
{
  const flat = (style) => Object.assign({}, ...[style].flat(Infinity).filter(Boolean));
  const render = (props, fontScale = 1, os = "android") => {
    loadAppModule.stubModule("react-native", {
      Platform: { OS: os },
      StyleSheet: { create: (styles) => styles, flatten: flat },
      TouchableOpacity: "Touch",
      useWindowDimensions: () => ({ fontScale }),
    });
    loadAppModule.stubModule("src/Resources/ThemedComponents/index.js", { ThemedTitle: "Title" });

    const touch = loadAppModule(`${ROW}/ExerciseName.js`).default(props);
    const title = [touch.props.children].flat()[0];

    return { touch, title, box: flat(touch.props.style), text: flat(title.props.style) };
  };
  // What the JSX is compiled to here.
  global.React = { createElement: (type, props, ...children) => ({ type, props: { ...props, children } }) };

  const longest = "One-Arm Single-Leg Kettlebell Romanian Deadlift";

  for (const name of ["Row", longest, "Averylongnameofmyownwithoutasinglespaceinit"]) {
    for (const scale of [1, 1.3, 2]) {
      const shut = render({ name, isOpen: false }, scale);
      const open = render({ name, isOpen: true }, scale);

      for (const { title } of [shut, open]) {
        assert.strictEqual(title.props.maxFontSizeMultiplier, 1.3, "the name grows past 1.3, or not the same folded and open");
      }
      assert.strictEqual(shut.title.props.numberOfLines, 1, "a folded name takes more than one line");
      assert.strictEqual(open.title.props.numberOfLines, undefined, "an open name is cut");
      assert.strictEqual([open.title.props.children].flat().join(""), name, "the open card does not write the whole name");
      assert.ok(open.box.height === undefined && open.box.maxHeight === undefined, "the header cannot grow with the name");

      // Nothing that would move the name sideways, or change its size.
      for (const key of ["fontSize", "fontWeight", "textAlign", "marginLeft", "paddingLeft"]) {
        assert.strictEqual(open.text[key], shut.text[key], `the name's ${key} changes as the card opens`);
      }
      for (const key of ["flex", "minWidth", "paddingLeft", "paddingHorizontal", "marginLeft", "paddingRight"]) {
        assert.strictEqual(open.box[key], shut.box[key], `the name's ${key} changes as the card opens`);
      }
    }
  }

  // As React Native 0.81 draws it: Android holds the limit against the letters
  // only (TextAttributeProps.java), an iPhone against the line height too.
  const drawn = ({ title, text }, scale, os) => {
    const { allowFontScaling = true, maxFontSizeMultiplier: limit = Infinity } = title.props;
    const letters = allowFontScaling ? Math.min(scale, limit) : 1;
    const lines = allowFontScaling && os === "android" ? scale : letters;

    return { letters: text.fontSize * letters, line: text.lineHeight * lines };
  };
  const near = (a, b) => Math.abs(a - b) < 0.001;

  for (const os of ["android", "ios"]) {
    for (const scale of [0.85, 1, 1.3, 1.5, 2]) {
      const limit = Math.min(scale, rule.NAME_MAX_SCALE);

      for (const [isOpen, line] of [[false, rule.NAME_LINE_HEIGHT], [true, rule.OPEN_NAME_LINE_HEIGHT]]) {
        const name = render({ name: longest, isOpen, color: "red", isStruck: true }, scale, os);
        const size = drawn(name, scale, os);
        const where = `${os}, text ${scale}, ${isOpen ? "open" : "folded"}`;

        assert.ok(near(size.line, line * limit), `${where}: a line is ${size.line} high, not the ${line * limit} its row is made for`);
        assert.ok(near(size.letters, 19 * limit), `${where}: the letters are ${size.letters}`);
        assert.ok(name.text.color === "red" && name.text.textDecorationLine === "line-through", `${where}: the name's look is lost`);

        // Up to the limit the text is handed over as it is written.
        if (scale <= rule.NAME_MAX_SCALE) {
          assert.ok(name.text.fontSize === 19 && name.text.lineHeight === line && name.title.props.allowFontScaling === undefined, `${where}: the approved look has changed`);
        }
      }
    }
  }

  // All of the name and how far the sets are, whichever way the card is.
  for (const isOpen of [false, true]) {
    const { touch } = render({ name: longest, status: "2 of 3 sets done", isOpen });

    assert.strictEqual(touch.props.accessibilityLabel, `${longest}, 2 of 3 sets done`);
    assert.strictEqual(touch.props.accessibilityState.expanded, isOpen);
  }

  assert.strictEqual(render({ name: "Row", isOpen: true }).touch.props.accessibilityLabel, "Row");
}

/* ------------------------------------------- the dots, for a screen reader -- */
{
  const { setStatusLabel } = loadAppModule(`${ROW}/exerciseSetStatus.js`);
  const { translate } = loadAppModule("src/Localization/i18n.js");
  const say = (sets, locale = "en") => setStatusLabel(sets, (key, params) => translate(key, params, locale));
  const done = { done: 1 };
  const failed = { done: 1, failed: 1, personal_record: 1 };
  const record = { done: 1, personal_record: 1 };

  assert.strictEqual(say([]), "");
  assert.strictEqual(say(undefined), "");
  assert.strictEqual(say([{ done: 0 }]), "0 of 1 set done");
  assert.strictEqual(say([done, done, { done: 0, personal_record: 1 }]), "2 of 3 sets done");
  assert.strictEqual(say([done, failed, record]), "2 of 3 sets done, 1 failed, 1 record", "a failed set counts as done, or as a record");
  assert.strictEqual(say([record, record]), "2 of 2 sets done, 2 records");

  for (const locale of ["en", "da", "de", "es", "fr", "nb", "sv"]) {
    const label = say([done, failed, record, { done: 0 }], locale);

    assert.ok(!/[{}]|workout\./.test(label), `${locale}: ${label}`);
    assert.deepStrictEqual(label.match(/\d+/g), ["2", "4", "1", "1"], `${locale}: ${label}`);
  }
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
  const actions = read("ExerciseCardActions.js");

  // Open: the name, the note, the history and the arrow on one row, no dots.
  const header = row.slice(row.indexOf("styles.headerRow,"), row.indexOf("styles.expandedAnimator,"));
  const order = ["<ExerciseName", "<ExerciseCardActions", "<SetProgressDots", "<Expand "].map((part) => header.indexOf(part));

  assert.ok(order.every((at, index) => at > (order[index - 1] ?? 0)), "the note and the history are not in the header, between the name and the arrow");
  assert.ok(/\{isExpanded \? \(\s+<ExerciseCardActions[^]*?\) : \(\s+<SetProgressDots/.test(header), "the dots show in the open card, or the buttons in the folded one");
  assert.strictEqual(row.split("<ExerciseCardActions").length, 2, "the two buttons are on the card twice");
  assert.ok(/status=\{setStatusLabel\(exercise\.sets, t\)\}/.test(header), "a screen reader is not told how far the sets are");
  assert.ok(/handleCardPress\(historySheet\.open\)/.test(row) && /handleCardPress\(toggleNotePanel\)/.test(row));
  assert.ok(!/headerMainExpanded|textAlign: "center"/.test(row + read("ExerciseRowStyle.js")), "the name moves as the card opens");
  assert.ok(/t\("workout\.note\.title"\)/.test(actions) && /t\("workout\.history\.title"\)/.test(actions));

  // The note lies on the card itself: no frame and no fill, also as a field.
  const panel = read("ExerciseNotePanel.js");
  const panelStyle = read("ExerciseNotePanelStyle.js");

  assert.ok(!/borderColor|surface/.test(panel) && !/borderStyle|borderWidth: [1-9]/.test(panelStyle), "the note is in a box again");
  assert.ok(/borderWidth: 0/.test(panelStyle) && /backgroundColor: "transparent"/.test(panel), "the note's field is framed");

  loadAppModule.stubModule("react-native", { StyleSheet: { create: (styles) => styles } });

  const { touch, row: buttons, button } = loadAppModule(`${ROW}/ExerciseCardActionsStyle.js`).default;
  const rowStyles = loadAppModule(`${ROW}/ExerciseRowStyle.js`).default;

  assert.ok(touch.width >= 44 && touch.height >= 44, "the note and the history are too small to hit");
  assert.strictEqual(touch.paddingVertical * 2 + button.height, touch.height, "the button is off its touch area's middle");
  assert.ok(!buttons.flexShrink && !rowStyles.actionsRow.flexShrink, "a long name squeezes the buttons");
  assert.strictEqual(rowStyles.headerRowExpanded.alignItems, "center", "the buttons are not in the middle beside the name");
  assert.ok(touch.height <= rule.openNameRow(1).minHeight, "the buttons make the header taller");

  // Folding away, the sets start where they did, and the card ends where it will.
  assert.strictEqual(rowStyles.expandedAnimator.marginBottom, -rule.HEADER_PADDING);
  assert.strictEqual(rowStyles.expandedAnimatorFolding.marginTop, rule.HEADER_PADDING);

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

console.log("Exercise card header: the name's lines, the sets in words and the two buttons passed.");
