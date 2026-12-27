import { useCallback, useState } from "react";
import { useColorScheme } from "react-native";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { useTranslation } from "@localization";

import SettingsTile from "./SettingsTile";
import { useAuth } from "@contexts/AuthContext";
import { Colors } from "@resources/GlobalStyling/colors";
import Home from "@resources/Icons/UI-icons/Home";
import { homeChoiceService } from "@services";
import { goHome } from "@utils/goHome";
import { NEW_HOME } from "@utils/homeChoice";

/**
 * The way into editing Home for somebody who has not found that a card can be held.
 * Nothing at all for whoever has the old Home, which cannot be edited.
 */
export default function EditHomeTile() {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const theme = Colors[useColorScheme()] ?? Colors.light;
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [home, setHome] = useState(() => homeChoiceService.getDecidedHome({ userId }));

  // Asked each time: the new Home may have failed since, and the old one be there.
  useFocusEffect(
    useCallback(() => {
      let active = true;

      homeChoiceService.decideHome({ userId }).then((decided) => {
        if (active) {
          setHome(decided);
        }
      });

      return () => {
        active = false;
      };
    }, [userId])
  );

  if (home !== NEW_HOME) {
    return null;
  }

  return (
    <SettingsTile
      icon={<Home width={17} height={17} color={theme.primaryText} />}
      label={t("home.widgets.edit.title")}
      value={null}
      onPress={() => goHome(navigation, { edit: true })}
    />
  );
}
