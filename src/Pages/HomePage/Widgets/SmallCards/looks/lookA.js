// Look A of the five cards: the plate, the block, the chain, the counter and
// the faces.
import {
  art,
  box,
  circle,
  CARD_HEIGHT,
  dashed,
  fitNumber,
  mark,
  messageText,
  nameText,
  numberEm,
  numberText,
  path,
  person,
  rect,
  text,
} from "../parts";

/** The same plate for every exercise, and the number as big as it can be. */
export function recordPlate({ data, frame, scale, colors, say, number }) {
  const { wide } = frame;
  const x = wide ? frame.width - 62 : frame.width - 33;
  const y = wide ? 44 : 34;
  const grow = wide ? 1.35 : 1;
  const hub = [
    circle(x, y, 15, colors.black),
    circle(x, y, 11, colors.metal),
    circle(x, y, 4.5, colors.metalHole),
  ];
  const name = nameText(data.exercise, colors.ink, {
    frame,
    scale,
    right: wide ? 110 : 52,
    lines: wide ? 1 : 2,
  });

  if (!data.weight) {
    return {
      background: colors.accent,
      nodes: [
        art([circle(x, y, 44 * grow, "none", { ...dashed(colors.ink), opacity: 0.6 }), ...hub]),
        name,
        messageText(say.noRecord, colors.ink, {
          frame,
          scale,
          right: wide ? 120 : 62,
          size: 16,
          lines: wide ? 2 : 3,
        }),
      ],
    };
  }

  const value = number(data.weight);
  const size = fitNumber(value, wide ? 178 : 112, wide ? 74 : data.exercise.length > 13 ? 46 : 58);

  return {
    background: colors.accent,
    nodes: [
      art([
        circle(x, y, 84 * grow, colors.accentLight),
        circle(x, y, 62 * grow, colors.accentDeep),
        ...hub,
      ]),
      name,
      numberText(value, {
        frame,
        scale,
        x: 9,
        bottom: /[.,]/.test(value) ? 7 : 4,
        size,
        letterSpacing: -size * 0.045,
        color: colors.ink,
        unit: say.kg,
        unitSize: wide ? 18 : 15,
      }),
    ],
  };
}

/** The grey block is the set that was lifted. Dashed on top is what was worked out. */
export function oneRepMaxBlock({ data, frame, scale, colors, say, number }) {
  const { wide } = frame;
  const x = wide ? frame.width - 138 : frame.width - 46;
  const room = frame.width - x;
  const outline = path(`M${x + 1} ${data.value ? 57 : 106}V32H${frame.width + 2}`, dashed(colors.accent));
  const label = (value, y, color) =>
    mark(value, { x: x + room / 2, y, room: room - 3, size: 12.5, scale, align: "center", color });

  if (!data.value) {
    return {
      background: colors.card,
      border: colors.border,
      nodes: [
        art([outline]),
        label(say.oneRepMax, 49.5, colors.accentText),
        nameText(data.exercise, colors.label, { frame, scale }),
        messageText(say.oneRepMaxEmpty, colors.number, {
          frame,
          scale,
          right: room + 8,
          lines: 3,
        }),
      ],
    };
  }

  const { weight, reps } = data.set;
  const value = number(data.value);
  const size = fitNumber(value, wide ? Math.min(150, x - 46) : 90 + Math.min(20, frame.extra), wide ? 48 : 38);
  // One rep is the heaviest set itself: there is nothing to work out.
  const solid = reps <= 1;

  return {
    background: colors.card,
    border: colors.border,
    nodes: [
      art([
        rect(x, solid ? 31 : 58, room + 4, 80, 0, colors.surface),
        rect(x, solid ? 31 : 58, room + 4, solid ? 3 : 2.5, 0, solid ? colors.accent : colors.surfaceStrong),
        solid ? null : outline,
      ]),
      label(say.oneRepMax, solid ? 51 : 49.5, colors.accentText),
      label(say.set(weight, reps), 76, colors.label),
      nameText(data.exercise, colors.label, { frame, scale }),
      numberText(value, {
        frame: { ...frame, width: x },
        scale,
        bottom: 11,
        size,
        weight: "700",
        letterSpacing: -1.2,
        color: colors.number,
        unit: say.kg,
        unitColor: colors.label,
      }),
    ],
  };
}

const LINK = { strokeWidth: 8.5, strokeLinecap: "round" };

