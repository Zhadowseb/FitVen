import { StatusBar } from "expo-status-bar";
import * as ScreenOrientation from "expo-screen-orientation";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState, BackHandler } from "react-native";
import { KeyboardProvider } from "react-native-keyboard-controller";

import GymStep from "./Components/GymStep";
import HomeStep from "./Components/HomeStep";
import LookStep from "./Components/LookStep";
import StepHeader from "./Components/StepHeader";
import styles from "./FirstStartPageStyle";
import { ThemedView } from "@resources/ThemedComponents";
import { firstStartService } from "@services";
import { GYM_STEP, HOME_STEP, LOOK_STEP } from "@utils/firstStart";
import { DEFAULT_START_LAYOUT } from "@utils/homeStartLayouts";

/**
 * The first start: how the app looks, the centre, and what Home begins with. Every
 * answer is kept as it is given, and "Skip" only goes on; it takes nothing back.
 *
 * `start` is firstStartService.checkFirstStart's answer. `onDone` puts Home in its place.
 */
export default function FirstStartPage({ userId, start, onDone }) {
  const { steps, home } = start;
  const [step, setStep] = useState(start.step);
  const [gymId, setGymId] = useState(start.gymId);
  // One tap at a time, also before the next render.
  const busyRef = useRef(false);
  const index = steps.indexOf(step);

  const goTo = useCallback(
    (next) => {
      setStep(next);
      void firstStartService.keepStep({ userId, step: next });
    },
    [userId]
  );

  const finish = useCallback(
    async (layout) => {
      if (busyRef.current) {
        return;
      }

      busyRef.current = true;
      await firstStartService.finishFirstStart({ userId, layout });
      await onDone();
    },
    [onDone, userId]
  );

  // From the last step without layouts it is straight to Home as well.
  const goOn = useCallback(() => {
    if (index < steps.length - 1) {
      goTo(steps[index + 1]);
      return;
    }

    void finish(step === HOME_STEP ? DEFAULT_START_LAYOUT : null);
  }, [finish, goTo, index, step, steps]);

  const goBack = useCallback(() => {
    if (index === 0 || busyRef.current) {
      return false;
    }

    goTo(steps[index - 1]);
    return true;
  }, [goTo, index, steps]);

  // On the first step Android's button leaves the app, as it does from Home.
  useEffect(() => {
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => goBack() || busyRef.current
    );

    return () => subscription.remove();
  }, [goBack]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", async (state) => {
      if (state === "background") {
        void firstStartService.noteLeft({ userId, home });
      }

      if (
        state === "active" &&
        !busyRef.current &&
        (await firstStartService.isDoneElsewhere({ userId }))
      ) {
        void finish(null);
      }
    });

    return () => subscription.remove();
  }, [finish, home, userId]);

  // The navigation holds the app upright, and it is not here yet.
  useEffect(() => {
    ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
  }, []);

  return (
    <KeyboardProvider>
      <ThemedView style={styles.page}>
        <StepHeader
          index={index}
          total={steps.length}
          onBack={index > 0 ? goBack : null}
          onSkip={goOn}
        />
        {step === LOOK_STEP ? <LookStep onNext={goOn} /> : null}
        {step === GYM_STEP ? (
          <GymStep
            userId={userId}
            gymId={gymId}
            onChosen={setGymId}
            onNext={goOn}
            onDoneElsewhere={() => finish(null)}
          />
        ) : null}
        {step === HOME_STEP ? <HomeStep onChoose={finish} /> : null}
        <StatusBar style="auto" />
      </ThemedView>
    </KeyboardProvider>
  );
}
