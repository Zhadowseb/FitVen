import { useEffect, useRef, useState } from "react";
import {
  Animated,
  ScrollView,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { useTranslation } from "@localization";

import pageStyles, { PAGE_SIDE, SHORT_PAGE } from "../FirstStartPageStyle";
import styles, { FRAME_EDGE } from "./HomeStepStyle";
import HomePreview from "../../HomePage/HomePreview";
import ErrorGuard from "@resources/Components/ErrorGuard";
import { useReduceMotion } from "@resources/Components/animationHooks";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedButton, ThemedText, ThemedTitle } from "@resources/ThemedComponents";
import { DEFAULT_START_LAYOUT } from "@utils/homeStartLayouts";

// The names are the start layouts' own (Utils/homeStartLayouts.js). What is in them is
// only written there.
const CHOICES = [
  {
    layout: DEFAULT_START_LAYOUT,
    nameKey: "firstStart.home.standard",
    lineKey: "firstStart.home.standardMeta",
    buttonKey: "firstStart.home.useStandard",
  },
  {
    layout: "own",
    nameKey: "firstStart.home.own",
    lineKey: "firstStart.home.ownMeta",
    buttonKey: "firstStart.home.useOwn",
  },
];

/**
 * Step 3: what Home begins with. The Home in the frame is only a picture: it scrolls,
 * nothing on it answers, and a screen reader hears the line about it instead. `gymName`
 * is the centre chosen a step ago, or null. `onPictureFailed`: it could not be drawn.
 */
export default function HomeStep({ gymName, onChoose, onPictureFailed }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { width, height } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [chosen, setChosen] = useState(CHOICES[0]);
  const fade = useRef(new Animated.Value(1)).current;
  const isShort = height < SHORT_PAGE;

  useEffect(() => {
    if (reduceMotion) {
      fade.setValue(1);
      return undefined;
    }

    fade.setValue(0);
    const animation = Animated.timing(fade, { toValue: 1, duration: 180, useNativeDriver: true });

    animation.start();
    return () => animation.stop();
  }, [chosen, fade, reduceMotion]);

  return (
    <>
      <View style={pageStyles.top}>
        <ThemedTitle type="h2" style={pageStyles.title} accessibilityRole="header">
          {t("firstStart.home.title")}
        </ThemedTitle>
        <View
          accessibilityRole="radiogroup"
          style={[
            styles.choices,
            { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
          ]}
        >
          {CHOICES.map((choice) => {
            const isChosen = choice.layout === chosen.layout;

            return (
              <TouchableOpacity
                key={choice.layout}
                accessibilityRole="radio"
                accessibilityState={{ checked: isChosen }}
                accessibilityLabel={`${t(choice.nameKey)}. ${t(choice.lineKey)}`}
                activeOpacity={0.85}
                onPress={() => setChosen(choice)}
                style={[styles.choice, isChosen && { backgroundColor: theme.title }]}
              >
                <ThemedText
                  style={[styles.choiceText, isChosen && styles.chosenText]}
                  setColor={isChosen ? theme.background : theme.quietText}
                  numberOfLines={2}
                >
                  {t(choice.nameKey)}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>
        {isShort ? null : (
          <ThemedText style={styles.line} setColor={theme.quietText}>
            {t(chosen.lineKey)}
          </ThemedText>
        )}
      </View>

      <View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.frame, { backgroundColor: theme.background,  borderColor: withAlpha(theme.title, 0.16) }]}
      >
        <ErrorGuard resetKey={chosen.layout} onError={onPictureFailed}>
          <Animated.View style={[pageStyles.fill, { opacity: fade }]}>
            <ScrollView key={chosen.layout} showsVerticalScrollIndicator={false}>
              <View pointerEvents="none">
                <HomePreview
                  name={chosen.layout}
                  width={width - 2 * PAGE_SIDE - 2 * FRAME_EDGE}
                  gymName={gymName}
                  showHeader={!isShort}
                />
              </View>
            </ScrollView>
          </Animated.View>
        </ErrorGuard>
      </View>

      <View style={styles.footer}>
        <ThemedButton
          title={t(chosen.buttonKey)}
          onPress={() => onChoose(chosen.layout)}
          fullWidth
          height={50}
          textSize={16}
        />
        <ThemedText style={styles.later} setColor={theme.quietText}>
          {t("firstStart.home.later")}
        </ThemedText>
      </View>
    </>
  );
}
