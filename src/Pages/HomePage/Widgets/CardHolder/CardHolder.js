import { Pressable, View, useColorScheme } from "react-native";
import Animated from "react-native-reanimated";
import { useTranslation } from "@localization";

import CardGuard from "./CardGuard";
import styles from "./CardHolderStyle";
import ChosenFrame, { ChosenField } from "../Editing/ChosenFrame";
import { GOES, SLIDES } from "../Editing/moves";
import useHold from "../Editing/useHold";
import { useTurn } from "../Editing/useWobbleClock";
import { CardTextContext } from "@contexts/CardTextContext";
import { Colors } from "@resources/GlobalStyling/colors";
import { cardName } from "@utils/homeCardTexts";
import { hasGear, isWide, nextSize, wobbleOf } from "@utils/homeEditing";
import { MAX_CARD_TEXT } from "@utils/homeWidgets";

/**
 * One card's place on Home: where it stands, what catches its failure, its tap, and the
 * hold that starts editing.
 *
 * `onPress` is the one tap of a card that has only one, said by `label`; a card with
 * several places to tap brings its own. While Home is edited (`editing`, useHomeEditing's)
 * nothing on the card answers, and EditField is over it.
 */
export default function CardHolder({
  item,
  rect,
  pageWidth,
  resetKey,
  label,
  onPress,
  editing = null,
  clock,
  reduceMotion = false,
  children,
}) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { id, x, y, w, h } = rect;
  const isOn = Boolean(editing?.isOn);
  const isChosen = isOn && editing.chosen === id;
  const turn = useTurn(clock, wobbleOf(id, isWide(w, pageWidth)), isOn && !isChosen && !reduceMotion);
  const hold = useHold({
    onHold: editing && !isOn ? () => editing.hold(id) : undefined,
    onRelease: editing?.release,
  });
  // The friends have no surface of their own, so they get one to be seen as a card.
  const isBare = item.kind === "friends";
  const card = (
    <CardGuard id={id} width={w} height={h} resetKey={resetKey}>
      {children}
    </CardGuard>
  );

  return (
    <Animated.View
      layout={editing?.isMoving ? SLIDES : undefined}
      exiting={editing ? GOES : undefined}
      {...hold}
      style={[styles.holder, { left: x, top: y, width: w, height: h }, isChosen && styles.chosen]}
    >
      <Animated.View style={[styles.card, turn]}>
        {isChosen ? <ChosenField rect={rect} pageWidth={pageWidth} /> : null}
        {isOn && isBare && !isChosen ? (
          <View
            pointerEvents="none"
            style={[
              styles.surface,
              { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
            ]}
          />
        ) : null}
        <CardTextContext.Provider value={MAX_CARD_TEXT}>
          <View
            style={[styles.card, isOn && isBare && styles.inSurface]}
            pointerEvents={isOn ? "none" : "auto"}
            accessibilityElementsHidden={isOn}
            importantForAccessibility={isOn ? "no-hide-descendants" : "auto"}
          >
            {onPress ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={label}
                accessibilityActions={
                  editing ? [{ name: "edit", label: t("home.widgets.edit.title") }] : undefined
                }
                onAccessibilityAction={() => editing?.start(id)}
                onPress={onPress}
                style={({ pressed }) => [styles.card, pressed && !isOn && styles.pressed]}
              >
                {card}
              </Pressable>
            ) : (
              card
            )}
          </View>
        </CardTextContext.Provider>
        {isOn && reduceMotion && !isChosen ? (
          <View
            pointerEvents="none"
            style={[isBare ? styles.surface : styles.still, styles.edge, { borderColor: theme.quietText }]}
          />
        ) : null}
      </Animated.View>
      {isOn ? <EditField item={item} isChosen={isChosen} editing={editing} /> : null}
      {isChosen && !editing.isHeld ? (
        <ChosenFrame item={item} rect={rect} pageWidth={pageWidth} onResize={editing.resize} />
      ) : null}
    </Animated.View>
  );
}

/**
 * The whole card as one thing to choose, and for a screen reader to move and remove.
 * Dragging, when it comes, is this field's and nothing else's.
 */
function EditField({ item, isChosen, editing }) {
  const { t } = useTranslation();
  const { id, kind } = item;
  const name = cardName(kind, t);
  const actions = {
    up: () => editing.step(id, -1),
    down: () => editing.step(id, 1),
    ...(nextSize(item) === null ? null : { size: () => editing.resize(id) }),
    ...(hasGear(kind) ? { look: () => editing.openSettings(id) } : null),
    remove: () => editing.remove(id),
  };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: isChosen }}
      accessibilityActions={Object.keys(actions).map((action) => ({
        name: action,
        label: t(`home.widgets.edit.${action}`, { name }),
      }))}
      onAccessibilityAction={({ nativeEvent }) => actions[nativeEvent.actionName]?.()}
      onPress={() => editing.choose(id)}
      style={styles.field}
    />
  );
}
