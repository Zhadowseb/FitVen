// Stands between a signed-in user and the app until they have accepted the
// current privacy policy.
//
// A gate rather than a checkbox on the register screen, for two reasons. The
// profile row does not exist yet while registering, so there is nowhere to
// record the answer at that moment - and a tick that is not recorded is not
// consent, it is decoration. And everyone who signed up before this existed has
// never been asked, which art. 9 does not allow for health data; a gate reaches
// them on their next launch without a separate migration path.
//
// It fails open on a network error. Locking people out of their own training
// data because Supabase is unreachable is worse than asking again tomorrow.
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View, useColorScheme } from "react-native";

import styles from "./PrivacyConsentGateStyle";
import PrivacyPolicyBody from "../PrivacyPolicyBody/PrivacyPolicyBody";
import { Colors } from "../../GlobalStyling/colors";
import { useAuth } from "../../../Contexts/AuthContext";
import { socialService } from "../../../Services";
import { setAcceptedPolicy } from "../../../Services/errorReportService";
import { useTranslation } from "@localization";
import { PRIVACY_POLICY_VERSION } from "../../Legal/privacyPolicy";
import { TERMS_SECTIONS, TERMS_VERSION } from "../../Legal/termsOfUse";
import {
  ThemedButton,
  ThemedText,
  ThemedTitle,
  ThemedView,
} from "../../ThemedComponents";

export default function PrivacyConsentGate({ children }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const { user } = useAuth();
  const [consentState, setConsentState] = useState("checking");
  const [errorMessage, setErrorMessage] = useState("");
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;

  const checkConsent = useCallback(async () => {
    if (!user?.id) {
      setAcceptedPolicy(null);
      setConsentState("granted");
      return;
    }

    try {
      const consent = await socialService.getPrivacyConsent({ user });

      // Both, or neither. Somebody who has accepted one and not the other is
      // a state nothing downstream knows how to read, so the gate asks again
      // until it holds a current answer to both.
      const isAccepted =
        consent.version === PRIVACY_POLICY_VERSION &&
        consent.termsVersion === TERMS_VERSION;

      setAcceptedPolicy(isAccepted ? PRIVACY_POLICY_VERSION : null);
      setConsentState(isAccepted ? "granted" : "needed");
    } catch (error) {
      console.warn("Could not read privacy consent:", error);
      setConsentState("granted");
    }
  }, [user]);

  useEffect(() => {
    setConsentState("checking");
    checkConsent();
  }, [checkConsent]);

  const handleAccept = async () => {
    setErrorMessage("");
    setConsentState("saving");

    try {
      await socialService.acceptPrivacyPolicy({
        user,
        version: PRIVACY_POLICY_VERSION,
        termsVersion: TERMS_VERSION,
      });
      setAcceptedPolicy(PRIVACY_POLICY_VERSION);
      setConsentState("granted");
    } catch (error) {
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("auth.consent.couldNotSave")
      );
      setConsentState("needed");
    }
  };

  // "checking" renders the app rather than a spinner: the check is one round
  // trip and a flash of a loading screen on every launch is a worse trade than
  // a second of the app before the sheet appears.
  if (consentState === "granted" || consentState === "checking") {
    return children;
  }

  return (
    <ThemedView safe={["top", "left", "right", "bottom"]} style={styles.container}>
      {/* The heading scrolls with everything else rather than sitting pinned
          above it. Two legal documents are a long read by nature, and a fixed
          header spent the top of every screen restating that - it made the
          screen look like a form with a banner stuck to it. The button stays
          pinned, because having to reach the bottom of two documents before
          you can accept is a different thing entirely. */}
      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator
      >
        <ThemedTitle type="h2">{t("auth.consent.title")}</ThemedTitle>
        <ThemedText style={styles.headerBody} setColor={quietText}>
          {t("auth.consent.body")}
        </ThemedText>

        <ThemedTitle type="h3" style={styles.sectionHeading}>
          {t("auth.consent.termsHeading")}
        </ThemedTitle>

        {/* The legal texts themselves are not translated: they are the
            documents the person is agreeing to, and the published copies at
            fitven.dk are built from the same source. */}
        {TERMS_SECTIONS.map((section) => (
          <View key={section.title} style={styles.termsSection}>
            <ThemedText style={styles.termsTitle}>{section.title}</ThemedText>
            <ThemedText style={styles.termsBody} setColor={quietText}>
              {section.body}
            </ThemedText>
          </View>
        ))}

        <ThemedTitle type="h3" style={styles.sectionHeading}>
          {t("auth.consent.privacyHeading")}
        </ThemedTitle>

        <PrivacyPolicyBody />
      </ScrollView>

      <View style={styles.footer}>
        {errorMessage ? (
          <ThemedText style={styles.errorText} setColor={theme.danger}>
            {errorMessage}
          </ThemedText>
        ) : null}

        <ThemedButton
          title={
            consentState === "saving"
              ? t("auth.consent.saving")
              : t("auth.consent.accept")
          }
          onPress={handleAccept}
          disabled={consentState === "saving"}
          fullWidth
          height={48}
        />
      </View>
    </ThemedView>
  );
}
