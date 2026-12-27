// Workouts in all, looks B to E: next goal, punch card, race number, light board.
import {
  art,
  box,
  circle,
  fitNumber,
  ground,
  mark,
  nameText,
  numberText,
  onCard,
  path,
  rect,
  round,
  text,
} from "../parts";

const FIRST_GOALS = [10, 25, 50, 75, 100];

/** The round number behind and the one ahead. */
export function goalAround(count) {
  const next = FIRST_GOALS.findIndex((goal) => count < goal);

  if (next >= 0) return [next ? FIRST_GOALS[next - 1] : 0, FIRST_GOALS[next]];

  const step = count < 500 ? 50 : count < 2000 ? 100 : 500;
  const goal = (Math.floor(count / step) + 1) * step;

  return [goal - step, goal];
}

export function totalGoal({ data, frame, scale, colors, say, number }) {
  const { count } = data;
  const [from, goal] = goalAround(count);
  const part = (count - from) / (goal - from);
  const width = 135 + frame.extra;
  const value = number(count);

  return onCard(colors, [
    art([
      rect(12, 86, width, 7, 3.5, colors.surface),
      part
        ? rect(12, 86, Math.max(7, width * part), 7, 3.5, colors.accent)
        : circle(15.5, 89.5, 3.5, colors.accent),
    ]),
    mark(count ? say.toGo(goal - count, goal) : say.firstGoal(goal), {
      x: 147 + frame.extra,
      y: 79,
      room: width,
      size: 12,
      scale,
      align: "right",
      color: colors.label,
    }),
    nameText(say.total, colors.label, { frame, scale, shrink: true }),
    numberText(value, {
      frame,
      scale,
      top: 28,
      size: fitNumber(value, width, count > 999 ? 36 : 40),
      weight: "800",
      letterSpacing: -1.4,
      color: colors.number,
    }),
  ]);
}

/** Ten holes to a card. The notches are real holes: Home shows through. */
export function totalPunchCard({ data, frame, scale, colors, say, number }) {
  const { width, extra } = frame;
  const { count } = data;
  const punched = count ? ((count - 1) % 10) + 1 : 0;
  const faint = { stroke: colors.black, opacity: 0.45 };
  const value = number(count);
  // Between the name and the perforation, so a larger name takes a little.
  const size = fitNumber(value, 135 + extra, Math.round(38 - (scale - 1) * 20));

  return {
    background: "transparent",
    nodes: [
      ground([
        path(
          `M18 0H${width - 18}a18 18 0 0 1 18 18V59a7 7 0 0 0 0 14V86a18 18 0 0 1-18 18H18a18 18 0 0 1-18-18V73a7 7 0 0 0 0-14V18a18 18 0 0 1 18-18z`,
          { fill: colors.paper }
        ),
      ]),
      art([
        path(`M12 66H${147 + extra}`, { ...faint, strokeWidth: 1.5, strokeDasharray: "3 4" }),
        ...Array.from({ length: 10 }, (_, index) => {
          const x = round(17 + index * (13.9 + extra / 9));

          return index < punched
            ? circle(x, 86, 5.6, index === punched - 1 ? colors.accentOnPaper : colors.black)
            : circle(x, 86, 4.8, "none", { ...faint, strokeWidth: 1.6 });
        }),
      ]),
      nameText(say.total, colors.black, { frame, scale, shrink: true }),
      numberText(value, {
        frame,
        scale,
        x: 11,
        top: 59 - 0.895 * size,
        size,
        letterSpacing: -1.6,
        color: colors.black,
      }),
    ],
  };
}

export function totalRaceNumber({ data, frame, scale, colors, say, number }) {
  const left = 17 + frame.extra / 2;
  const value = number(data.count);
  const size = fitNumber(value, 100, 48);
  const bib = { left, top: 35, width: 125, height: 62, radius: 5, rotate: -4 };
  const pin = (x, y, background) =>
    box({ left: x - 2.6, top: y - 2.6, width: 5.2, height: 5.2, radius: 2.6, background });

  return {
    background: colors.accent,
    nodes: [
      box({ ...bib, left: left + 2, top: 38, background: "#000000", opacity: 0.18 }),
      box({ ...bib, background: colors.sheet }, [
        box({ left: 0, top: 0, width: 125, height: 8, radius: 4, background: colors.black }),
        pin(7, 4, colors.sheet),
        pin(118, 4, colors.sheet),
        pin(7, 56, colors.pin),
        pin(118, 56, colors.pin),
        text(value, {
          left: 5,
          width: 115,
          align: "center",
          y: 22 + size * 0.55,
          size,
          weight: "900",
          color: colors.black,
          fits: true,
        }),
      ]),
      nameText(say.total, colors.ink, { frame, scale, shrink: true }),
    ],
  };
}

// Seven rows a digit, each a hex pair with its lights as bits.
const WIDE_DIGITS = [
  "0E11111111110E",
  "040C040404040E",
  "0E11010204081F",
  "1F02040201110E",
  "02060A121F0202",
  "1F101E0101110E",
  "0608101E11110E",
  "1F010204080808",
  "0E11110E11110E",
  "0E11110F01020C",
];
const NARROW_DIGITS = [
  "06090909090906",
  "02060202020207",
  "0609010204080F",
  "0E01010601010E",
  "010305090F0101",
  "0F080E01010906",
  "0608080E090906",
  "0F010102020404",
  "06090906090906",
  "06090907010106",
];
const ROWS = 7;

function lightColumns(count) {
  const narrow = count > 999;
  const columns = [];

  [...String(count)].forEach((digit, index) => {
    const glyph = (narrow ? NARROW_DIGITS : WIDE_DIGITS)[Number(digit)];

    if (index > 0) columns.push([]);

    for (let bit = narrow ? (digit === "1" ? 2 : 3) : 4; bit >= 0; bit -= 1) {
      columns.push(
        Array.from({ length: ROWS }, (_, row) => row).filter(
          (row) => (parseInt(glyph.slice(row * 2, row * 2 + 2), 16) >> bit) & 1
        )
      );
    }
  });

  return columns;
}

const dot = (x, y, radius) =>
  `M${round(x - radius)} ${round(y)}a${radius} ${radius} 0 1 0 ${round(2 * radius)} 0a${radius} ${radius} 0 1 0 ${round(-2 * radius)} 0z`;

export function totalLightBoard({ data, frame, scale, colors, say }) {
  const columns = lightColumns(data.count);
  const step = Math.min(data.count > 999 ? 9.4 : 8.2, 143 / columns.length);
  const across = Math.floor((147 + frame.extra) / step);
  const left = (frame.width - (across - 1) * step) / 2;
  const top = 65 - ((ROWS - 1) / 2) * step;
  const first = (across - columns.length) >> 1;
  // Two paths rather than up to three hundred circles.
  let lit = "";
  let unlit = "";

  for (let column = 0; column < across; column += 1) {
    for (let row = 0; row < ROWS; row += 1) {
      const x = left + column * step;
      const y = top + row * step;

      if (columns[column - first]?.includes(row)) lit += dot(x, y, round(step * 0.44));
      else unlit += dot(x, y, round(step * 0.2));
    }
  }

  return {
    background: colors.accentDark,
    nodes: [
      art([path(unlit, { fill: colors.accentMid }), path(lit, { fill: colors.accentPale })]),
      nameText(say.total, colors.accentPale, { frame, scale, shrink: true }),
    ],
  };
}
