import { useMemo, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import styles from "./HomeBoardStyle";
import AddWidgetBox from "../AddWidgetBox/AddWidgetBox";
import CardHolder from "../CardHolder/CardHolder";
import { HOME_CARDS } from "../homeCards";
import { useRunningWorkout } from "@contexts/RunningWorkoutContext";
import { maxBottom } from "@utils/homeBoard";
import { cardLabel } from "@utils/homeCardTexts";
import { centreCard, daysCard, isHidden, kindsAway, nowCard, startCard, tipCard } from "@utils/homeCards";
import { closeUp, hasOnlyFriends, shownItems, toRects } from "@utils/homeLayout";
import { trainingLayout } from "@utils/homeTraining";
import { cardTextScale, sizeOf, tapTarget } from "@utils/homeWidgets";

const DRAWN = Object.keys(HOME_CARDS);

/** What Home can draw on this phone, whatever the layout holds. */
export const awayOn = ({ hasSteps }) => kindsAway({ drawn: DRAWN, hasSteps });

/**
 * The cards, where the layout has them. Only the board knows how wide it is, so
 * nothing is placed before it has been measured. `home` is what the cards are drawn
 * from (useHomeData), `navigation`, and what the page does for them.
 *
 * A card with nothing to say hides itself, and what is under it moves up. While
 * `editing` it is there like the rest. `renderRemove(item)` and `renderGear(item)` are
 * what each card gets on its corners meanwhile.
 */
export default function HomeBoard({
  layout,
  home,
  editing = false,
  renderRemove,
  renderGear,
  onAdd,
}) {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const workout = useRunningWorkout();
  const text = cardTextScale(fontScale);
  const { navigation, people, centreFailed, hasSteps, lastTrained, tip = null, training } = home;
  const gym = home.currentUser?.homeGym ?? null;
  const canCheer = Object.keys(training.cheers).length > 0;
  const now = useMemo(
    () =>
      trainingLayout({
        count: training.people.length,
        cheerLabel: canCheer ? t("cheers.presets.goodWorkout") : "",
        pageWidth: width,
        text,
      }),
    [canCheer, t, text, training.people.length, width]
  );
  const cards = useMemo(
    () => ({
      now: nowCard({ training, layout: now }),
      center: centreCard({ people, failed: centreFailed, gym }),
      start: startCard({ lastTrained, workout: home.isPreview ? null : workout }),
      days: daysCard({ lastTrained }),
      tip: tipCard({ tip }),
    }),
    [centreFailed, gym, home.isPreview, lastTrained, now, people, tip, training, workout]
  );
  const away = useMemo(() => awayOn({ hasSteps }), [hasSteps]);
  const all = useMemo(() => (layout ? shownItems(layout, away) : []), [away, layout]);
  const items = editing ? all : all.filter((item) => !isHidden(cards[item.kind]));
  const places = useMemo(
    () => (layout && width > 0 ? toRects(layout, width, away, text, { now: now.height }) : []),
    [away, layout, now.height, text, width]
  );
  const rects = editing
    ? places
    : closeUp(places, all.filter((item) => !items.includes(item)).map((item) => item.id));
  const cardHome = { ...home, hasCentreCard: items.some((item) => item.kind === "center") };
  const placed = new Map(rects.map((rect) => [rect.id, rect]));

  const tapOf = (item) => {
    const card = cards[item.kind];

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
    const card = cards[item.kind] ?? null;

    return (
      <CardHolder
        key={item.id}
        rect={rect}
        resetKey={home.refreshKey}
        label={card ? cardLabel(item.kind, card, t, formatNumber) : undefined}
        onPress={tapOf(item)}
        editing={editing}
        removeSlot={editing ? renderRemove?.(item) : null}
        gearSlot={editing ? renderGear?.(item) : null}
      >
        <Card
          size={sizeOf(item)?.key}
          width={rect.w}
          height={rect.h}
          home={cardHome}
          editing={editing}
          {...card}
        />
      </CardHolder>
    );
  };
  const isEmpty = layout !== null && items.length === 0;

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.page, isEmpty && styles.empty]}
    >
      {isEmpty ? (
        <AddWidgetBox
          title={t("home.widgets.emptyTitle")}
          body={t("home.widgets.emptyBody")}
          onAdd={onAdd}
          style={styles.emptyBox}
        />
      ) : (
        <View style={rects.length > 0 && { height: maxBottom(rects) }}>
          {items.map(renderCard)}
        </View>
      )}
      {rects.length > 0 && !editing && hasOnlyFriends(layout, away) ? (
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