/** A link a week. The last is this week, and closes once its goal is reached. */
export function streakChain({ data, frame, scale, colors, say, number }) {
  const shift = frame.extra;
  const x = 104 + shift;
  const reached = data.thisWeek >= data.goal;
  const behind = Math.min(
    Math.max(0, data.weeks - (reached ? 1 : 0)),
    3 + Math.ceil(shift / 46)
  );
  const shapes = [];
  const link = (at, color) => rect(at + 5, 78, 48, 22, 11, "none", { stroke: color, strokeWidth: 8.5 });

  for (let index = behind; index >= 1; index -= 1) {
    shapes.push(link(x - 46 * index, colors.black));
  }

  if (reached) {
    shapes.push(link(x, colors.accentOnPaper));
  } else {
    shapes.push(
      path(`M${x + 26} 78h-10a11 11 0 0 0 0 22h10`, {
        ...LINK,
        stroke: data.thisWeek > 0 ? colors.accentOnPaper : colors.paperMissing,
      }),
      path(`M${x + 36} 78h6a11 11 0 0 1 0 22h-6`, { ...LINK, stroke: colors.paperMissing })
    );
  }

  const value = number(data.weeks);

  return {
    background: colors.paper,
    nodes: [
      art(shapes),
      nameText(say.streak, colors.black, { frame, scale, shrink: true }),
      numberText(value, {
        frame,
        scale,
        x: 9,
        top: 22,
        size: fitNumber(value, 110, 50),
        letterSpacing: -2,
        color: colors.black,
      }),
    ],
  };
}

/** A wheel a digit. The last one is on its way to the next number. */
export function totalCounter({ data, frame, scale, colors, say }) {
  const digits = String(Math.max(0, Math.trunc(data.count)));
  const count = digits.length;
  const [wheel, size] =
    count < 3
      ? [52, 62]
      : count === 3
        ? [44, 62]
        : count === 4
          ? [34, 44]
          : [Math.floor(141 / count), Math.floor(170 / count)];
  const gap = count > 3 ? 6 : 0;
  const start = frame.width - count * wheel - gap - 6;

  return {
    background: colors.accentDark,
    nodes: [
      nameText(say.total, colors.accentPale, { frame, scale, shrink: true }),
      ...[...digits].map((digit, index) => {
        const last = index === count - 1;
        const y = last ? 81 : 88;
        const color = last ? colors.ink : colors.accentPale;
        // The text is wider than its wheel so it is never cut at the sides.
        const place = { left: -20, width: wheel + 37, align: "center", size, weight: "900", color };

        return box(
          {
            left: start + index * wheel + (count > 3 && index >= count - 3 ? gap : 0) + 1.5,
            top: 30,
            width: wheel - 3,
            height: CARD_HEIGHT - 30,
            radiusTop: 7,
            clip: true,
            background: last ? colors.accent : colors.accentMid,
          },
          [
            text(digit, { ...place, y: y - 30 }),
            ...(last
              ? [
                  text((Number(digit) + 1) % 10, {
                    ...place,
                    y: y - 30 + size * 0.86,
                    opacity: 0.5,
                  }),
                ]
              : []),
          ]
        );
      }),
      ...(count > 3
        ? [art([circle(start + (count - 3) * wheel + 3, 86.5, 2.5, colors.accentPale)])]
        : []),
    ],
  };
}

/** Faces, the newest in front. */
export function followersFaces({ data, frame, scale, colors, say, number }) {
  const { wide, width } = frame;
  const name = nameText(say.followers, colors.label, { frame, scale, shrink: true });

  if (data.count === null) {
    return {
      background: colors.card,
      border: colors.border,
      nodes: [
        art([circle(width - 39, 58, 30, "none", dashed(colors.surfaceStrong))]),
        name,
        messageText(say.followersOffline, colors.number, { frame, scale, right: 76, lines: 3 }),
      ],
    };
  }

  const value = number(data.count);
  const radius = wide ? 27 : 23;
  const step = wide ? 31 : 21;
  const cx = width - (wide ? 26 : 22);
  const cy = wide ? 52 : 56;
  const shown = data.count
    ? Math.min(
        data.count,
        wide ? 6 : 5,
        Math.max(2, Math.floor((cx - radius - (12 + numberEm(value) * 32)) / step) + 1)
      )
    : 0;
  const faces = [];

  for (let index = shown - 1; index >= 0; index -= 1) {
    const x = cx - index * step;
    // Without a rule for who is new, nobody is dimmed as already known.
    const known = data.fresh !== null && index >= data.fresh;

    faces.push(
      box({
        left: x - radius - 2,
        top: cy - radius - 2,
        width: 2 * radius + 4,
        height: 2 * radius + 4,
        radius: radius + 2,
        background: colors.card,
      }),
      person({
        left: x - radius,
        top: cy - radius,
        size: 2 * radius,
        radius,
        uri: data.people[index]?.avatarUrl ?? null,
        colors: colors.person,
        dim: known ? { color: colors.card, opacity: 0.62 } : null,
      })
    );
  }

  // The faces keep their place, so a long number is the one to give way.
  const room = shown ? cx - (shown - 1) * step - radius - 14 : 104;

  return {
    background: colors.card,
    border: colors.border,
    nodes: [
      shown ? null : art([circle(width - 39, 58, 30, "none", dashed(colors.accent))]),
      ...faces,
      name,
      numberText(value, {
        frame,
        scale,
        bottom: 11,
        size: Math.min(fitNumber(value, 104, 38), Math.floor(room / (numberEm(value) * 0.87))),
        weight: "700",
        letterSpacing: -1.2,
        color: colors.number,
      }),
    ],
  };
}
