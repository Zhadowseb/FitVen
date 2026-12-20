import { ScrollView, TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import MapPin from "@resources/Icons/UI-icons/MapPin";
import { ThemedText } from "@resources/ThemedComponents";
import FriendFace from "../FriendFace/FriendFace";
import HomeSectionHeader from "../HomeSectionHeader/HomeSectionHeader";
import styles from "./TrainingNowStyle";

/**
 * "Training now": the friends whose workout is running, with a way to cheer
 * them on. One friend gets the whole width, two share it, and from three the
 * cards scroll sideways. Nobody training, no section.
 *
 * `cheers` maps a friend's cloud workout id to { eventId, sent }: a cheer
 * answers the notification that the workout started, so a friend whose start
 * did not reach you has no button (cheerService.getCheerableWorkouts).
 */
export default function TrainingNow({ people, cheers = {}, sendingWorkoutId = null, onCheer, onOpenPerson }) {
  const { t } = useTranslation();

  if (!people?.length) {
    return null;
  }

  const layout = people.length === 1 ? "wide" : people.length === 2 ? "pair" : "rail";
  const cards = people.map((person) => (
    <NowCard
      key={person.id}
      person={person}
      layout={layout}
      cheer={person.workoutId != null ? cheers[String(person.workoutId)] ?? null : null}
      isSending={sendingWorkoutId !== null && String(sendingWorkoutId) === String(person.workoutId)}
      onCheer={onCheer}
      onOpenPerson={onOpenPerson}
    />
  ));

  return (
    <View>
      <HomeSectionHeader title={t("home.sections.trainingNow", { count: people.length })} />

      {layout === "rail" ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
        >
          {cards}
        </ScrollView>
      ) : (
        <View style={styles.row}>{cards}</View>
      )}
    </View>
  );
}

function NowCard({ person, layout, cheer, isSending, onCheer, onOpenPerson }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const name = person.displayName || person.username || "";
  const place = person.gym?.shortName || null;
  const isWide = layout === "wide";
  const cheerButton = cheer ? (
    <TouchableOpacity
      accessibilityRole="button"
      accessibilityLabel={t("cheers.rowLabel", { name })}
      accessibilityState={{ disabled: cheer.sent || isSending, busy: isSending }}
      disabled={cheer.sent || isSending}
      activeOpacity={0.85}
      onPress={() => onCheer?.(person, cheer.eventId)}
      style={[
        styles.cheer,
        isWide && styles.cheerWide,
        { backgroundColor: withAlpha(theme.record, cheer.sent ? 0.07 : 0.14) },
      ]}
    >
      <ThemedText
        style={styles.cheerText}
        setColor={cheer.sent ? theme.quietText : theme.title}
        numberOfLines={1}
      >
        {cheer.sent ? t("cheers.youCheered") : t("cheers.presets.goodWorkout")}
      </ThemedText>
    </TouchableOpacity>
  ) : null;

  return (
    <View
      style={[
        styles.card,
        layout === "pair" && styles.cardPair,
        layout === "rail" && styles.cardRail,
        { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
      ]}
    >
      <View style={styles.top}>
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={[name, person.activityDetail, place].filter(Boolean).join(", ")}
          activeOpacity={0.85}
          onPress={() => onOpenPerson?.(person)}
          style={styles.who}
        >
          <FriendFace person={person} size={isWide ? 48 : 40} />

          <View style={styles.copy}>
            <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
              {name}
            </ThemedText>

            <View style={styles.liveLine}>
              <View style={[styles.liveDot, { backgroundColor: theme.primary }]} />
              <ThemedText style={styles.detail} setColor={theme.textStrong ?? theme.title} numberOfLines={1}>
                {person.activityDetail}
              </ThemedText>
            </View>

            {isWide && place ? <Place place={place} theme={theme} /> : null}
          </View>
        </TouchableOpacity>

        {isWide ? cheerButton : null}
      </View>

      {!isWide ? (
        <>
          <View style={styles.placeRow}>{place ? <Place place={place} theme={theme} /> : null}</View>
          {cheerButton}
        </>
      ) : null}
    </View>
  );
}

function Place({ place, theme }) {
  return (
    <View style={styles.placeLine}>
      <MapPin width={12} height={12} color={theme.quietText} thickness={2} />
      <ThemedText style={styles.place} setColor={theme.quietText} numberOfLines={1}>
        {place}
      </ThemedText>
    </View>
  );
}
