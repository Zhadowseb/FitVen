import { Pressable, View } from "react-native";

import CardGuard from "./CardGuard";
import styles from "./CardHolderStyle";
import { CardTextContext } from "@contexts/CardTextContext";
import { MAX_CARD_TEXT } from "@utils/homeWidgets";

/**
 * One card's place on Home: where it stands, what catches its failure, and its tap.
 *
 * `onPress` is the one tap of a card that has only one, said by `label`; a card with
 * several places to tap brings its own. `editing` is the page's, the same for every
 * card: nothing on the card answers then, and `removeSlot` and `gearSlot` are drawn
 * on its corners.
 */
export default function CardHolder({
  rect,
  resetKey,
  label,
  onPress,
  editing = false,
  removeSlot = null,
  gearSlot = null,
  children,
}) {
  const { id, x, y, w, h } = rect;
  const card = (
    <CardGuard id={id} width={w} height={h} resetKey={resetKey}>
      {children}
    </CardGuard>
  );

  return (
    <View style={[styles.holder, { left: x, top: y, width: w, height: h }]}>
      <CardTextContext.Provider value={MAX_CARD_TEXT}>
        <View style={styles.card} pointerEvents={editing ? "none" : "auto"}>
          {onPress ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={label}
              onPress={onPress}
              style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            >
              {card}
            </Pressable>
          ) : (
            card
          )}
        </View>
      </CardTextContext.Provider>
      {editing ? (
        <>
          <View style={styles.removeSlot}>{removeSlot}</View>
          <View style={styles.gearSlot}>{gearSlot}</View>
        </>
      ) : null}
    </View>
  );
}
