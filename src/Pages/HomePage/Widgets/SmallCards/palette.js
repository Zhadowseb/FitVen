// A small card's colours. What the theme has a name for comes from the theme;
// the rest is worked out from its accent, so the cards follow light, dark and
// the colour somebody chose. Called while drawing, never at import: the accent
// themes change the Colors object in place.
import { mixHexColors } from "@utils/colorMix";

const BLACK = "#000000";
const WHITE = "#FFFFFF";
/** The accent the cards were drawn in, where the shades were picked by eye. */
const DRAWN_ACCENT = "#F7742E";
const DRAWN_SHADES = {
  accentLight: "#FFA670",
  accentDeep: "#E4601C",
  accentDark: "#3D1808",
  accentMid: "#6A2C10",
  accentPale: "#FFD9C2",
};

/** `lightTheme` is the light palette also in dark mode: paper stays paper. */
export function smallCardPalette({ theme, lightTheme, darkTheme, isDark }) {
  const accent = theme.primary;
  const whiteInk = String(theme.ink).toUpperCase() === WHITE;

  const shades = {
    // Under white numbers the lighter shades go darker instead, or the number
    // cannot be read.
    accentLight: whiteInk ? mixHexColors(accent, BLACK, 0.14) : mixHexColors(accent, WHITE, 0.35),
    accentDeep: whiteInk ? mixHexColors(accent, BLACK, 0.28) : mixHexColors(accent, BLACK, 0.08),
    accentDark: mixHexColors(accent, BLACK, 0.75),
    accentMid: mixHexColors(accent, BLACK, 0.57),
    accentPale: mixHexColors(accent, WHITE, 0.74),
    ...(String(accent).toUpperCase() === DRAWN_ACCENT ? DRAWN_SHADES : null),
  };

  return {
    ...shades,
    accent,
    ink: theme.ink,
    accentText: theme.primaryText,
    accentWall: mixHexColors(shades.accentDark, shades.accentMid, 0.45),
    accentOnPaper: lightTheme.primary,
    accentShade: mixHexColors(accent, BLACK, 0.22),
    accentMuted: mixHexColors(accent, theme.cardBackground, isDark ? 0.38 : 0.3),
    paper: isDark ? "#EDE9E2" : "#E2DCD1",
    paperMissing: isDark ? "#D5D2CC" : "#C4BDB0",
    black: "#14100C",
    sheet: "#FBFAF7",
    snow: "#F2F3F5",
    pin: "#B9BFCA",
    card: theme.cardBackground,
    border: theme.border,
    number: theme.title,
    label: theme.mutedStrong,
    labelMuted: mixHexColors(theme.mutedStrong, theme.cardBackground, 0.35),
    surface: isDark ? "#2A2F3A" : "#E4E7EC",
    surfaceStrong: isDark ? "#3D4451" : "#B9BFCA",
    person: { background: isDark ? "#4A4F5A" : "#C9CDD5", figure: isDark ? "#C4C7CF" : "#FFFFFF" },
    personOnAccent: { background: "#4A4F5A", figure: "#C4C7CF" },
    personOnPaper: { background: "#C9CDD5", figure: "#FFFFFF" },
    gold: darkTheme.record,
    metal: "#C9CED6",
    metalHole: "#8B909B",
  };
}
