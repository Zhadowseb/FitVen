import { ScrollView, View, useColorScheme } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useTranslation } from "@localization";
import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedButton, ThemedText } from "@resources/ThemedComponents";
import styles from "../ImportPageStyle";

const POINTS = ["what", "who", "same"];

/**
 * Before the first import, for someone who has not said yes to Ask FitVen:
 * what is sent, to whom, and that it is the same yes as Ask FitVen (one
 * switch in the profile turns both off). Continue says yes and reads at once.
 */
export default function ImportConsent({ busy, failed, onContinue, onNotNow }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const insets = useSafeAreaInsets();

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={[styles.content, { paddingBottom: 24 + insets.bottom }]}
      showsVerticalScrollIndicator={false}
    >
      <ThemedText accessibilityRole="header" style={styles.consentTitle} setColor={theme.title}>
        {t("aiImport.consent.title")}
      </ThemedText>
      <ThemedText style={styles.intro} setColor={theme.text}>
        {t("aiImport.consent.intro")}
      </ThemedText>

      {POINTS.map((point) => (
        <View
          key={point}
          accessible
          accessibilityLabel={`${t(`aiImport.consent.${point}.title`)}. ${t(`aiImport.consent.${point}.body`)}`}
          style={[styles.consentCard, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
        >
          <ThemedText style={styles.consentCardTitle} setColor={theme.quietText}>
            {t(`aiImport.consent.${point}.title`)}
          </ThemedText>
          <ThemedText style={styles.consentCardBody} setColor={theme.title}>
            {t(`aiImport.consent.${point}.body`)}
          </ThemedText>
        </View>
      ))}

      {failed ? (
        <ThemedText accessibilityLiveRegion="polite" style={styles.errorText} setColor={theme.danger}>
          {t("aiImport.consent.failed")}
        </ThemedText>
      ) : null}

      <ThemedButton title={t("aiImport.consent.continue")} disabled={busy} onPress={onContinue} fullWidth />
      <ThemedButton
        title={t("aiImport.consent.notNow")}
        variant="secondary"
        disabled={busy}
        onPress={onNotNow}
        fullWidth
      />
    </ScrollView>
  );
}
