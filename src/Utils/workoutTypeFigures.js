// The little moving figures on the workout type cards (Pages/NewWorkoutPage):
// a shoulder press for strength, a walk, and a run on a belt for the
// treadmill. Drawn in a 40 x 40 box from lines and a round head, the way the
// design draws them (design/screens/flow-home.html, FIG).
//
// One loop is split into FRAME_COUNT frames, worked out once. The card steps
// through them on a timer, so no maths runs while it moves. Each frame is a
// list of plain shapes - polylines, circles, lines and rectangles - that the
// component turns into SVG.
//
// Pure, so scripts/test-workout-type-figures.js runs it in Node.

export const FRAME_COUNT = 24;
// One loop in milliseconds: the press goes up once, the walk takes two
// strides, the run three.
export const LOOP_MS = 1800;

export const FIGURE_KINDS = ["press", "walk", "run"];

const TAU = Math.PI * 2;
const LIMB = 7.2;
const round = (value) => Math.round(value * 100) / 100;
const point = ([x, y]) => [round(x), round(y)];

const line = (points, opacity = 1) => ({ type: "polyline", points: points.map(point), opacity });

function pressFrame(t) {
  // 0 = bar at the shoulders, 1 = arms straight overhead.
  const s = (1 - Math.cos(TAU * t)) / 2;
  const barY = 13.6 - 11 * s;
  const between = (from, to) => from + (to - from) * s;
  const leftElbow = [between(11.2, 14.2), between(18.2, 8.4)];
  const rightElbow = [40 - leftElbow[0], leftElbow[1]];

  return [
    line([[15.5, 35], [20, 23.5], [24.5, 35]]),
    line([[20, 23.5], [20, 14]]),
    line([[16.4, 14.6], [23.6, 14.6]]),
    line([[16.4, 14.6], leftElbow, [13, barY]]),
    line([[23.6, 14.6], rightElbow, [27, barY]]),
    { type: "circle", cx: 20, cy: 9.6, r: 3.1 },
    { type: "line", x1: 7, y1: round(barY), x2: 33, y2: round(barY), width: 1.8 },
    { type: "rect", x: 5.6, y: round(barY - 4), width: 2.8, height: 8 },
    { type: "rect", x: 31.6, y: round(barY - 4), width: 2.8, height: 8 },
  ];
}

function strideFrame(t, running) {
  const strides = t * (running ? 3 : 2);
  const swing = running ? 0.85 : 0.62;
  const lean = running ? 3 : 1.2;

  const legs = [0, 0.5].map((phase) => {
    const wave = Math.sin(TAU * (strides + phase));
    const thigh = swing * wave;
    // The knee bends as the leg comes forward, much more when running.
    const bend = running
      ? Math.cos(TAU * (strides + phase)) > 0
        ? 1.25
        : 0.35
      : wave < 0
        ? 0.5
        : 0.1;

    return { thigh, bend };
  });

  const reach = legs.map((leg) => LIMB * Math.cos(leg.thigh) + LIMB * Math.cos(leg.thigh - leg.bend));
  const bob = running ? -0.8 * Math.abs(Math.sin(TAU * strides * 2)) : 0;
  const hipY = (running ? 33 : 35) - Math.max(...reach) + bob;
  const hip = [20, hipY];
  const shoulder = [20 + lean, hipY - 10.5];
  const shapes = [];

  legs.forEach((leg, index) => {
    const knee = [hip[0] + LIMB * Math.sin(leg.thigh), hip[1] + LIMB * Math.cos(leg.thigh)];
    const foot = [
      knee[0] + LIMB * Math.sin(leg.thigh - leg.bend),
      knee[1] + LIMB * Math.cos(leg.thigh - leg.bend),
    ];
    // The arm swings against its leg; the far limbs are drawn fainter.
    const armAngle = -leg.thigh * (running ? 0.9 : 0.8);
    const elbow = [shoulder[0] + 5.6 * Math.sin(armAngle), shoulder[1] + 5.6 * Math.cos(armAngle)];
    const elbowBend = running ? 1.9 : 0.4;
    const hand = [
      elbow[0] + 5 * Math.sin(armAngle + elbowBend),
      elbow[1] + 5 * Math.cos(armAngle + elbowBend),
    ];

    shapes.push(line([hip, knee, foot], index ? 0.55 : 1));
    shapes.push(line([shoulder, elbow, hand], index ? 1 : 0.55));
  });

  shapes.push(line([hip, shoulder]));
  shapes.push({ type: "circle", cx: round(shoulder[0] + 0.8), cy: round(shoulder[1] - 4.6), r: 3.1 });

  if (running) {
    // The belt, with marks sliding backwards under the feet.
    shapes.push({ type: "line", x1: 5, y1: 33.4, x2: 35, y2: 33.4, width: 1.6 });

    const offset = (strides * 6) % 6;

    for (let x = 6 - offset; x < 36; x += 6) {
      shapes.push({ type: "line", x1: round(x), y1: 35.2, x2: round(x + 2.6), y2: 35.2, width: 1.4, opacity: 0.55 });
    }
  }

  return shapes;
}

/** The shapes of one frame. `kind` is one of FIGURE_KINDS. */
export function figureFrame(kind, frameIndex) {
  const t = (((Number(frameIndex) || 0) % FRAME_COUNT) + FRAME_COUNT) % FRAME_COUNT / FRAME_COUNT;

  if (kind === "press") {
    return pressFrame(t);
  }

  return strideFrame(t, kind === "run");
}

/** Every frame of a figure, worked out once. */
export function figureFrames(kind) {
  return Array.from({ length: FRAME_COUNT }, (_, index) => figureFrame(kind, index));
}
