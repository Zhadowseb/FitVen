// Estimated 1RM, looks B to E: dots, arc, mountain, filled number.
import {
  art,
  box,
  CARD_HEIGHT,
  circle,
  dashed,
  fitNumber,
  line,
  mark,
  messageText,
  nameText,
  numberText,
  onCard,
  path,
  polygon,
  rect,
  round,
  text,
} from "../parts";

const share = ({ set, value }) => Math.min(1, set.weight / value);

/** The set as a dot a rep, on its way to the one rep it is worth. */
export function oneRepMaxDots({ data, frame, scale, colors, say, number }) {
  const { extra } = frame;
  const name = nameText(data.exercise, colors.label, { frame, scale });

  if (!data.value) {
    return onCard(colors, [
      art([rect(112, 75, 37, 21, 10.5, "none", dashed(colors.accent, 1.8))], extra),
      mark(say.oneRepMax, {
        x: 130.5 + extra,
        y: 90,
        room: 33,
        size: 12,
        scale,
        align: "center",
        weight: "800",
        color: colors.accentText,
      }),
      name,
      messageText(say.oneRepMaxEmptyShort, colors.number, { frame, scale, right: 52, lines: 3 }),
    ]);
  }

  const set = say.set(data.set.weight, data.set.reps);
  // The set and its dots share the room before the 1RM.
  const setWidth = Math.min(set.length * 6.8 * scale, Math.max(set.length * 6.8, 48));
  const dots = Math.min(data.set.reps, 12);
  const from = 19 + setWidth;
  const step = Math.min(extra ? 40 : 9, (92 + extra - from) / dots);
  const arrow = from + dots * step + 1;
  const value = number(data.value);

  return onCard(colors, [
    art([
      ...Array.from({ length: dots }, (_, index) =>
        circle(
          round(from + index * step + 3),
          86,
          round(Math.min(extra ? 4 : 3.2, step * 0.36)),
          colors.label
        )
      ),
      path(`M${round(arrow)} 86h8m-3.5-3.5l3.5 3.5-3.5 3.5`, {
        stroke: colors.label,
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      }),
      rect(112 + extra, 75, 38, 22, 11, colors.accent),
    ]),
    mark(set, { x: 12, y: 90.5, room: setWidth + 5, size: 12, scale, color: colors.label }),
    mark(say.oneRepMax, {
      x: 131 + extra,
      y: 90.5,
      room: 34,
      size: 12.5,
      scale,
      align: "center",
      weight: "800",
      color: colors.ink,
    }),
    name,
    numberText(value, {
      frame,
      scale,
      top: 29,
      size: fitNumber(value, 108 + extra, 40),
      weight: "800",
      letterSpacing: -1.3,
      color: colors.number,
      unit: say.kg,
      unitColor: colors.label,
    }),
  ]);
}

/** The arc is the 1RM. Grey is what was lifted, dashed the rest of the way. */
export function oneRepMaxArc({ data, frame, scale, colors, say, number }) {
  const shift = frame.extra / 2;
  const cx = 79.5;
  const name = nameText(data.exercise, colors.label, { frame, scale });

  if (!data.value) {
    return onCard(colors, [
      art(
        [
          path("M10.5 102A69 69 0 0 1 148.5 102", {
            stroke: colors.accent,
            strokeWidth: 8,
            strokeDasharray: "3 5",
            opacity: 0.75,
          }),
        ],
        shift
      ),
      name,
      messageText(say.oneRepMaxEmptyShort, colors.number, {
        frame,
        scale,
        left: shift + 28,
        right: shift + 28,
        size: 13.5,
        leading: 3.5,
        align: "center",
      }),
    ]);
  }

  const lifted = share(data);
  const point = (part, radius = 69) => {
    const angle = Math.PI * (1 - part);

    return [round(cx + radius * Math.cos(angle)), round(102 - radius * Math.sin(angle))];
  };
  const arc = (from, to) => `M${point(from).join(" ")}A69 69 0 0 1 ${point(to).join(" ")}`;
  const value = number(data.value);
  const label = (words, y, color) =>
    mark(words, { x: shift + cx, y, room: 74, size: 11, scale, align: "center", color });

  return onCard(colors, [
    art(
      [
        path(arc(0, lifted), { stroke: colors.surfaceStrong, strokeWidth: 8 }),
        lifted < 0.99
          ? path(arc(lifted, 1), { stroke: colors.accent, strokeWidth: 8, strokeDasharray: "3 2.5" })
          : null,
        line(...point(lifted, 62), ...point(lifted, 76), colors.accent, 3),
      ],
      shift
    ),
    label(say.set(data.set.weight, data.set.reps), 54.5, colors.label),
    text(value, {
      left: shift + cx - 56,
      width: 112,
      align: "center",
      y: 82.5,
      size: fitNumber(value, 98, 34),
      weight: "800",
      color: colors.number,
      fits: true,
    }),
    label(say.kgOneRepMax, 98.5 + (scale - 1) * 4, colors.accentText),
    name,
  ]);
}

