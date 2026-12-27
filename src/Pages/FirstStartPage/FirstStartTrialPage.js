import FirstStartPage from "./FirstStartPage";
import * as trialAnswers from "./trialAnswers";
import { ThemeModeTrial } from "@contexts/ThemeContext";
import { useTranslation } from "@localization";
import { NEW_HOME } from "@utils/homeChoice";
import { firstStartSteps } from "@utils/firstStart";

const STEPS = firstStartSteps(NEW_HOME);
const START = { steps: STEPS, step: STEPS[0], gymId: null };

/**
 * The first start to look at, for an account that has had its own or never gets one. Only
 * in a test build (HAS_FIRST_START_TRIAL). Nothing in it is kept, on the phone or on the
 * account; the look only shows as chosen on its own page. It ends where it was opened.
 */
export default function FirstStartTrialPage({ navigation }) {
  const { t } = useTranslation();

  return (
    <ThemeModeTrial>
      <FirstStartPage
        userId={null}
        start={START}
        service={trialAnswers}
        note={t("firstStart.trial")}
        onDone={() => navigation.goBack()}
      />
    </ThemeModeTrial>
  );
}
