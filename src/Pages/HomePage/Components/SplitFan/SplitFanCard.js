import { TouchableOpacity, View, useColorScheme } from "react-native";
import Animated, { useAnimatedStyle } from "react-native-reanimated";
import { useTranslation } from "@localization";

import BodyMapPreview from "@resources/Components/BodyMapPreview/BodyMapPreview";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import { muscleGroupLabel } from "@utils/exerciseMuscleGroups";
import { estimateWorkoutMinutes, fanOffset, splitWorkoutName } from "@utils/homeSections";
import styles, { CARD_STEP } from "./SplitFanStyle";

const AnimatedTouchable = Animated.createAnimatedComponent(TouchableOpacity);

/**
 * One card of the split fan: a body with the session's muscles coloured, its
 * name, the three muscles it trains most and how long it takes. The card in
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
  const fullName = group ? group.name : t("home.quickStart.emptyWorkout");
  // "Empty workout" is two lines too, as a session's name is.
  const { title, subtitle } = group
    ? splitWorkoutName(group.name)
    : { title: fullName.split(/\s+/)[0], subtitle: fullName.split(/\s+/).slice(1).join(" ") };
  const minutes = group ? estimateWorkoutMinutes(group.setCount) : null;
  const exerciseCount = Number(group?.exerciseCount) || 0;
  const exercises = exerciseCount > 0 ? t("common.exercises", { count: exerciseCount }) : null;
  const muscleNames = (muscles?.groupKeys ?? []).map((key) => muscleGroupLabel(key, t));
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
          ? group
            ? t("home.sections.splitCardA11y", { name: fullName, exercises, minutes: minutes ?? "" })
            : t("home.quickStart.startEmpty")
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
        <ThemedText style={[styles.kicker, !isFront && styles.hidden]} setColor={quiet} numberOfLines={1}>
          {t("home.hero.quickStart")}
        </ThemedText>
        <ThemedText
          style={styles.title}
          setColor={ink}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.7}
        >
          {title}
        </ThemedText>
        {subtitle ? (
          <ThemedText
            style={styles.subtitle}
            setColor={ink}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {subtitle}
          </ThemedText>
        ) : null}

        <View style={styles.muscles}>
          {group ? (
            muscleNames.map((name) => (
              <View key={name} style={styles.muscleLine}>
                <View style={[styles.dot, { backgroundColor: isFront ? theme.ink : theme.primary }]} />
                <ThemedText style={styles.muscle} setColor={ink} numberOfLines={1}>
                  {name}
                </ThemedText>
              </View>
            ))
          ) : (
            <ThemedText style={styles.muscle} setColor={quiet} numberOfLines={2}>
              {t("home.sections.emptyWorkoutSub")}
            </ThemedText>
          )}
        </View>

        {exercises || minutes ? (
          <ThemedText style={styles.meta} setColor={quiet} numberOfLines={2}>
            {[exercises, minutes ? t("home.hero.minutesShort", { count: minutes }) : null]
              .filter(Boolean)
              .join("\n")}
            {isFront ? " ▶" : ""}
          </ThemedText>
        ) : null}
      </View>

      <Animated.View pointerEvents="none" style={[styles.shade, { backgroundColor: theme.background }, shadeStyle]} />
    </AnimatedTouchable>
  );
}
