import { useMemo } from "react";
import { useWindowDimensions } from "react-native";
import { useTranslation } from "@localization";

import { HOME_CARDS } from "./homeCards";
import { SMALL_CARDS } from "./SmallCards";
import { useRunningWorkout } from "@contexts/RunningWorkoutContext";
import { centreCard, daysCard, kindsAway, nowCard, startCard, tipCard } from "@utils/homeCards";
import { trainingLayout } from "@utils/homeTraining";
import { cardTextScale } from "@utils/homeWidgets";
import { smallCardContent } from "@utils/smallCardNumbers";

const DRAWN = Object.keys(HOME_CARDS);
const LOADING = { state: "loading", data: null };

/** The kinds that are not on this phone, whatever the layout holds. */
export const awayOn = ({ hasSteps }) => kindsAway({ drawn: DRAWN, hasSteps });

/**
 * What the cards show now, from what Home has loaded, on a page this wide.
 * -> { cardOf, heights, away, text }: a card's { state, data } (null for one that takes
 * what it needs from `home`), how high the kinds that change are, the kinds that are
 * away, and the size of the text.
 */
export default function useCards(home, width) {
  const { t } = useTranslation();
  const { fontScale } = useWindowDimensions();
  const workout = useRunningWorkout();
  const text = cardTextScale(fontScale);
  const { people, centreFailed, hasSteps, isPreview, lastTrained, small, tip = null, training } = home;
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
  const cardOf = useMemo(() => {
    const large = {
      now: nowCard({ training, layout: now }),
      center: centreCard({ people, failed: centreFailed, gym }),
      start: startCard({ lastTrained, workout: isPreview ? null : workout }),
      days: daysCard({ lastTrained }),
      tip: tipCard({ tip }),
    };

    return (item) => {
      if (item.kind === "followers") {
        return small?.followers ?? LOADING;
      }

      return item.kind in SMALL_CARDS
        ? smallCardContent(item, small?.numbers)
        : large[item.kind] ?? null;
    };
  }, [centreFailed, gym, isPreview, lastTrained, now, people, small, tip, training, workout]);
  const away = useMemo(() => awayOn({ hasSteps }), [hasSteps]);
  const heights = useMemo(() => ({ now: now.height }), [now.height]);

  return { cardOf, heights, away, text };
}
