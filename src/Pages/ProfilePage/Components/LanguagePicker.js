import { useState } from "react";
import { TouchableOpacity, View, useColorScheme } from "react-native";
import { detectSystemLanguage, useTranslation } from "@localization";

import styles from "./LanguagePickerStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import Checkmark from "@resources/Icons/UI-icons/Checkmark";
import ChevronRight from "@resources/Icons/UI-icons/ChevronRight";
import ThemedBottomSheet from "@resources/ThemedComponents/ThemedBottomSheet";
import ThemedText from "@resources/ThemedComponents/ThemedText";

const FOLLOWS_PHONE = "system";

// Each language by its own name, the same in every locale: somebody who cannot
// read the current one has to find theirs. Spelled out rather than built from
// the code, so the localization test can see every key.
const LANGUAGE_NAME_KEYS = {
  da: "profile.language.da",
  en: "profile.language.en",
  sv: "profile.language.sv",
  nb: "profile.language.nb",
  de: "profile.language.de",
  fr: "profile.language.fr",
  es: "profile.language.es",
};

const CHOICES = [FOLLOWS_PHONE, ...Object.keys(LANGUAGE_NAME_KEYS)];

/**
 * The app's language: a row with the one chosen, and a sheet with all of them.
 * `value` is a language or "system", which follows the phone and says which
 * language that gives.
 */
export default function LanguagePicker({ value, onChange }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [isOpen, setIsOpen] = useState(false);
  const followsPhone = value === FOLLOWS_PHONE;
  const phoneLanguage = t(LANGUAGE_NAME_KEYS[detectSystemLanguage()]);
  const chosen = followsPhone ? phoneLanguage : t(LANGUAGE_NAME_KEYS[value]);
  const chosenDetail = followsPhone ? t("profile.language.system") : null;

  const choose = (choice) => {
    // Closed first: another language builds every screen again, this one too.
    setIsOpen(false);
    onChange(choice);
  };

  return (
    <>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={[t("profile.language.label"), chosen, chosenDetail]
          .filter(Boolean)
          .join(", ")}
        activeOpacity={0.85}
        onPress={() => setIsOpen(true)}
        style={[
          styles.row,
          { backgroundColor: theme.uiBackground, borderColor: theme.cardBorder },
        ]}
      >
        <View style={styles.copy}>
          <ThemedText style={styles.name} setColor={theme.title}>
            {chosen}
          </ThemedText>
          {chosenDetail ? (
            <ThemedText style={styles.detail} setColor={theme.quietText}>
              {chosenDetail}
            </ThemedText>
          ) : null}
        </View>
        <ChevronRight width={17} height={17} color={theme.quietText} />
      </TouchableOpacity>

      <ThemedBottomSheet visible={isOpen} onClose={() => setIsOpen(false)}>
        <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
          {t("profile.language.label")}
        </ThemedText>

        <View style={styles.choices} accessibilityRole="radiogroup">
          {CHOICES.map((choice) => {
            const selected = choice === value;
            const isPhone = choice === FOLLOWS_PHONE;
            const name = t(isPhone ? "profile.language.system" : LANGUAGE_NAME_KEYS[choice]);
            const detail = isPhone ? phoneLanguage : null;

            return (
              <TouchableOpacity
                key={choice}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected, selected }}
                accessibilityLabel={detail ? `${name}, ${detail}` : name}
                activeOpacity={0.84}
                onPress={() => choose(choice)}
                style={[
                  styles.row,
                  selected
                    ? {
                        backgroundColor: withAlpha(theme.primary, 0.1),
                        borderColor: withAlpha(theme.primary, 0.4),
                      }
                    : { backgroundColor: theme.uiBackground, borderColor: theme.cardBorder },
                ]}
              >
                <View style={styles.copy}>
                  <ThemedText
                    style={styles.name}
                    setColor={selected ? theme.primaryText : theme.title}
                  >
                    {name}
                  </ThemedText>
                  {detail ? (
                    <ThemedText style={styles.detail} setColor={theme.quietText}>
                      {detail}
                    </ThemedText>
                  ) : null}
                </View>

                <View
                  style={[
                    styles.check,
                    selected
                      ? { backgroundColor: theme.primary, borderColor: theme.primary }
                      : { borderColor: theme.overlayStrong },
                  ]}
                >
                  {selected ? (
                    <Checkmark width={13} height={13} color={theme.textInverted} thickness={3} />
                  ) : null}
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </ThemedBottomSheet>
    </>
  );
}
