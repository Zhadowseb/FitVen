import { useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "@localization";

import { Colors } from "../../Resources/GlobalStyling/colors";
import Speed from "../../Resources/Icons/UI-icons/Speed";
import ChoiceCard from "../NewWorkoutPage/Components/ChoiceCard/ChoiceCard";
import ChoiceScreen from "../NewWorkoutPage/Components/ChoiceScreen/ChoiceScreen";

// Treadmill, from Workout types: what kind of run. Intervals is the only kind
// so far; easy runs, hills and free running come here as they are built.
export default function TreadmillPage() {
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const color = theme.workoutTreadmill;

  return (
    <ChoiceScreen
      backLabel={t("treadmill.kinds.back")}
      title={t("treadmill.kinds.title")}
      intro={t("treadmill.kinds.intro")}
    >
      <ChoiceCard
        title={t("treadmill.kinds.intervals")}
        detail={t("treadmill.kinds.intervalsDetail")}
        color={color}
        icon={<Speed width={22} height={22} color={color} stroke={color} strokeWidth={1.8} />}
        onPress={() => navigation.navigate("TreadmillIntervalsPage")}
      />
    </ChoiceScreen>
  );
}
