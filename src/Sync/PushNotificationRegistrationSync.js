import { AppState } from "react-native";
import { useEffect, useRef } from "react";

import { useAuth } from "../Contexts/AuthContext";
import { notificationService, socialService } from "../Services";

export default function PushNotificationRegistrationSync() {
  const { user, isAuthenticated, isAuthLoading } = useAuth();
  const isRegisteringRef = useRef(false);
  const registrationRequestedRef = useRef(false);
  const pendingDevicePushTokenRef = useRef(null);

  const runRegistration = async ({ devicePushToken = null } = {}) => {
    if (isAuthLoading || !isAuthenticated || !user?.id) {
      registrationRequestedRef.current = false;
      pendingDevicePushTokenRef.current = null;
      return;
    }

    registrationRequestedRef.current = true;

    if (devicePushToken) {
      pendingDevicePushTokenRef.current = devicePushToken;
    }

    if (isRegisteringRef.current) {
      return;
    }

    isRegisteringRef.current = true;

    try {
      while (registrationRequestedRef.current) {
        registrationRequestedRef.current = false;
        const nextDevicePushToken = pendingDevicePushTokenRef.current;
        pendingDevicePushTokenRef.current = null;

        try {
          const result = await notificationService.registerPushTokenForUser({
            user,
            devicePushToken: nextDevicePushToken,
          });

          if (result?.skipped) {
            console.info(
              "Push token registration skipped:",
              result.reason ?? "unknown"
            );
          }
        } catch (error) {
          console.warn("Push token registration failed:", error);
        }
      }
    } finally {
      isRegisteringRef.current = false;
    }
  };

  useEffect(() => {
    runRegistration();
  }, [isAuthenticated, isAuthLoading, user?.id]);

  // Logging in asks nothing by itself: the question comes with the first follow or
  // the first strength workout. Somebody who already follows people, on a phone that
  // has never asked (a new one, or the app installed again), may never do the first,
  // and would silently get nothing.
  useEffect(() => {
    if (isAuthLoading || !isAuthenticated || !user?.id) {
      return undefined;
    }

    let isCurrent = true;

    (async () => {
      try {
        if (!(await notificationService.canAskForNotificationsOnce())) {
          return;
        }

        const { following } = await socialService.getFollowCounts({ userId: user.id });

        if (isCurrent && following > 0) {
          await notificationService.askForNotificationsOnce();
        }
      } catch (error) {
        // No network, say. Looked at again at the next start.
        console.warn("Could not see whether to ask about notifications:", error);
      }
    })();

    return () => {
      isCurrent = false;
    };
  }, [isAuthenticated, isAuthLoading, user?.id]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextAppState) => {
      if (nextAppState === "active") {
        runRegistration();
      }
    });

    return () => {
      subscription.remove();
    };
  }, [isAuthenticated, isAuthLoading, user?.id]);

  useEffect(() => {
    const subscription = notificationService.addPushTokenListener(
      (devicePushToken) => {
        runRegistration({ devicePushToken });
      }
    );

    return () => {
      subscription?.remove();
    };
  }, [isAuthenticated, isAuthLoading, user?.id]);

  return null;
}
