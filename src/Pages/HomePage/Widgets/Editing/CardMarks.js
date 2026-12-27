import { Pressable, View, useColorScheme } from "react-native";
import Animated from "react-native-reanimated";
import { useTranslation } from "@localization";

import styles from "./CardMarksStyle";
import { SLIDES } from "./moves";
import { useTurn } from "./useWobbleClock";
import { CardGear } from "../CardSettings";
import { Colors } from "@resources/GlobalStyling/colors";
import Close from "@resources/Icons/UI-icons/Close";
import { cardName } from "@utils/homeCardTexts";
import { hasGear, isWide, wobbleOf } from "@utils/homeEditing";

/**
 * A card's remove button, and its gear when it has looks to choose from. They lie over
 * every card, the chosen one and its shadow too. What is seen rocks with the card; the
 * fields for the finger, 44 x 44, do not. No two fields meet, also on a narrow phone.
 */
export default function CardMarks({ item, rect, pageWidth, editing, clock, reduceMotion }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { id, x, y, w, h } = rect;
  const isStill = editing.chosen === id || reduceMotion;
  const turn = useTurn(clock, wobbleOf(id, isWide(w, pageWidth)), !isStill);
  const name = cardName(item.kind, t);
  const gear = hasGear(item.kind);
  const ring = { boxShadow: `0px 0px 0px 2.5px ${theme.background}` };

  return (
    <Animated.View
      layout={SLIDES}
      pointerEvents="box-none"
      style={[styles.place, { left: x, top: y, width: w, height: h }]}
    >
      <Animated.View pointerEvents="none" style={[styles.seen, turn]}>
        <View style={[styles.remove, ring, { backgroundColor: theme.danger }]}>
          <Close width={14} height={14} color={Colors.dark.title} thickness={3.4} />
        </View>
        {gear ? (
          <View style={[styles.gear, ring]}>
            <CardGear />
          </View>
        ) : null}
      </Animated.View>
      {gear ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("smallCards.settings.open", { title: name })}
          onPress={() => editing.openSettings(id)}
          style={[styles.field, styles.low]}
        />
      ) : null}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("home.widgets.edit.remove", { name })}
        onPress={() => editing.remove(id)}
        style={[styles.field, styles.high]}
      />
    </Animated.View>
  );
}
