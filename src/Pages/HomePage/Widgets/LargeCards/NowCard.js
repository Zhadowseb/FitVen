import { useEffect, useState } from "react";
import { ScrollView, TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import QuietCard from "./QuietCard";
import styles from "./NowCardStyle";
import FriendFace from "../../Components/FriendFace/FriendFace";
import { useCardTextScale } from "@contexts/CardTextContext";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import Checkmark from "@resources/Icons/UI-icons/Checkmark";
import Reload from "@resources/Icons/UI-icons/Reload";
import { ThemedText } from "@resources/ThemedComponents";
import {
  RAIL_CARD,
  cheerOf,
  cheerState,
  minutesTrained,
  nextMinuteIn,
  plainCheer,
  trainingLines,
} from "@utils/homeTraining";

function CheerButton({ name, state, isHalf, onPress }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const isLarge = useCardTextScale() > 1.15;
  const good = t("cheers.presets.goodWorkout");
  const text =
    state === "sent"
      ? t("home.widgets.now.sent")
      : state === "failed"
        ? t("home.widgets.now.again")
        : isHalf && isLarge
          ? plainCheer(good)
          : good;
  const off = state === "sent" || state === "sending";
  const box =
    state === "sent"
      ? { borderWidth: 1, borderColor: theme.cardBorder }
      : state === "failed"
        ? { borderWidth: 1.5, borderColor: withAlpha(theme.title, 0.16) }
        : { backgroundColor: withAlpha(theme.fireCore, 0.18) };

  return (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={`${t("cheers.rowLabel", { name })}, ${state === "sent" ? t("cheers.youCheered") : text}`}
      accessibilityState={{ disabled: off, busy: state === "sending" }}
      accessibilityLiveRegion="polite"
      disabled={off}
      activeOpacity={0.85}
      hitSlop={CHEER_SLOP}
      onPress={onPress}
      style={[styles.cheer, isHalf && styles.cheerHalf, isHalf && isLarge && styles.cheerTight, box, state === "sending" && styles.sending]}
    >
      {state === "sent" ? (
        <Checkmark width={14} height={14} color={theme.quietText} thickness={2.8} />
      ) : state === "failed" ? (
        <Reload width={14} height={14} color={theme.title} />
      ) : null}
      <ThemedText
        style={styles.cheerText}
        setColor={state === "sent" ? theme.quietText : theme.title}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {text}
      </ThemedText>
    </TouchableOpacity>
  );
}

const CHEER_SLOP = { top: 3, bottom: 3 };

const NOBODY = [];

/** Draws the card again each time the minutes of one of them change. Asks nobody. */
function useMinutes(people) {
  const [drawnAt, setDrawnAt] = useState(0);

  useEffect(() => {
    const wait = nextMinuteIn(people);

    if (wait === null) {
      return undefined;
    }

    const timer = setTimeout(() => setDrawnAt(Date.now()), wait);

    return () => clearTimeout(timer);
  }, [drawnAt, people]);
}

function Friend({ person, layout, height, state, home }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const name = person.displayName || person.username || "";
  const { mode, isNarrow } = layout;
  const beside = mode === "beside";
  const isHalf = mode === "pair" || mode === "rail";
  const trained = minutesTrained(person);
  const minutes = trained === null ? null : t("home.hero.minutesShort", { count: trained });
  const gym = person.gym?.shortName || null;
  const lines = trainingLines({ minutes, gym, isNarrow });
  const below = lines.below ?? t(isHalf ? "home.sections.now" : "home.widgets.names.now");
  const says = [name, t("home.widgets.names.now"), minutes, gym].filter(Boolean).join(", ");

  return (
    <View
      style={[
        styles.card,
        beside ? styles.beside : styles.stacked,
        mode === "rail" ? [styles.railCard, { width: RAIL_CARD }] : styles.shared,
        { height, backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
      ]}
    >
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={says}
        activeOpacity={0.85}
        onPress={() => home.navigation.navigate("PublicProfilePage", { userId: person.id })}
        style={[styles.who, beside && styles.whoBeside]}
      >
        <View>
          <FriendFace person={person} size={beside ? 44 : 36} />
          {isHalf ? (
            <View
              style={[
                styles.faceDot,
                { backgroundColor: theme.primary, borderColor: theme.cardBackground },
              ]}
            />
          ) : null}
        </View>
        <View style={styles.copy}>
          <View style={styles.nameLine}>
            <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
              {name}
            </ThemedText>
            {lines.beside ? (
              <ThemedText style={styles.minutes} setColor={theme.quietText} numberOfLines={1}>
                {lines.beside}
              </ThemedText>
            ) : null}
          </View>
          <View style={styles.line}>
            {isHalf ? null : <View style={[styles.dot, { backgroundColor: theme.primary }]} />}
            <ThemedText style={styles.below} setColor={theme.quietText} numberOfLines={1}>
              {below}
            </ThemedText>
          </View>
        </View>
      </TouchableOpacity>
      {state === "none" ? null : (
        <CheerButton
          name={name}
          state={state}
          isHalf={isHalf}
          onPress={() => home.onCheer?.(cheerOf(person, home.training.cheers)?.eventId)}
        />
      )}
    </View>
  );
}

/**
 * The friends training now, with gym and minutes, each with a cheer: the same as the button on the
 * notification that they started, so a friend whose start did not reach you has none.
 * `data` is { people, cheers, layout }, with `layout` from trainingLayout. With nobody
 * training the card is only seen while Home is edited, and says when it shows.
 */
export default function NowCard({ width, height, data, home }) {
  const { t } = useTranslation();

  useMinutes(data?.people ?? NOBODY);

  if (!data) {
    return (
      <QuietCard
        drawing="friend"
        title={t("home.widgets.names.now")}
        body={t("home.widgets.now.when")}
        width={width}
        height={height}
      />
    );
  }

  const friends = data.people.map((person) => (
    <Friend
      key={person.id}
      person={person}
      layout={data.layout}
      height={height}
      state={cheerState(cheerOf(person, data.cheers), home.cheering)}
      home={home}
    />
  ));

  return data.layout.mode === "rail" ? (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.rail}
      contentContainerStyle={styles.railContent}
    >
      {friends}
    </ScrollView>
  ) : (
    <View style={styles.row}>{friends}</View>
  );
}
