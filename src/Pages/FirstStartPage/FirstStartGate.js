import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import FirstStartPage from "./FirstStartPage";
import styles from "./FirstStartPageStyle";
import { useAuth } from "@contexts/AuthContext";
import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedView } from "@resources/ThemedComponents";
import { firstStartService } from "@services";

// The phone answers before this for everybody who has been here before.
const SHOW_WAIT_AFTER_MS = 400;
// The terms take this one's place when they are to be asked. They do not when their
// own check failed, and then it is Home.
const TERMS_WAIT_MS = 15000;

/**
 * The first start in place of the navigation, for a new account (firstStartService).
 * It is not a screen in it: there is nothing to go back to, nothing can open on top,
 * and a new colour, which rebuilds the navigation, leaves it standing.
 *
 * PrivacyConsentGate draws what is inside it while it is still asking, so being here is
 * not a yes to the terms. The service looks for that itself.
 *
 * `onLeave` runs right before Home is drawn after a first start.
 */
export default function FirstStartGate({ onLeave, children }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [start, setStart] = useState(() =>
    firstStartService.isFirstStartOff({ userId }) ? { view: "home" } : { view: "wait" }
  );

  useEffect(() => {
    let active = true;
    let timer = null;

    firstStartService.checkFirstStart({ userId }).then((next) => {
      if (!active) {
        return;
      }

      if (next.view === "terms") {
        timer = setTimeout(() => setStart({ view: "home" }), TERMS_WAIT_MS);
        return;
      }

      setStart(next);
    });

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [userId]);

  const leave = useCallback(async () => {
    try {
      await onLeave?.();
    } finally {
      setStart({ view: "home" });
    }
  }, [onLeave]);

  if (start.view === "home") {
    return children;
  }

  if (start.view === "show") {
    return <FirstStartPage userId={userId} start={start} onDone={leave} />;
  }

  return <CalmWait />;
}

function CalmWait() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setIsSlow(true), SHOW_WAIT_AFTER_MS);

    return () => clearTimeout(timer);
  }, []);

  return (
    <ThemedView style={styles.wait}>
      {isSlow ? (
        <ActivityIndicator color={theme.quietText} accessibilityLabel={t("firstStart.wait")} />
      ) : null}
    </ThemedView>
  );
}
