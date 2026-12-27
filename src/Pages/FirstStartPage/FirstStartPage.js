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
import { firstStartService, gymService } from "@services";
import { GYM_STEP, HOME_STEP, LOOK_STEP } from "@utils/firstStart";
import { DEFAULT_START_LAYOUT } from "@utils/homeStartLayouts";

/**
 * The first start: how the app looks, the centre, and what Home begins with. Every
 * answer is kept as it is given, and "Skip" only goes on; it takes nothing back.
 *
 * `start` is firstStartService.checkFirstStart's answer. `onDone` puts Home in its place.
 */
export default function FirstStartPage({ userId, start, onDone }) {
  const { steps } = start;
  const [step, setStep] = useState(start.step);
  const [gymId, setGymId] = useState(start.gymId);
  // The one of that id. Only its name is shown, so not knowing it stops nothing.
  const [gym, setGym] = useState(null);
  // One tap at a time, also before the next render.
  const busyRef = useRef(false);
  const index = steps.indexOf(step);

  const goTo = useCallback(
    async (next) => {
      if (busyRef.current) {
        return;
      }

      if (step === HOME_STEP) {
        void firstStartService.leaveHomeStep({ userId });
      }

      void firstStartService.keepStep({ userId, step: next });

      if (next === HOME_STEP) {
        busyRef.current = true;

        // The phone cannot keep an eye on the new Home just now. It is not finished, so
        // it continues with this step the next time the app opens.
        if (!(await firstStartService.openHomeStep({ userId }))) {
          await onDone();
          return;
        }

        busyRef.current = false;
      }

      setStep(next);
    },
    [onDone, step, userId]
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
      void goTo(steps[index + 1]);
      return;
    }

    void finish(step === HOME_STEP ? DEFAULT_START_LAYOUT : null);
  }, [finish, goTo, index, step, steps]);

  const goBack = useCallback(() => {
    if (index === 0 || busyRef.current) {
      return false;
    }

    void goTo(steps[index - 1]);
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
      if (state === "background" && step === HOME_STEP) {
        void firstStartService.leaveHomeStep({ userId });
      }

      if (state !== "active" || busyRef.current) {
        return;
      }

      if (step === HOME_STEP) {
        void firstStartService.openHomeStep({ userId });
      }

      if (await firstStartService.isDoneElsewhere({ userId })) {
        void finish(null);
      }
    });

    return () => subscription.remove();
  }, [finish, step, userId]);

  // Been here before: the account knows only the id.
  useEffect(() => {
    let active = true;

    if (start.gymId !== null) {
      gymService
        .getGymById(start.gymId)
        .then((found) => active && setGym((now) => now ?? found))
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [start.gymId]);

  const chosenGym = gym?.id === gymId ? gym : null;
  const handleGym = useCallback((next) => {
    setGym(next);
    setGymId(next?.id ?? null);
  }, []);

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
            chosen={chosenGym}
            onChosen={handleGym}
            onNext={goOn}
            onDoneElsewhere={() => finish(null)}
          />
        ) : null}
        {step === HOME_STEP ? (
          <HomeStep
            gymName={chosenGym?.shortName ?? null}
            onChoose={finish}
            onPictureFailed={() => firstStartService.failHomeStep({ userId })}
          />
        ) : null}
        <StatusBar style="auto" />
      </ThemedView>
    </KeyboardProvider>
  );
}
