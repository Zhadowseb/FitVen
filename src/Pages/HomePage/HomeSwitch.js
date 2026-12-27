import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, View } from "react-native";

import OldHome from "./OldHome";
import WidgetHome from "./WidgetHome";
import styles from "./HomeSwitchStyle";
import { useAuth } from "@contexts/AuthContext";
import ErrorGuard from "@resources/Components/ErrorGuard";
import { ThemedView } from "@resources/ThemedComponents";
import { homeChoiceService } from "@services";
import { NEW_HOME, OLD_HOME } from "@utils/homeChoice";

// The new Home has to stand this long after it was first drawn before the start
// counts as finished: a phone that crashes on it does so within a moment.
const FINISHED_AFTER_MS = 4000;

/**
 * The Home tab: the new Home, or the old one (Utils/homeChoice.js says who gets
 * which). Until the choice is read - from the phone, never the network - it is an
 * empty page, so nobody sees the one Home turn into the other.
 *
 * The new one is on trial at every start: an error while it is drawn puts the old
 * one in its place at once, and two starts in a row that never got through leave
 * the old one there.
 */
export default function HomeSwitch() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [home, setHome] = useState(() => homeChoiceService.getDecidedHome({ userId }));
  const timerRef = useRef(null);

  useEffect(() => {
    let active = true;

    homeChoiceService.decideHome({ userId }).then((decided) => {
      if (active) {
        setHome(decided);
      }
    });

    return () => {
      active = false;
    };
  }, [userId]);

  const finish = useCallback(() => {
    clearTimeout(timerRef.current);
    timerRef.current = null;
    homeChoiceService.noteHomeFinished({ userId });
  }, [userId]);

  const handleLayout = useCallback(() => {
    if (timerRef.current === null) {
      timerRef.current = setTimeout(finish, FINISHED_AFTER_MS);
    }
  }, [finish]);

  const handleError = useCallback(
    (error) => {
      console.error("The new Home could not be drawn, so the old one is shown:", error);
      clearTimeout(timerRef.current);
      homeChoiceService.noteHomeFailed({ userId });
      setHome(OLD_HOME);
    },
    [userId]
  );

  // Somebody who opens the app and leaves again at once did not crash.
  useEffect(() => {
    if (home !== NEW_HOME) {
      return undefined;
    }

    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" && timerRef.current !== null) {
        finish();
      }
    });

    return () => {
      subscription.remove();
      clearTimeout(timerRef.current);
      timerRef.current = null;
    };
  }, [finish, home]);

  if (home === null) {
    return <ThemedView style={styles.page} />;
  }

  if (home === OLD_HOME) {
    return <OldHome />;
  }

  return (
    <ErrorGuard fallback={<OldHome />} onError={handleError}>
      <View style={styles.page} onLayout={handleLayout}>
        <WidgetHome />
      </View>
    </ErrorGuard>
  );
}
