// Weeks in a row, looks B to E: wave, plant, fire, road.
import {
  art,
  circle,
  dashed,
  fitNumber,
  group,
  line,
  nameText,
  numberText,
  onCard,
  path,
  polygon,
  rect,
  round,
} from "../parts";

/** A wave a week. This week's is half drawn until its goal is reached. */
export function streakWave({ data, frame, scale, colors, say, number }) {
  const reached = data.thisWeek >= data.goal;
  const most = 6 + Math.floor(frame.extra / 21);
  const waves = Math.min(data.weeks, most);
  const y = 88;
  const start = waves === most ? -8 : 8;
  const x = start + waves * 21;
  const up = "c5.25 0 5.25 -13 10.5 -13";
  const down = "s5.25 13 10.5 13";
  const stroke = { strokeWidth: 5, strokeLinecap: "round", strokeLinejoin: "round" };
  const value = number(data.weeks);

  return onCard(colors, [
    art([
      waves
        ? path(`M${start} ${y}${`${up}${down}`.repeat(waves)}`, { ...stroke, stroke: colors.label })
        : null,
      path(`M${x} ${y}${up}${reached ? down : ""}`, {
        ...stroke,
        stroke: data.thisWeek ? colors.accent : colors.surfaceStrong,
        ...(data.thisWeek ? null : { strokeDasharray: "0.1 8" }),
      }),
      reached
        ? null
        : path(`M${x + 10.5} ${y - 13}c5.25 0 5.25 13 10.5 13`, {
            ...stroke,
            stroke: colors.surfaceStrong,
            strokeDasharray: "0.1 8",
          }),
      line(x + 28, y, 166 + frame.extra, y, colors.surfaceStrong, 5, { strokeDasharray: "0.1 9" }),
    ]),
    nameText(say.streak, colors.label, { frame, scale, shrink: true }),
    numberText(value, {
      frame,
      scale,
      top: 28,
      size: fitNumber(value, 135, 38),
      weight: "800",
      letterSpacing: -1.3,
      color: colors.number,
    }),
  ]);
}

/** The number at the bottom left, beside a drawing at the right. */
function beside({ data, frame, scale, colors, say, number }, right, shapes) {
  const value = number(data.weeks);

  return onCard(colors, [
    art(shapes, frame.extra),
    nameText(say.streak, colors.label, { frame, scale, right, lines: 2 }),
    numberText(value, {
      frame,
      scale,
      bottom: 10,
      size: fitNumber(value, 74 + frame.extra, 44),
      weight: "800",
      letterSpacing: -1.5,
      color: colors.number,
    }),
  ]);
}

/** A leaf a week, up to ten. */
export function streakPlant(given) {
  const { data, colors } = given;
  const leaves = Math.min(data.weeks, 10);
  const x = 119;
  const y = 95;
  const height = 10 + leaves * 6.6;
  const stem = { strokeWidth: 3, strokeLinecap: "round" };
  const pot = rect(x - 27, y, 54, 20, 10, colors.surface);

  if (!leaves) {
    return beside(given, 56, [
      pot,
      path(`M${x} ${y}v-9`, { ...stem, stroke: colors.accent }),
      path(
        `M${x} ${y - 8}c-2-8-9-9-13-8 1 7 7 10 13 8zM${x} ${y - 9}c1-9 8-11 13-10 0 8-6 12-13 10z`,
        { fill: colors.accent }
      ),
    ]);
  }

  return beside(given, 56, [
    pot,
    path(
      `M${x} ${y}C${x - 3} ${round(y - height * 0.4)} ${x + 3} ${round(y - height * 0.7)} ${x} ${round(y - height)}`,
      { ...stem, stroke: colors.accentMuted }
    ),
    ...Array.from({ length: leaves }, (_, index) => {
      const size = 1 - (index / leaves) * 0.3;
      const side = index % 2 ? 1 : -1;

      return group(
        `translate(${x} ${round(y - 10 - index * 6.6)}) scale(${round(side * size)} ${round(size)})`,
        [
          path("M0 0C3-11 14-15 24-12 23-3 12 4 0 0z", {
            fill: index === leaves - 1 ? colors.accent : colors.accentMuted,
          }),
        ]
      );
    }),
    circle(x, round(y - height), 3, colors.accent),
  ]);
}

const FLAME =
  "M0-72C5-52 27-42 27-17 27-2 15 6 0 6S-27-2-27-17C-27-32-17-38-15-52-8-47-3-54 0-72z";
const FLAME_CORE = "M1-40C4-29 14-23 14-10 14 0 8 5 0 5S-14 0-14-10C-14-19-6-26 1-40z";

/** Grows at one, four and twelve weeks. */
export function streakFire(given) {
  const { data, colors } = given;
  const size = data.weeks < 4 ? 0.62 : data.weeks < 12 ? 0.82 : 1;
  const log = (turn) =>
    group(`translate(120 91) rotate(${turn})`, [rect(-27, -4, 54, 8, 4, colors.labelMuted)]);

  return beside(given, 52, [
    group(
      `translate(120 86) scale(${size})`,
      data.weeks
        ? [path(FLAME, { fill: colors.accent }), path(FLAME_CORE, { fill: colors.accentLight })]
        : [path(FLAME, dashed(colors.accent, 3))]
    ),
    log(-13),
    log(13),
  ]);
}

/** The sun is all the way up after a year. The nearest stripe is this week. */
export function streakRoad({ data, frame, scale, colors, say, number }) {
  const { extra } = frame;
  const { weeks } = data;
  const reached = data.thisWeek >= data.goal;
  const horizon = 73;
  const x = 128;
  const sun = round(weeks ? horizon - 6 - 27 * Math.min(1, Math.sqrt(weeks / 52)) : horizon + 5);
  const stripe = (from, to, fill, rest) => {
    const y = (part) => horizon + part * 36;
    const middle = (part) => x - 16 * part;
    const half = (part) => 0.8 + 6 * part;

    return polygon(
      [
        [middle(from) - half(from), y(from)],
        [middle(from) + half(from), y(from)],
        [middle(to) + half(to), y(to)],
        [middle(to) - half(to), y(to)],
      ],
      fill,
      rest
    );
  };
  const ray = (_, index) => {
    const angle = (index * Math.PI) / 6;
    const at = (reach) => [
      round(x + reach * Math.cos(angle)),
      round(sun + reach * Math.sin(angle)),
    ];

    return line(...at(16), ...at(21), colors.accentLight, 2.6);
  };
  const value = number(weeks);

  return {
    background: colors.accent,
    nodes: [
      art(
        [
          ...(weeks >= 52 ? Array.from({ length: 12 }, ray) : []),
          circle(x, sun, 12, colors.accentLight),
          rect(-extra, horizon, frame.width, 34, 0, colors.accentLight),
          polygon([[x - 3, horizon], [x + 3, horizon], [190, 108], [34, 108]], colors.black),
          stripe(0.1, 0.2, colors.snow),
          stripe(0.3, 0.46, colors.snow),
          weeks
            ? stripe(
                0.6,
                0.86,
                reached ? colors.accent : "none",
                reached ? undefined : { stroke: colors.accent, strokeWidth: 1.8 }
              )
            : null,
          rect(-extra, horizon - 0.6, frame.width, 1.6, 0, colors.black),
        ],
        extra
      ),
      nameText(say.streak, colors.ink, { frame, scale, shrink: true }),
      numberText(value, {
        frame,
        scale,
        x: 9,
        top: 23,
        size: fitNumber(value, 94 + extra, 46),
        letterSpacing: -2,
        color: colors.ink,
      }),
    ],
  };
}
