import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./StepsOffCardStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import ChevronRight from "@resources/Icons/UI-icons/ChevronRight";
import Footsteps from "@resources/Icons/UI-icons/Footsteps";
import { ThemedText } from "@resources/ThemedComponents";
import { STEPS_OFF } from "@utils/homeSteps";

/**
 * The steps card on the Home made of cards when there is no number: what is wrong and
 * what a tap does, on a card as high as the ordinary one. All of it is the button.
 * Without a `reason` the steps are still being read.
 */
export default function StepsOffCard({ reason = null, app, height, disabled, onPress }) {
  const { t } = useTranslation();
  const theme = Colors[useColorScheme()] ?? Colors.light;
  const card = [
    styles.card,
    { height, backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
  ];
  const icon = <Footsteps width={22} height={22} color={theme.quietText} thickness={2} />;

  if (reason === null) {
    return (
      <View style={card}>
        {icon}
        <View style={[styles.line, { backgroundColor: withAlpha(theme.title, 0.1) }]} />
      </View>
    );
  }

  const [title, action] = STEPS_OFF[reason].map((key) => t(`steps.${key}`, { app }));

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${t("steps.title")}. ${title}. ${action}`}
      activeOpacity={0.85}
      disabled={disabled}
      onPress={onPress}
      style={card}
    >
      {icon}
      <View style={styles.copy}>
        <ThemedText style={styles.title} setColor={theme.title} numberOfLines={2}>
          {title}
        </ThemedText>
        <ThemedText style={styles.action} setColor={theme.primaryText} numberOfLines={1}>
          {action}
        </ThemedText>
      </View>
      <ChevronRight width={14} height={14} color={theme.quietText} thickness={2.2} />
    </TouchableOpacity>
  );
}
