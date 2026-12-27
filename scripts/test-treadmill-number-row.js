// The row of interval numbers on the running treadmill screen. What must hold:
// - every interval is on one line, the rest bar included, at any count;
// - the numbers use the whole width, and keep their full size when they fit;
// - they get smaller only when they would not fit, never below the floor;
// - the interval just run is shown done during the rest after it: the screen
//   is told again once the step is written, not only when the session moved.

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const loadAppModule = require("./lib/loadAppModule");

const {
  numberRowLayout,
  NUMBER_ROW_FONT_SIZE,
  NUMBER_ROW_MIN_FONT_SIZE,
} = loadAppModule("src/Utils/treadmillNumberRow.js");

const rowWidth = (layout, count) => layout.slotWidth * count + layout.trackWidth + layout.trackMargin * 2;

/* ------------------------------------------------------- not measured yet -- */

{
  const layout = numberRowLayout({ width: 0, count: 10, maxNumber: 10 });

  assert.strictEqual(layout.fontSize, NUMBER_ROW_FONT_SIZE);
  assert.strictEqual(layout.cellWidth, 34, "two digits at full size keep the ring they always had");
  assert.strictEqual(layout.cellHeight, 38);
}

/* ------------------------------------------- few intervals: full size, wide -- */

{
  const layout = numberRowLayout({ width: 315, count: 5, maxNumber: 5 });

  assert.strictEqual(layout.fontSize, NUMBER_ROW_FONT_SIZE, "five numbers fit at full size");
  assert.ok(Math.abs(rowWidth(layout, 5) - 315) < 0.001, "the five share the whole width");
  assert.strictEqual(layout.trackWidth, 0, "no rest bar while an interval runs");
}

/* ------------------------------------ the screenshot: ten, during a rest -- */

{
  const layout = numberRowLayout({ width: 315, count: 10, maxNumber: 10, withRestTrack: true });

  assert.ok(rowWidth(layout, 10) <= 315 + 0.001, "ten numbers and the rest bar on one line");
  assert.ok(layout.cellWidth <= layout.slotWidth, "a ring never wider than its share");
  assert.ok(layout.fontSize < NUMBER_ROW_FONT_SIZE, "smaller, since they would not fit at 18");
  assert.ok(layout.fontSize >= 12, `still readable: ${layout.fontSize}`);
  assert.ok(layout.trackWidth >= 16 && layout.trackWidth <= 44);
}

/* ------------------------------------------------ many: down to the floor -- */

for (const count of [12, 15, 20, 30, 40]) {
  for (const width of [280, 315, 360, 400]) {
    const layout = numberRowLayout({ width, count, maxNumber: count, withRestTrack: true });

    assert.ok(rowWidth(layout, count) <= width + 0.001, `${count} in ${width}: one line`);
    assert.ok(layout.cellWidth <= Math.ceil(layout.slotWidth), `${count} in ${width}: ring inside its share`);
    assert.ok(layout.fontSize >= NUMBER_ROW_MIN_FONT_SIZE && layout.fontSize <= NUMBER_ROW_FONT_SIZE);
  }
}

{
  const running = numberRowLayout({ width: 315, count: 10, maxNumber: 10 });
  const resting = numberRowLayout({ width: 315, count: 10, maxNumber: 10, withRestTrack: true });

  assert.strictEqual(running.fontSize, resting.fontSize, "the size stays when a rest begins and ends");
  assert.ok(Math.abs(rowWidth(running, 10) - 315) < 0.001, "without the bar the numbers spread to the edge");
}

{
  const fewer = numberRowLayout({ width: 315, count: 8, maxNumber: 8 });
  const more = numberRowLayout({ width: 315, count: 16, maxNumber: 16 });

  assert.ok(more.fontSize <= fewer.fontSize, "more intervals never make the numbers bigger");
}

/* ----------------------------------- the interval just run is shown done -- */

{
  const source = fs.readFileSync(path.join(__dirname, "..", "src/Services/treadmillService.js"), "utf8");
  const start = source.indexOf("export async function completeCurrentStep");
  const end = source.indexOf("export async function finishWorkout");
  const body = source.slice(start, end);

  assert.ok(start > 0 && end > start, "completeCurrentStep is where it was");
  assert.ok(
    body.lastIndexOf("emit()") > body.indexOf("completeRunSet"),
    "the screen is told again after the step is written as done"
  );
}

console.log("Treadmill number row: OK");