/** The 1RM is the top. The dot is how far up the set got. */
export function oneRepMaxMountain({ data, frame, scale, colors, say, number }) {
  const { extra } = frame;
  const name = nameText(data.exercise, colors.label, { frame, scale, right: 48, lines: 2 });
  const back = polygon([[96, 104], [156, 62], [196, 104]], colors.surfaceStrong, { opacity: 0.6 });
  const mountain = polygon([[72, 112], [129, 42], [182, 112]], colors.surface);

  if (!data.value) {
    return onCard(colors, [
      art(
        [
          back,
          mountain,
          line(129, 42, 129, 21, colors.label),
          path("M129 20L146 26L129 32z", dashed(colors.accent, 1.8)),
        ],
        extra
      ),
      name,
      messageText(say.oneRepMaxEmptyShort, colors.number, { frame, scale, right: 75, lines: 3 }),
    ]);
  }

  const height = Math.max(0.7, share(data)) - 0.18;
  const x = round(80 + 49 * height);
  const y = round(104 - 62 * height);
  const value = number(data.value);

  return onCard(colors, [
    art(
      [
        back,
        mountain,
        polygon(
          [[129, 42], [114, 57], [122, 55], [128, 62], [135, 54], [141.5, 58]],
          colors.number,
          { opacity: 0.9 }
        ),
        share(data) < 0.99 ? path(`M${x} ${y}L128 42`, dashed(colors.accent, 2.4)) : null,
        circle(x, y, 4, colors.accent),
        line(129, 42, 129, 21, colors.number),
        polygon([[129, 20], [146, 26], [129, 32]], colors.accent),
      ],
      extra
    ),
    mark(say.set(data.set.weight, data.set.reps), {
      x: 150 + extra,
      y: 97,
      room: 56,
      size: 11,
      scale,
      align: "right",
      color: colors.label,
    }),
    name,
    numberText(value, {
      frame,
      scale,
      bottom: 25,
      size: fitNumber(value, 90 + extra, 34),
      weight: "800",
      letterSpacing: -1.2,
      color: colors.number,
    }),
    mark(say.kgOneRepMax, { x: 12, y: 92.3, room: 76, size: 12, scale, color: colors.accentText }),
  ]);
}

/** The number itself is filled as far up as the set reaches. */
export function oneRepMaxFilled({ data, frame, scale, colors, say, number }) {
  const { width, extra } = frame;
  const name = nameText(data.exercise, colors.ink, { frame, scale });

  if (!data.value) {
    return {
      background: colors.accent,
      nodes: [
        art([rect(0, 62, width, 42, 0, colors.accentLight)]),
        name,
        messageText(say.oneRepMaxEmptyShort, colors.ink, { frame, scale, right: 40 }),
      ],
    };
  }

  const value = number(data.value);
  const size = fitNumber(value, 146 + extra, 54);
  const baseline = /[.,]/.test(value) ? 92 : 95;
  const top = round(baseline - size * 0.72 * share(data));
  const digits = {
    left: 9,
    width: width - 11,
    y: baseline,
    size,
    weight: "900",
    letterSpacing: -size * 0.03,
    color: colors.ink,
    fits: true,
  };

  return {
    background: colors.accent,
    nodes: [
      art([rect(0, top, width, CARD_HEIGHT - top, 0, colors.accentLight)]),
      text(value, { ...digits, opacity: 0.34 }),
      box({ left: 0, top, width, height: CARD_HEIGHT - top, clip: true }, [
        text(value, { ...digits, y: baseline - top }),
      ]),
      mark(say.fromSet(data.set.weight, data.set.reps), {
        x: 12,
        y: 39 + (scale - 1) * 8,
        room: width - 20,
        size: 11.5,
        scale,
        color: colors.ink,
      }),
      name,
    ],
  };
}
