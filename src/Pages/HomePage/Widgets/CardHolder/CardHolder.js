import { useMemo } from "react";
import { Pressable, View, useColorScheme } from "react-native";
import { GestureDetector } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import { useTranslation } from "@localization";

import CardGuard from "./CardGuard";
import styles from "./CardHolderStyle";
import useCardPlace from "./useCardPlace";
import CardMarks from "../Editing/CardMarks";
import ChosenFrame, { ChosenField } from "../Editing/ChosenFrame";
import { GOES } from "../Editing/moves";
import { useTurn } from "../Editing/useWobbleClock";
import { CardTextContext } from "@contexts/CardTextContext";
import { Colors } from "@resources/GlobalStyling/colors";
import { nameOfCard } from "@utils/homeCardTexts";
import { hasGear, isWide, nextSize, wobbleOf } from "@utils/homeEditing";
import { MAX_CARD_TEXT } from "@utils/homeWidgets";

/**
 * One card's place on Home: where it stands, what catches its failure, its tap, and the
 * finger that holds and drags it (`drag`, useCardDrag). Without `drag` it only stands there.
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
  drag = null,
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
  const wobble = useMemo(() => wobbleOf(id, isWide(w, pageWidth)), [id, pageWidth, w]);
  const { place, layer, y: standsAt } = useCardPlace({
    rect: { id, x, y },
    drag,
    slides: Boolean(editing?.isMoving),
    // Over the other cards, and under every remove button.
    front: isChosen ? 4 : 0,
  });
  const turn = useTurn(clock, wobble, {
    on: isOn && !isChosen && !reduceMotion,
    drag,
    y: standsAt,
    h,
  });
  const gesture = useMemo(() => drag?.gestureOf(id), [drag, id]);
  // The friends have no surface of their own, so they get one to be seen as a card.
  const isBare = item.kind === "friends";
  const card = (
    <CardGuard id={id} width={w} height={h} resetKey={resetKey}>
      {children}
    </CardGuard>
  );

  const holder = (
    <Animated.View
      collapsable={false}
      exiting={editing ? GOES : undefined}
      style={[styles.holder, { width: w, height: h }, place, layer]}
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
      {isChosen ? <ChosenFrame rect={rect} pageWidth={pageWidth} /> : null}
    </Animated.View>
  );

  // The holder never changes its place in the tree: a finger may be on it.
  return drag ? (
    <>
      <GestureDetector gesture={gesture}>{holder}</GestureDetector>
      {isOn ? (
        <CardMarks
          item={item}
          rect={rect}
          pageWidth={pageWidth}
          editing={editing}
          drag={drag}
          place={place}
          turn={turn}
        />
      ) : null}
    </>
  ) : (
    holder
  );
}

/**
 * The whole card as one thing for a screen reader to choose, move and remove. A finger's
 * tap and drag are the holder's gesture.
 */
function EditField({ item, isChosen, editing }) {
  const { t } = useTranslation();
  const { id, kind } = item;
  const name = nameOfCard(item, t);
  const actions = {
    up: () => editing.step(id, -1),
    down: () => editing.step(id, 1),
    ...(nextSize(item) === null ? null : { size: () => editing.resize(id) }),
    ...(hasGear(kind) ? { look: () => editing.openSettings(id) } : null),
    remove: () => editing.remove(id),
  };
  const choose = () => editing.choose(id);

  return (
    <View
      accessible
      accessibilityRole="button"
      accessibilityLabel={name}
      accessibilityState={{ selected: isChosen }}
      accessibilityActions={[
        { name: "activate" },
        ...Object.keys(actions).map((action) => ({
          name: action,
          label: t(`home.widgets.edit.${action}`, { name }),
        })),
      ]}
      onAccessibilityAction={({ nativeEvent }) =>
        (nativeEvent.actionName === "activate" ? choose : actions[nativeEvent.actionName])?.()
      }
      onAccessibilityTap={choose}
      style={styles.field}
    />
  );
}
