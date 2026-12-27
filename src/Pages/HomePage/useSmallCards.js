import { useCallback, useEffect, useMemo, useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";

import { smallCardsService } from "@services";

/**
 * What the five small cards show (docs/HOME-WIDGETS.md): `numbers` from this phone and
 * `followers` from the cloud, the kept count first. Each is only read when something on
 * the page needs it, and again when Home comes to the front or is refreshed.
 * -> { numbers, followers }, null until read.
 */
export default function useSmallCards({ userId, needsNumbers, needsFollowers, refreshKey }) {
  const db = useSQLiteContext();
  const [numbers, setNumbers] = useState(null);
  const [followers, setFollowers] = useState(null);

  // Another account's numbers are never shown.
  useEffect(() => {
    setNumbers(null);
    setFollowers(null);
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      let active = true;

      if (needsNumbers) {
        smallCardsService.getSmallCardNumbers(db).then((read) => active && setNumbers(read));
      }

      return () => {
        active = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [db, needsNumbers, refreshKey, userId])
  );

  useFocusEffect(
    useCallback(() => {
      let active = true;

      if (needsFollowers && userId) {
        smallCardsService
          .getKeptFollowersCard(userId)
          .then((kept) => active && setFollowers((shown) => shown ?? kept));
        smallCardsService.getFollowersCard({ userId }).then((read) => active && setFollowers(read));
      }

      return () => {
        active = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [needsFollowers, refreshKey, userId])
  );

  return useMemo(() => ({ numbers, followers }), [followers, numbers]);
}
