import { withAlpha } from "@resources/GlobalStyling/colors";

/**
 * A small button for a note or a history: the same whether there is anything
 * behind it or not, so it never looks switched off, and lighter while what it
 * opens is open.
 */
export function actionButtonColors(theme, isOpen) {
  return {
    backgroundColor: withAlpha(theme.title, isOpen ? 0.18 : 0.08),
    borderColor: withAlpha(theme.title, isOpen ? 0.4 : 0.14),
  };
}
