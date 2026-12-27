import { useMemo, useState } from "react";
import { View, useWindowDimensions } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { formatNumber, useTranslation } from "@localization";

import styles from "./HomeBoardStyle";
import CardHolder from "../CardHolder/CardHolder";
import EmptyHome from "../EmptyHome/EmptyHome";
import { HOME_CARDS } from "../homeCards";
import { maxBottom } from "@utils/homeBoard";
import { centreCard, kindsAway } from "@utils/homeCards";
import { isEmptyHome, shownItems, toRects } from "@utils/homeLayout";
import { cardTextScale, sizeOf, tapTarget } from "@utils/homeWidgets";

const DRAWN = Object.keys(HOME_CARDS);

function centreLabel(data, t) {
  const users = data?.users > 0 ? data.users : null;

  return [
    t("home.widgets.centre"),
    data?.name,
    users === null ? null : `${formatNumber(users)} ${t("home.sections.fitvenUsers", { count: users })}`,
  ]
    .filter(Boolean)
    .join(", ");
}

/**
 * The cards, where the layout has them. Only the board knows how wide it is, so
 * nothing is placed before it has been measured. `home` is what the cards are drawn
 * from (useHomeData) and how a split session is started.
 *
 * `editing`, `renderRemove(item)` and `renderGear(item)` are for moving the cards:
 * one value for the whole page, and what each card gets on its corners meanwhile.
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
  const navigation = useNavigation();
  const { fontScale } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const text = cardTextScale(fontScale);
  const { people, peopleFailed, hasSteps } = home;
  const gym = home.currentUser?.homeGym ?? null;
  const centre = useMemo(
    () => centreCard({ people, failed: peopleFailed, gym }),
    [gym, people, peopleFailed]
  );
  const away = useMemo(() => kindsAway({ drawn: DRAWN, hasSteps, centre }), [centre, hasSteps]);
  const items = useMemo(() => (layout ? shownItems(layout, away) : []), [away, layout]);
  const rects = useMemo(
    () => (layout && width > 0 ? toRects(layout, width, away, text) : []),
    [away, layout, text, width]
  );
  const cardHome = { ...home, hasCentreCard: items.some((item) => item.kind === "center") };
  const placed = new Map(rects.map((rect) => [rect.id, rect]));
  const isEmpty = layout !== null && isEmptyHome(layout, away);

  const renderCard = (item) => {
    const rect = placed.get(item.id);

    if (!rect) {
      return null;
    }

    const Card = HOME_CARDS[item.kind];
    const own = item.kind === "center" ? centre : null;
    const target = own ? tapTarget(item, own.data) : null;

    return (
      <CardHolder
        key={item.id}
        rect={rect}
        resetKey={home.refreshKey}
        label={own ? centreLabel(own.data, t) : undefined}
        onPress={target ? () => navigation.navigate(target.screen, target.params) : undefined}
        editing={editing}
        removeSlot={editing ? renderRemove?.(item) : null}
        gearSlot={editing ? renderGear?.(item) : null}
      >
        <Card size={sizeOf(item)?.key} width={rect.w} height={rect.h} home={cardHome} {...own} />
      </CardHolder>
    );
  };

  return (
    <View
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      style={[styles.board, rects.length > 0 && { height: maxBottom(rects) }]}
    >
      {isEmpty ? <EmptyHome onAdd={onAdd} /> : items.map(renderCard)}
    </View>
  );
}
