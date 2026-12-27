import { memo } from "react";
import Svg, { Circle, Line, Polyline, Rect } from "react-native-svg";

import { FIGURE_KINDS, figureFrames } from "../../../../Utils/workoutTypeFigures";

// One of the little figures on a workout type card - a shoulder press, a walk,
// a run on a belt - at the frame the page is on. The frames are worked out
// once, here; the page moves every figure on one timer (useFigureFrame).
// Decorative: the card says what it is.

const FRAMES = Object.fromEntries(FIGURE_KINDS.map((kind) => [kind, figureFrames(kind)]));

function Shape({ shape, color }) {
  const opacity = shape.opacity ?? 1;

  switch (shape.type) {
    case "polyline":
      return (
        <Polyline
          points={shape.points.map(([x, y]) => `${x},${y}`).join(" ")}
          fill="none"
          stroke={color}
          strokeWidth={2.4}
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={opacity}
        />
      );
    case "circle":
      return <Circle cx={shape.cx} cy={shape.cy} r={shape.r} fill={color} opacity={opacity} />;
    case "line":
      return (
        <Line
          x1={shape.x1}
          y1={shape.y1}
          x2={shape.x2}
          y2={shape.y2}
          stroke={color}
          strokeWidth={shape.width ?? 2}
          strokeLinecap="round"
          opacity={opacity}
        />
      );
    case "rect":
      return (
        <Rect
          x={shape.x}
          y={shape.y}
          width={shape.width}
          height={shape.height}
          rx={1}
          fill={color}
          opacity={opacity}
        />
      );
    default:
      return null;
  }
}

function WorkoutTypeFigure({ kind, frame = 0, color, size = 30 }) {
  const frames = FRAMES[kind] ?? FRAMES.walk;
  const shapes = frames[((frame % frames.length) + frames.length) % frames.length];

  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessible={false}>
      {shapes.map((shape, index) => (
        <Shape key={index} shape={shape} color={color} />
      ))}
    </Svg>
  );
}

export default memo(WorkoutTypeFigure);
