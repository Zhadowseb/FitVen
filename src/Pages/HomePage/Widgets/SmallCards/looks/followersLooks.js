// Followers, looks B to E: rings, crowd, photos, wall.
//
// `fresh` null is "nobody knows who is new": then nobody is marked as new, and
// nobody is dimmed as already known. `count` null is "not known without a
// connection": the drawing for nobody yet, in grey.
import {
  art,
  block,
  box,
  circle,
  dashed,
  fitLine,
  fitNumber,
  group,
  messageText,
  nameText,
  numberEm,
  numberText,
  onCard,
  path,
  person,
  rect,
  round,
} from "../parts";

const emptyColor = (data, colors) => (data.count === null ? colors.surfaceStrong : colors.accent);

function countOrOffline(
  { data, frame, scale, colors, say, number },
  { room, size, letterSpacing }
) {
  if (data.count === null) {
    return messageText(say.followersOffline, colors.number, { frame, scale, right: 76, lines: 3 });
  }

  const value = number(data.count);

  return numberText(value, {
    frame,
    scale,
    bottom: 10,
    size: fitNumber(value, room + frame.extra, size),
    weight: "800",
    letterSpacing,
    color: colors.number,
  });
}

/** Each ring's radius and how many it holds, from the inside out. */
const RINGS = [
  [16, 5],
  [30, 10],
  [44, 14],
];

/** You in the middle, and up to 29 others around. */
export function followersRings(given) {
  const { data, frame, scale, colors, say } = given;
  const cx = 122;
  const cy = 43;
  const count = Math.min(data.count ?? 0, 29);
  const shapes = RINGS.map(([radius]) =>
    circle(cx, cy, radius, "none", {
      stroke: colors.surfaceStrong,
      strokeWidth: 1.3,
      opacity: 0.8,
      ...(count ? null : { strokeDasharray: "3 4" }),
    })
  );
  let placed = 0;

  RINGS.forEach(([radius, holds], ring) => {
    const here = Math.min(holds, count - placed);

    for (let index = 0; index < here; index += 1) {
      const angle = -1.1 + ring * 0.7 + (index * 2 * Math.PI) / Math.max(here, 3);
      const fresh = placed < (data.fresh ?? 0);

      shapes.push(
        circle(
          round(cx + radius * Math.cos(angle)),
          round(cy + radius * Math.sin(angle)),
          fresh ? 5 : 3.6,
          fresh ? colors.accent : colors.label,
          { stroke: colors.card, strokeWidth: 1.5 }
        )
      );
      placed += 1;
    }
  });

  return onCard(colors, [
    art([...shapes, circle(cx, cy, 7, colors.number)], frame.extra),
    nameText(say.followers, colors.label, { frame, scale, right: 60, shrink: true }),
    countOrOffline(given, { room: 72, size: 40, letterSpacing: -1.3 }),
  ]);
}

/** Heads and shoulders, a second row behind the first. */
export function followersCrowd({ data, frame, scale, colors, say, number }) {
  const row = 8 + Math.floor(frame.extra / 18.2);
  const count = Math.min(data.count ?? 0, 2 * row + 1);
  const front = Math.min(row, count);
  const edge = { stroke: colors.card, strokeWidth: 2 };
  const figure = (x, y, fill) => [
    path(`M${round(x - 9)} ${y + 28}c0-13 3.5-17 9-17s9 4 9 17z`, { fill, ...edge }),
    circle(round(x), y + 3, 6.6, fill, edge),
  ];
  const behind = (_, index) => figure(7 + index * 18.2, 63, colors.surface);
  const inFront = (_, index) =>
    figure(16 + index * 18.2, 81, index < (data.fresh ?? 0) ? colors.accent : colors.surfaceStrong);
  const place = (_, index) =>
    circle(
      round(16 + index * 18.2),
      86,
      6,
      "none",
      dashed(index ? colors.surfaceStrong : emptyColor(data, colors), 1.6)
    );
  const nodes = [
    art(
      count
        ? [
            ...Array.from({ length: count - front }, behind),
            ...Array.from({ length: front }, inFront),
          ].flat()
        : Array.from({ length: row }, place)
    ),
    nameText(say.followers, colors.label, { frame, scale, shrink: true }),
  ];

  if (data.count === null) {
    nodes.push(messageText(say.followersOffline, colors.number, { frame, scale, top: 34, until: 77 }));
  } else {
    const value = number(data.count);

    nodes.push(
      numberText(value, {
        frame,
        scale,
        top: 25,
        size: fitNumber(value, 135 + frame.extra, 36),
        weight: "800",
        letterSpacing: -1.3,
        color: colors.number,
      })
    );
  }

  return onCard(colors, nodes);
}

