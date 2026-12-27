import { useLayoutEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import styles from "./HomeBoardStyle";
import AddWidgetBox from "../AddWidgetBox/AddWidgetBox";
import CardHolder from "../CardHolder/CardHolder";
import CardMarks from "../Editing/CardMarks";
import useWobbleClock from "../Editing/useWobbleClock";
import { HOME_CARDS } from "../homeCards";
import useCards from "../useCards";
import { useReduceMotion } from "@resources/Components/animationHooks";
import { maxBottom } from "@utils/homeBoard";
import { cardLabel } from "@utils/homeCardTexts";
import { isHidden } from "@utils/homeCards";
import { closeUp, hasOnlyFriends, shownItems, toRects } from "@utils/homeLayout";
import { lookOf, sizeOf, tapTarget } from "@utils/homeWidgets";

/**
 * The cards, where the layout has them. Only the board knows how wide it is, so
 * nothing is placed before it has been measured. `home` is what the cards are drawn
 * from (useHomeData), `navigation`, and what the page does for them.
 *
 * A card with nothing to say hides itself, and what is under it moves up. While Home is
 * edited it is there like the rest.
 *
 * `editing` is useHomeEditing's; without it Home can only be looked at. `boardRef` is
 * told where the cards stand, which is what an edit starts from.
 */
export default function HomeBoard({ layout, home, editing = null, boardRef = null, onAdd }) {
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
  });

  const tapOf = (item, card) => {
    if (!card || item.kind === "tip" || item.kind === "now") {
      return undefined;
    }

    if (item.kind === "center" && card.state === "empty") {
      return home.onChooseCentre;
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
        <View pointerEvents="box-none" style={rects.length > 0 && { height: maxBottom(rects) }}>
          {items.map(renderCard)}
          {isEditing
            ? items.map((item) =>
                placed.has(item.id) ? (
                  <CardMarks
                    key={`marks ${item.id}`}
                    item={item}
                    rect={placed.get(item.id)}
                    pageWidth={width}
                    editing={editing}
                    clock={clock}
                    reduceMotion={reduceMotion}
                  />
                ) : null
              )
            : null}
        </View>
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
