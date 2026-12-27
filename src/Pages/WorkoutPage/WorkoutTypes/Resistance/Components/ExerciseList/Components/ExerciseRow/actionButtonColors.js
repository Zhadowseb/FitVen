import { withAlpha } from "@resources/GlobalStyling/colors";

/**
 * A small button for a note or a history, in the accent the user has chosen:
 * the same whether there is anything behind it or not, so it never looks
 * switched off, and fuller with a clear edge while what it opens is open.
 *
 * `ink` is for the icon and the text. In the dark theme it is the accent
 * itself; on a light card that is too pale to read on its own tint, and
 * `primaryText` is the same accent, darker.
 */
export function actionButtonColors(theme, isOpen) {
  return {
    surface: {
      backgroundColor: withAlpha(theme.primary, isOpen ? 0.24 : 0.1),
      borderColor: withAlpha(theme.primary, isOpen ? 0.9 : 0.35),
    },
    ink: theme.primaryText ?? theme.primary,
  };
}
