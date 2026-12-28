// Three rows that lost something with Android's large text: the chips on Train, the four
// buttons above the exercises, and "Copy to date" in the calendar's day.

const assert = require("node:assert/strict");
const loadAppModule = require("./lib/loadAppModule");

loadAppModule.stubModule("react-native", { StyleSheet: { create: (styles) => styles } });

const load = (file) => loadAppModule(`src/Pages/${file}`).default;
const split = load("ExerciseLibraryPage/Components/SplitCard/SplitCardStyle.js");
const workout = load("WorkoutPage/WorkoutTypes/Resistance/ResistanceStyle.js");
const calendar = load("WorkoutCalendarPage/WorkoutCalendarPageStyle.js");

/** How tall a chip on Train is at this text size, from its own numbers. */
function chipHeight(textSize) {
  const { chip, chipCopy, chipName, chipMeta } = split;
  const lines = (chipName.lineHeight + chipMeta.lineHeight) * textSize + chipCopy.gap;
  const needed = lines + 2 * (chip.paddingVertical ?? 0) + 2 * chip.borderWidth;

  return { needed, height: chip.height ?? Math.max(chip.minHeight, needed) };
}

assert.equal(chipHeight(1).height, 44, "normal text: as tall as it was");

for (const textSize of [1.15, 1.3, 1.5, 2]) {
  const { needed, height } = chipHeight(textSize);

  assert.ok(height >= needed, `text ${textSize}: both lines are inside the chip`);
}

// The four buttons take 208 and never shrink, so the row has to give way.
const { toolbar, toolbarActions, toolbarButton } = workout;

assert.equal(toolbar.flexWrap, "wrap", "no room beside the label: the buttons get their own line");
assert.equal(toolbarActions.marginLeft, "auto", "and stay to the right there");
assert.ok(
  4 * (toolbarButton.width + toolbarButton.marginLeft) + 2 * toolbar.paddingHorizontal <= 320,
  "all four fit on a line of their own on the narrowest phone"
);

const { dayWorkoutAction, dayWorkoutActionText } = calendar;

assert.equal(dayWorkoutActionText.flexShrink, 1, "the text gives way, not the icon");
assert.equal(dayWorkoutActionText.textAlign, "center");
assert.equal(dayWorkoutAction.height, undefined, "the button grows with a second line");

console.log("Large text rows: the chips grow, the four buttons and the copy icon stay inside.");
