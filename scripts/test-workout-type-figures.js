// The moving figures on the workout type cards (src/Utils/workoutTypeFigures.js):
// every frame stays inside its 40 x 40 box, the press goes from the shoulders
// to overhead and back, and the treadmill figure has its belt.

const assert = require("assert");
const loadAppModule = require("./lib/loadAppModule");

const figures = loadAppModule("src/Utils/workoutTypeFigures.js");

for (const kind of figures.FIGURE_KINDS) {
  const frames = figures.figureFrames(kind);

  assert.strictEqual(frames.length, figures.FRAME_COUNT, `${kind}: one loop of frames`);

  for (const shapes of frames) {
    for (const shape of shapes) {
      const xs = [];
      const ys = [];

      if (shape.type === "polyline") shape.points.forEach(([x, y]) => (xs.push(x), ys.push(y)));
      if (shape.type === "circle") xs.push(shape.cx), ys.push(shape.cy);
      if (shape.type === "line") xs.push(shape.x1, shape.x2), ys.push(shape.y1, shape.y2);
      if (shape.type === "rect") xs.push(shape.x, shape.x + shape.width), ys.push(shape.y, shape.y + shape.height);

      for (const value of [...xs, ...ys]) {
        assert.ok(Number.isFinite(value), `${kind}: a number, not NaN`);
        assert.ok(value >= -2 && value <= 42, `${kind}: ${value} is inside the box`);
      }
    }
  }
}

const barY = (frame) => frame.find((shape) => shape.type === "line").y1;
const press = figures.figureFrames("press");
assert.strictEqual(barY(press[0]), 13.6, "the bar starts at the shoulders");
assert.strictEqual(barY(press[figures.FRAME_COUNT / 2]), 2.6, "and is overhead half way");
assert.deepStrictEqual(figures.figureFrame("press", figures.FRAME_COUNT), press[0], "the loop closes");

const belt = (frame) => frame.filter((shape) => shape.type === "line").length;
assert.ok(belt(figures.figureFrame("run", 0)) > 1, "the runner is on a belt");
assert.strictEqual(belt(figures.figureFrame("walk", 0)), 0, "the walker is not");

console.log("workout type figures: ok");
