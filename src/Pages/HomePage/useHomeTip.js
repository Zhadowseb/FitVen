import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { useSQLiteContext } from "expo-sqlite";

import { awayOn } from "./Widgets/useCards";
import { homeTipsService, splitService, weightliftingService } from "@services";
import { getTodaysDate } from "@utils/dateUtils";
import { shownItems } from "@utils/homeLayout";
import { HOME_WIDGETS } from "@utils/homeWidgets";

// Home is not kept waiting longer than this for a tip.
const WAIT_MS = 500;

/**
 * The short tip on Home (the rules are Utils/homeTips.js). Chosen when the app opens and
 * when it comes back on another day, so it never changes under somebody's eyes.
 */
export default function useHomeTip({ userId, layoutRef, isBusy }) {
  const db = useSQLiteContext();
  const [tip, setTip] = useState(null);
  const chosenOn = useRef(null);

  const choose = useCallback(
    async (layout) => {
      const away = awayOn({ hasSteps: true });
      let timer = null;

      chosenOn.current = getTodaysDate();

      const next = await Promise.race([
        homeTipsService.chooseTip({
          userId,
          items: shownItems(layout, away),
          drawn: Object.keys(HOME_WIDGETS).filter((kind) => !away.includes(kind)),
          hasRecord: async () =>
            (await weightliftingService.getPersonalRecordExerciseSummaries(db)).length > 0,
          hasSplit: async () => (await splitService.getHomeSplitGroups(db, { userId })).length > 0,
        }),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(null), WAIT_MS);
        }),
      ]);

      clearTimeout(timer);
      setTip(next);
    },
    [db, userId]
  );

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (
        state === "active" &&
        layoutRef.current &&
        !isBusy.current &&
        chosenOn.current !== getTodaysDate()
      ) {
        choose(layoutRef.current);
      }
    });

    return () => subscription.remove();
  }, [choose, isBusy, layoutRef]);

  const finish = useCallback(
    (name) => {
      homeTipsService.finishTip(name, { userId });
      setTip((shown) => (shown === name ? null : shown));
    },
    [userId]
  );
  const restart = useCallback(() => {
    homeTipsService.restartTips({ userId });
    setTip("edit");
  }, [userId]);

  return { tip, choose, finish, restart };
}