const PRINTS = [
  [104, 42, 7],
  [84, 22, -9],
  [112, 2, 12],
];

/** The three newest, as prints. A new one is underlined. */
export function followersPhotos(given) {
  const { data, frame, scale, colors, say } = given;
  const shown = Math.min(3, data.count ?? 0);
  const prints = [];

  for (let index = shown - 1; index >= 0; index -= 1) {
    const [x, top, rotate] = PRINTS[index];
    const print = { left: x + frame.extra, top, width: 43, height: 52, radius: 3, rotate };
    const picture = person({
      left: 4,
      top: 4,
      size: 35,
      radius: 0,
      uri: data.people[index]?.avatarUrl ?? null,
      colors: colors.personOnPaper,
    });
    const underline = box({
      left: 4,
      top: 43,
      width: 35,
      height: 4,
      radius: 2,
      background: colors.accentOnPaper,
    });

    prints.push(
      box({ ...print, left: print.left + 1.5, top: top + 2, background: "#000000", opacity: 0.3 }),
      box(
        { ...print, background: colors.sheet },
        index < (data.fresh ?? 0) ? [picture, underline] : [picture]
      )
    );
  }

  if (!shown) {
    prints.push(
      art(
        [
          group("rotate(7 125 60)", [
            rect(104, 32, 43, 52, 3, "none", dashed(emptyColor(data, colors))),
          ]),
        ],
        frame.extra
      )
    );
  }

  return onCard(colors, [
    ...prints,
    nameText(say.followers, colors.label, { frame, scale, right: 75, shrink: true }),
    countOrOffline(given, { room: 78, size: 42, letterSpacing: -1.4 }),
  ]);
}

const SHOULDERS = "c0-7 3.3-9.5 8.6-9.5s8.6 2.5 8.6 9.5";

/** A wall of faces, with an empty place for the next one. */
export function followersWall({ data, frame, scale, colors, say, number }) {
  const { width } = frame;
  const offline = data.count === null;
  const across = 6 + Math.round(frame.extra / 27.5);
  const size = width / across;
  const count = Math.min(2 * across, data.count ?? 0);
  const shades = offline
    ? { even: colors.surface, odd: colors.card, figure: colors.surfaceStrong, next: colors.surfaceStrong }
    : {
        even: colors.accentWall,
        odd: colors.accentDark,
        figure: colors.accentMid,
        next: colors.accentPale,
      };
  const outline = {
    fill: "none",
    stroke: shades.next,
    strokeWidth: 1.6,
    strokeDasharray: "3 2.4",
  };
  const shapes = [];
  const faces = [];

  for (let index = 0; index < 2 * across; index += 1) {
    const x = round((index % across) * size);
    const y = index < across ? 0 : round(size);

    if (index < count) {
      const known = data.fresh !== null && index >= data.fresh;

      faces.push(
        person({
          left: x,
          top: y,
          size: size + 0.3,
          radius: 0,
          uri: data.people[index]?.avatarUrl ?? null,
          colors: colors.personOnAccent,
          dim: known ? { color: colors.accentDark, opacity: 0.5 } : null,
        })
      );
      continue;
    }

    const odd = (index + (index >= across ? 1 : 0)) % 2;

    shapes.push(rect(x, y, size + 0.4, size + 0.4, 0, odd ? shades.odd : shades.even));
    shapes.push(
      ...(index === count
        ? [
            circle(x + 13.2, y + 10.5, 4.6, "none", outline),
            path(`M${round(x + 4.6)} ${round(y + 27)}${SHOULDERS}`, outline),
          ]
        : [
            circle(x + 13.2, y + 10.5, 4.4, shades.figure),
            path(`M${round(x + 4.6)} ${round(y + size)}${SHOULDERS}z`, { fill: shades.figure }),
          ])
    );
  }

  if (offline) {
    return onCard(colors, [
      art(shapes),
      messageText(say.followersOffline, colors.number, {
        frame,
        scale,
        size: 13,
        top: 2 * size + 8,
        until: 99,
      }),
    ]);
  }

  const value = number(data.count);
  const numberSize = fitNumber(value, (data.count > 999 ? 84 : 100) + frame.extra, 46);
  const room = width - 24 - numberEm(value) * numberSize;

  return {
    background: colors.accent,
    nodes: [
      art(shapes),
      ...faces,
      block(say.followers, {
        keep: true,
        color: colors.ink,
        left: width - 12 - room,
        width: room,
        bottom: 14,
        align: "right",
        size: fitLine(say.followers, room, 13 * scale),
        lineHeight: 15 * scale,
        lines: 1,
      }),
      numberText(value, {
        frame,
        scale,
        x: 9,
        bottom: 4,
        size: numberSize,
        letterSpacing: -2,
        color: colors.ink,
      }),
    ],
  };
}
