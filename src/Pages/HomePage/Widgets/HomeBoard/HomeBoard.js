import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { formatNumber, useTranslation } from "@localization";

import styles from "./HomeBoardStyle";
import AddWidgetBox from "../AddWidgetBox/AddWidgetBox";
import CardHolder from "../CardHolder/CardHolder";
import useWobbleClock from "../Editing/useWobbleClock";
import { HOME_CARDS } from "../homeCards";
import useCards from "../useCards";
import { useReduceMotion } from "@resources/Components/animationHooks";
import { maxBottom } from "@utils/homeBoard";
import { nextSize } from "@utils/homeEditing";
import { cardLabel } from "@utils/homeCardTexts";
import { isHidden } from "@utils/homeCards";
import { closeUp, hasOnlyFriends, shownItems, toRects } from "@utils/homeLayout";
import { HOME_WIDGETS, lookOf, sizeOf, tapTarget } from "@utils/homeWidgets";

/** Which of its sizes a card has, and how many there are. */
function stepsOf(item) {
  if (!item || nextSize(item) === null) {
    return { index: 0, count: 1 };
  }

  const { sizes } = HOME_WIDGETS[item.kind];

  return { index: Math.max(0, sizes.indexOf(sizeOf(item))), count: sizes.length };
}

/**
 * The cards, where the layout has them. Only the board knows how wide it is, so
 * nothing is placed before it has been measured. `home` is what the cards are drawn
 * from (useHomeData), `navigation`, and what the page does for them.
 *
 * A card with nothing to say hides itself, and what is under it moves up. While Home is
 * edited it is there like the rest.
 *
 * `editing` is useHomeEditing's and `drag` useCardDrag's; without them Home can only be
 * looked at. `boardRef` is told where the cards stand, which is what an edit starts from,
 * and `onPlaced` that they do.
 */
export default function HomeBoard({ layout, home, editing = null, drag = null, boardRef = null, onPlaced, onAdd }) {
  const { t } = useTranslation();
  const reduceMotion = useReduceMotion();
  const [width, setWidth] = useState(0);
  const { cardOf, heights, away, text } = useCards(home, width);
  const { navigation } = home;
  const isEditing = Boolean(editing?.isOn);
  // While the finger that holds a card is still down, no place opens over it.
  const isOpen = isEditing && !editing.isHeld;
  const clock = useWobbleClock(isEditing && !reduceMotion);

  const all = useMemo(() => (layout ? shownItems(layout, away) : []), [away, layout]);
  const places = useMemo(
    () => (layout && width > 0 ? toRects(layout, width, away, text, heights) : []),
    [away, heights, layout, text, width]
  );
  const hidden = all.filter((item) => isHidden(cardOf(item))).map((item) => item.id);
  const items = isOpen ? all : all.filter((item) => !hidden.includes(item.id));
  const closed = closeUp(places, hidden);
  const rects = isOpen ? places : closed;
  const placed = new Map(rects.map((rect) => [rect.id, rect]));
  const cardHome = { ...home, hasCentreCard: items.some((item) => item.kind === "center") };

  useLayoutEffect(() => {
    if (boardRef) {
      boardRef.current =
        layout && width > 0 ? { layout, rects: places, closed, width, text, heights } : null;
    }

    drag?.sync({
      rects,
      width,
      snap: layout?.snap !== false,
      isOn: isEditing,
      size: stepsOf(all.find((item) => item.id === editing?.chosen)),
    });
  });

  const isPlaced = layout !== null && width > 0;

  useEffect(() => {
    if (isPlaced) {
      onPlaced?.();
    }
  }, [isPlaced, onPlaced]);

  // A card that is dragged to the bottom pushes the others further down.
  const bottom = rects.length > 0 ? maxBottom(rects) : 0;
  const v = drag?.v;
  const canvas = useAnimatedStyle(
    () => ({ height: v?.moved.value ? Math.max(bottom, maxBottom(v.rects.value)) : bottom }),
    [bottom, v]
  );

  const tapOf = (item, card) => {
    if (!card || item.kind === "tip" || item.kind === "now") {
      return undefined;
    }

    if (item.kind === "center" && card.state === "empty") {
      return home.onChooseCentre;
    }

    // It cannot show anything before it has an exercise.
    if (card.state === "choose") {
      return () => home.onChooseExercise?.(item.id);
    }

    const target = tapTarget(item, card.data);

    return target ? () => navigation.navigate(target.screen, target.params) : undefined;
  };
  const renderCard = (item) => {
    const rect = placed.get(item.id);

    if (!rect) {
      return null;
    }

    const Card = HOME_CARDS[item.kind];
    const card = cardOf(item);

    return (
      <CardHolder
        key={item.id}
        item={item}
        rect={rect}
        pageWidth={width}
        resetKey={`${home.refreshKey} ${item.look ?? ""} ${item.exercise ?? ""}`}
        label={card ? cardLabel(item.kind, card, t, formatNumber) : undefined}
        onPress={tapOf(item, card)}
        editing={editing}
        drag={drag}
        clock={clock}
        reduceMotion={reduceMotion}
      >
        <Card
          look={lookOf(item)}
          size={sizeOf(item)?.key}
          width={rect.w}
          height={rect.h}
          home={cardHome}
          editing={isOpen}
          {...card}
        />
      </CardHolder>
    );
  };
  const isEmpty = layout !== null && items.length === 0;

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.page, isEmpty && styles.empty, isEditing && styles.fill]}
    >
      {isEditing ? (
        <Pressable accessible={false} onPress={editing.end} style={StyleSheet.absoluteFill} />
      ) : null}
      {isEmpty ? (
        <AddWidgetBox
          title={t("home.widgets.emptyTitle")}
          body={t("home.widgets.emptyBody")}
          onAdd={onAdd}
          style={styles.emptyBox}
        />
      ) : (
        <Animated.View pointerEvents="box-none" style={rects.length > 0 && canvas}>
          {items.map(renderCard)}
        </Animated.View>
      )}
      {rects.length > 0 && !isEditing && hasOnlyFriends(layout, away) ? (
        <AddWidgetBox
          title={t("home.widgets.restTitle")}
          body={t("home.widgets.restBody")}
          onAdd={onAdd}
          style={styles.restBox}
        />
      ) : null}
    </View>
  );
}
