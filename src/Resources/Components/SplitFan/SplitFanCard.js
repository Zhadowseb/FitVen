import { TouchableOpacity, View, useColorScheme } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useTranslation } from "@localization";

import BodyMapPreview from "@resources/Components/BodyMapPreview/BodyMapPreview";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import { cardNameLines, fanOffset, splitWorkoutName } from "@utils/homeSections";
import { workoutDisplayName } from "@utils/workoutTypeLabel";
import styles, { CARD_STEP } from "./SplitFanStyle";

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

/**
 * One card of the split fan: a body with the session's muscles coloured, its
 * name, and how many exercises and sets it has. The card in
 * front is filled with the accent and says "Quick start"; the cards behind
 * are dimmed the further back they sit.
 */
export default function SplitFanCard({ card, index, count, position, isFront, isStarting, onPress }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const isLight = colorScheme === "light";
  const group = card.group;
  const muscles = card.muscles ?? null;
  // A name the app wrote is drawn in the app's language; a typed one as typed.
  const fullName =
    workoutDisplayName(group.name, t, group.workoutType) ?? t("home.split.unnamed", { number: index + 1 });
  const name = splitWorkoutName(fullName);
  const title = cardNameLines(name.title);
  // The card has room for three lines of name: under a title on two lines, what
  // it is about keeps to one.
  const subtitle = title.lines === 1 ? cardNameLines(name.subtitle, 14) : { text: name.subtitle, lines: 1 };
  const exerciseCount = Number(group.exerciseCount) || 0;
  const exercises = exerciseCount > 0 ? t("common.exercises", { count: exerciseCount }) : null;
  const setCount = Number(group.setCount) || 0;
  const sets = setCount > 0 ? t("common.sets", { count: setCount }) : null;
  const ink = isFront ? theme.ink : theme.title;
  const quiet = isFront ? withAlpha(theme.ink, 0.78) : theme.quietText;

  const placeStyle = useAnimatedStyle(() => {
    const offset = fanOffset(index, position.value, count);
    const distance = Math.abs(offset);

    return {
      zIndex: Math.round(100 - distance * 10),
      opacity: distance > 2.3 ? 0 : 1,
      transform: [
        { translateX: offset * CARD_STEP },
        { translateY: distance * 20 },
        { rotate: `${offset * 8}deg` },
        { scale: 1 - distance * 0.06 },
      ],
    };
  });
  // Darker the further back, as the catalogue's brightness filter.
  const shadeStyle = useAnimatedStyle(() => ({
    opacity: Math.min(0.5, Math.abs(fanOffset(index, position.value, count)) * 0.22),
  }));

  return (
    <AnimatedTouchable
      accessibilityRole="button"
      accessibilityLabel={
        isFront
          ? t("home.sections.splitCardA11y", { name: fullName, exercises: exercises ?? "", sets: sets ?? "" })
          : t("home.sections.showCard", { name: fullName })
      }
      accessibilityState={{ disabled: isFront && isStarting, busy: isFront && isStarting }}
      disabled={isFront && isStarting}
      activeOpacity={0.9}
      onPress={onPress}
      style={[
        styles.card,
        {
          backgroundColor: isFront ? theme.primary : theme.cardBackground,
          borderColor: isFront ? theme.primary : withAlpha(theme.title, 0.12),
          shadowColor: theme.ink,
        },
        placeStyle,
      ]}
    >
      <View style={styles.figure}>
        <BodyMapPreview
          bodyView={muscles?.view ?? "front"}
          primaryRegionKeys={muscles?.primaryKeys ?? []}
          secondaryRegionKeys={muscles?.secondaryKeys ?? []}
          bodyColor={isFront ? theme.ink : theme.quietText}
          bodyOpacity={isFront ? 0.28 : isLight ? 0.35 : 0.3}
          primaryColor={isFront ? theme.ink : theme.primary}
          secondaryColor={isFront ? withAlpha(theme.ink, 0.6) : withAlpha(theme.primary, 0.6)}
          style={styles.body}
        />
      </View>

      <View style={styles.copy}>
        <ThemedText
          style={[styles.kicker, !isFront && styles.hidden]}
          setColor={quiet}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.5}
        >
          {t("home.hero.quickStart")}
        </ThemedText>
        <ThemedText
          style={styles.title}
          setColor={ink}
          numberOfLines={title.lines}
          adjustsFontSizeToFit
          minimumFontScale={0.4}
        >
          {title.text}
        </ThemedText>
        {subtitle.text ? (
          <ThemedText
            style={styles.subtitle}
            setColor={ink}
            numberOfLines={subtitle.lines}
            adjustsFontSizeToFit
            minimumFontScale={0.45}
          >
            {subtitle.text}
          </ThemedText>
        ) : null}

        {exercises || sets ? (
          <ThemedText style={styles.meta} setColor={quiet} numberOfLines={2}>
            {[exercises, sets].filter(Boolean).join("\n")}
          </ThemedText>
        ) : null}
      </View>

      <Animated.View pointerEvents="none" style={[styles.shade, { backgroundColor: theme.background }, shadeStyle]} />
    </AnimatedTouchable>
  );
}
