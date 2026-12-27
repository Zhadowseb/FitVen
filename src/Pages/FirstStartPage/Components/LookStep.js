import { ScrollView, TouchableOpacity, View, useColorScheme, useWindowDimensions } from "react-native";
import { useTranslation } from "@localization";

import styles, { CARD_GAP, PAGE_SIDE, SHORT_PAGE } from "../FirstStartPageStyle";
import ThemePicture from "./ThemePicture";
import { useThemeMode } from "@contexts/ThemeContext";
import { AccentThemes, Colors } from "@resources/GlobalStyling/colors";
import { ThemedButton, ThemedText, ThemedTitle } from "@resources/ThemedComponents";

// Spelled out, so the localization test can see every key.
const MODES = [
  ["auto", "firstStart.look.auto"],
  ["light", "firstStart.look.light"],
  ["dark", "firstStart.look.dark"],
];
const ACCENT_NAME_KEYS = {
  ember: "profile.appearance.accent.ember",
  volt: "profile.appearance.accent.volt",
  ultraviolet: "profile.appearance.accent.ultraviolet",
  coral: "profile.appearance.accent.coral",
};

/** Step 1: light or dark, and the colour. A tap changes the whole page at once. */
export default function LookStep({ onNext }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { width, height } = useWindowDimensions();
  const { themeMode, setThemeMode, accentTheme, setAccentTheme } = useThemeMode();
  const isShort = height < SHORT_PAGE;
  const pictureWidth = Math.floor((width - 2 * PAGE_SIDE - 2 * CARD_GAP) / 3);

  return (
    <>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <ThemedTitle type="h2" style={styles.title} accessibilityRole="header">
          {t("firstStart.look.title")}
        </ThemedTitle>

        <ThemedText
          style={[styles.label, isShort ? styles.labelShort : styles.labelTall]}
          setColor={theme.quietText}
        >
          {t("firstStart.look.mode")}
        </ThemedText>
        <View style={styles.pictures}>
          {MODES.map(([mode, nameKey]) => {
            const isSelected = themeMode === mode;

            return (
              <TouchableOpacity
                key={mode}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={t(nameKey)}
                activeOpacity={0.85}
                onPress={() => setThemeMode(mode)}
                style={{ width: pictureWidth }}
              >
                <View style={[styles.picture, { borderColor: theme.cardBorder }]}>
                  <ThemePicture mode={mode} width={pictureWidth} />
                </View>
                {isSelected ? (
                  <View
                    pointerEvents="none"
                    style={[styles.pictureRing, { borderColor: theme.primary }]}
                  />
                ) : null}
                <ThemedText
                  style={[styles.pictureName, isSelected && styles.chosenName]}
                  setColor={isSelected ? theme.title : theme.quietText}
                  numberOfLines={1}
                  adjustsFontSizeToFit
                >
                  {t(nameKey)}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>

        <ThemedText
          style={[styles.label, isShort ? styles.labelShort : styles.labelTall]}
          setColor={theme.quietText}
        >
          {t("firstStart.look.colours")}
        </ThemedText>
        <View style={styles.colours}>
          {Object.entries(AccentThemes).map(([key, accent]) => {
            const isSelected = accentTheme === key;
            const name = ACCENT_NAME_KEYS[key] ? t(ACCENT_NAME_KEYS[key]) : accent.name;

            return (
              <TouchableOpacity
                key={key}
                accessibilityRole="radio"
                accessibilityState={{ checked: isSelected }}
                accessibilityLabel={name}
                activeOpacity={0.85}
                onPress={() => setAccentTheme(key)}
                style={[
                  styles.colour,
                  {
                    backgroundColor: theme.cardBackground,
                    borderColor: isSelected ? theme.primary : theme.cardBorder,
                  },
                  isSelected && styles.colourChosen,
                ]}
              >
                <View style={styles.swatch}>
                  <View style={[styles.swatchFirst, { backgroundColor: accent.swatch.primary }]} />
                  <View
                    style={[
                      styles.swatchSecond,
                      {
                        backgroundColor: accent.swatch.secondary,
                        borderColor: theme.cardBackground,
                      },
                    ]}
                  />
                </View>
                <ThemedText
                  style={[styles.colourName, isSelected && styles.chosenName]}
                  setColor={isSelected ? theme.title : theme.quietText}
                  numberOfLines={1}
                >
                  {name}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <ThemedButton
          title={t("firstStart.next")}
          onPress={onNext}
          fullWidth
          height={50}
          textSize={16}
        />
      </View>
    </>
  );
}
