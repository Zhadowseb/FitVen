import { useState } from "react";
import { Pressable, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles, { TILE_GAP, TILE_WIDTH } from "./LookPickerStyle";
import { Colors } from "@resources/GlobalStyling/colors";
import Checkmark from "@resources/Icons/UI-icons/Checkmark";
import { LOOKS, smallCardHeight } from "@utils/homeWidgets";
import { SMALL_CARDS } from "../SmallCards";

/** The five looks as the real card, with the person's own number. One is chosen. */
export default function LookPicker({ kind, look, state, data, onPick }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [room, setRoom] = useState(0);
  const Card = SMALL_CARDS[kind];
  const width = room ? Math.floor((room - 2 * TILE_GAP) / 3) : TILE_WIDTH;
  const height = smallCardHeight(width);

  return (
    <View
      accessibilityRole="radiogroup"
      onLayout={(event) => setRoom(event.nativeEvent.layout.width)}
      style={styles.looks}
    >
      {LOOKS.map((one, index) => {
        const isChosen = one === look;

        return (
          <Pressable
            key={one}
            accessibilityRole="radio"
            accessibilityState={{ selected: isChosen }}
            accessibilityLabel={t("smallCards.settings.lookA11y", {
              name: t(`smallCards.looks.${kind}.${one}`),
              position: index + 1,
              count: LOOKS.length,
            })}
            onPress={() => onPick(one)}
            style={{ width, height }}
          >
            {/* The button speaks for the card, as its holder does on Home. */}
            <View
              pointerEvents="none"
              accessibilityElementsHidden
              importantForAccessibility="no-hide-descendants"
            >
              <Card
                look={one}
                size="S"
                width={width}
                height={height}
                state={state}
                data={data}
                preview
              />
            </View>
            {isChosen ? (
              <>
                <View pointerEvents="none" style={[styles.ring, { borderColor: theme.primary }]} />
                <View
                  pointerEvents="none"
                  style={[
                    styles.check,
                    { backgroundColor: theme.primary, borderColor: theme.cardBackground },
                  ]}
                >
                  <Checkmark width={17} height={17} color={theme.ink} thickness={3} />
                </View>
              </>
            ) : (
              // The sheet has the colour of most cards.
              <View
                pointerEvents="none"
                style={[styles.edge, { borderColor: theme.overlayStrong }]}
              />
            )}
          </Pressable>
        );
      })}
    </View>
  );
}
