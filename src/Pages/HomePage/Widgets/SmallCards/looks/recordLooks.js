// My record, looks B to E: medal, ruler, lifter, rays.
import {
  art,
  circle,
  dashed,
  fitLine,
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
  text,
  wordsEm,
} from "../parts";

function star(cx, cy, radius, fill) {
  return polygon(
    Array.from({ length: 10 }, (_, index) => {
      const angle = -Math.PI / 2 + (index * Math.PI) / 5;
      const reach = index % 2 ? radius * 0.45 : radius;

      return [cx + reach * Math.cos(angle), cy + reach * Math.sin(angle)];
    }),
    fill
  );
}

export function recordMedal({ data, frame, scale, colors, say, number }) {
  const x = 131;
  const y = 48;
  const name = nameText(data.exercise, colors.label, { frame, scale, right: 54, lines: 2 });

  if (!data.weight) {
    return onCard(colors, [
      art([circle(x, y, 17, "none", dashed(colors.accent))], frame.extra),
      name,
      messageText(say.noRecord, colors.number, { frame, scale, right: 52, lines: 3 }),
    ]);
  }

  const value = number(data.weight);

  return onCard(colors, [
    art(
      [
        polygon([[x - 17, 0], [x - 5, 0], [x + 5, 34], [x - 6, 34]], colors.accent),
        polygon([[x + 17, 0], [x + 5, 0], [x - 5, 34], [x + 6, 34]], colors.accentShade),
        circle(x, y, 17, colors.gold),
        circle(x, y, 13, "none", { stroke: colors.black, strokeOpacity: 0.28, strokeWidth: 1.5 }),
        star(x, y, 8, colors.black),
      ],
      frame.extra
    ),
    name,
    numberText(value, {
      frame,
      scale,
      bottom: 9,
      size: fitNumber(value, 108 + frame.extra, 42),
      weight: "800",
      letterSpacing: -1.4,
      color: colors.number,
      unit: say.kg,
      unitColor: colors.label,
    }),
  ]);
}

/** A ruler with the record under its pointer: half a kilo between the marks. */
export function recordRuler({ data, frame, scale, colors, say, number }) {
  const { width, extra } = frame;
  const pointer = 34;
  const name = nameText(data.exercise, colors.label, { frame, scale });
  const shapes = [rect(0, 75, width, 29, 0, colors.surface)];
  const tick = (x, long, opacity) =>
    line(x, 76, x, long ? 85 : 80, colors.label, 1.4, { opacity });

  if (!data.weight) {
    for (let x = 6; x < width; x += 12) shapes.push(tick(x, (x - 6) % 60 === 0, 0.5));

    return onCard(colors, [
      art(shapes),
      name,
      messageText(say.noRecord, colors.number, { frame, scale, top: 36, until: 74 }),
    ]);
  }

  const { weight } = data;
  const at = (kilos) => pointer + (kilos - weight) * 12;
  const marks = [];

  for (
    let kilos = Math.max(0, Math.ceil((weight - 3.5) * 2) / 2);
    at(kilos) < 162 + extra;
    kilos += 0.5
  ) {
    const x = at(kilos);
    const long = kilos % 2.5 === 0;

    shapes.push(tick(x, long, long ? 0.9 : 0.5));

    if (long && x > 14 && x < 143 + extra) marks.push([x, number(kilos)]);
  }

  shapes.push(
    polygon([[pointer - 5, 69], [pointer + 5, 69], [pointer, 76]], colors.accent),
    rect(pointer - 1.6, 73, 3.2, 31, 0, colors.accent)
  );

  // One size for the whole ruler, and none where the pointer stands.
  const size = Math.min(...marks.map(([, label]) => fitLine(label, 28, 11 * scale)));
  const labels = marks
    .filter(([x, label]) => Math.abs(x - pointer) > (wordsEm(label) * size) / 2 + 2)
    .map(([x, label]) =>
      mark(label, { x, y: 98, room: 29, size, align: "center", color: colors.label })
    );
  const value = number(weight);

  return onCard(colors, [
    art(shapes),
    ...labels,
    name,
    numberText(value, {
      frame,
      scale,
      top: 26,
      size: fitNumber(value, 100 + extra, 38),
      weight: "800",
      letterSpacing: -1.2,
      color: colors.number,
      unit: say.kg,
      unitColor: colors.label,
    }),
  ]);
}

/** Somebody holding the record over their head, the bar as wide as the card. */
export function recordLifter({ data, frame, scale, colors, say, number }) {
  const shift = frame.extra / 2;
  const bar = 72;
  const body = {
    stroke: colors.accent,
    strokeWidth: 6.5,
    strokeLinecap: "round",
    strokeLinejoin: "round",
  };
  const nodes = [
    art(
      [
        path(`M56 ${bar}L65 98H94L103 ${bar}`, body),
        path("M79.5 98V110", body),
        circle(79.5, 87, 6.6, colors.accent),
        rect(12 - shift, bar - 2.5, 135 + frame.extra, 5, 2.5, colors.number),
        rect(17 - shift, bar - 11, 5, 22, 2, colors.accent),
        rect(137 + shift, bar - 11, 5, 22, 2, colors.accent),
        rect(24 - shift, bar - 8, 4, 16, 2, colors.label),
        rect(131 + shift, bar - 8, 4, 16, 2, colors.label),
      ],
      shift
    ),
  ];

  if (data.weight) {
    const value = number(data.weight);

    // Between the plates, with the unit counted in.
    nodes.push(
      text(value, {
        left: shift + 28,
        width: 103,
        align: "center",
        y: bar - 8.5,
        size: fitNumber(value, 104 - 18 * scale, 34),
        weight: "900",
        color: colors.number,
        fits: true,
        unit: { text: say.kg, size: 12 * scale, color: colors.label },
      })
    );
  } else {
    nodes.push(
      mark(say.noRecord, {
        x: frame.width / 2,
        y: 51,
        room: frame.width - 14,
        size: 13.5,
        scale,
        align: "center",
        color: colors.number,
      })
    );
  }

  return onCard(colors, [...nodes, nameText(data.exercise, colors.label, { frame, scale })]);
}

export function recordRays({ data, frame, scale, colors, say, number }) {
  const cx = 52;
  const cy = 70;
  const reach = 190 + frame.extra * 1.6;
  const rays = Array.from({ length: 14 }, (_, index) => {
    const from = (index * Math.PI) / 7;
    const to = from + Math.PI / 14;

    return polygon(
      [
        [cx, cy],
        [cx + reach * Math.cos(from), cy + reach * Math.sin(from)],
        [cx + reach * Math.cos(to), cy + reach * Math.sin(to)],
      ],
      colors.accentLight,
      data.weight ? undefined : { opacity: 0.4 }
    );
  });
  const nodes = [art(rays), nameText(data.exercise, colors.ink, { frame, scale, lines: 2 })];

  if (data.weight) {
    const value = number(data.weight);
    const size = fitNumber(value, 112 + frame.extra, data.exercise.length > 18 ? 46 : 58);

    nodes.push(
      numberText(value, {
        frame,
        scale,
        x: 9,
        bottom: /[.,]/.test(value) ? 7 : 4,
        size,
        letterSpacing: -size * 0.045,
        color: colors.ink,
        unit: say.kg,
        unitSize: 15,
      })
    );
  } else {
    nodes.push(messageText(say.noRecord, colors.ink, { frame, scale, right: 40, size: 16 }));
  }

  return { background: colors.accent, nodes };
}
