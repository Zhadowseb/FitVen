import { createContext, useContext } from "react";
import { useWindowDimensions } from "react-native";

import { cardTextScale } from "@utils/homeWidgets";

/**
 * How large the text may get inside Home's cards, for ThemedText. Undefined
 * everywhere else: there the text follows the phone.
 */
export const CardTextContext = createContext(undefined);

/** The text size a card on Home is to make room for; 1 outside Home's cards. */
export function useCardTextScale() {
  const limit = useContext(CardTextContext);
  const { fontScale } = useWindowDimensions();

  return limit === undefined ? 1 : cardTextScale(fontScale);
}
