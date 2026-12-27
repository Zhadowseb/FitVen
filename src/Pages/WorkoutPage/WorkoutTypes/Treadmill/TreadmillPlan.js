import { useState } from "react";
import { Pressable, Text, View, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "../../../../Resources/GlobalStyling/colors";
import { PageScrollView, ThemedText } from "../../../../Resources/ThemedComponents";
import ArrowLeft from "../../../../Resources/Icons/UI-icons/ArrowLeft";
import Checkmark from "../../../../Resources/Icons/UI-icons/Checkmark";
import Fire from "../../../../Resources/Icons/UI-icons/Fire";
import Plus from "../../../../Resources/Icons/UI-icons/Plus";
import Snow from "../../../../Resources/Icons/UI-icons/Snow";
import ThreeDots from "../../../../Resources/Icons/UI-icons/ThreeDots";
import { treadmillService } from "../../../../Services";
import { formatClock, formatKm, formatSpeed, planTotals } from "../../../../Utils/treadmillPlan";
import SegmentEditModal from "./SegmentEditModal";
import styles from "./TreadmillStyle";

// The plan of a treadmill interval run, before it starts: a warm-up to add,
// the intervals with a rest between each, a cool-down to add, and the whole
// workout added up over the Start button. A row is changed by tapping it.
//
// The table shows distance and speed, as a treadmill does; the time is worked
// out from the two (Utils/treadmillPlan.js).
export default function TreadmillPlan({ workoutId, title, timeline, hasStarted, onOpenOptions, onEdit }) {
  const db = useSQLiteContext();
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t, language } = useTranslation();
  const separator = language === "en" ? "." : ",";
  const [editing, setEditing] = useState(null);
  const [isStarting, setIsStarting] = useState(false);

  const steps = timeline ?? [];
  const warmup = steps.find((step) => step.kind === "warmup") ?? null;
  const cooldown = steps.find((step) => step.kind === "cooldown") ?? null;
  const working = steps.filter((step) => step.kind === "interval" || step.kind === "pause");
  const totals = planTotals(steps);
  const hasOpenStep = steps.some((step) => !step.done);

  const start = async () => {
    if (isStarting || !hasOpenStep) {
      return;
    }

    setIsStarting(true);

    try {
      await treadmillService.startWorkout(db, workoutId);
    } catch (error) {
      console.error("Failed to start the treadmill run:", error);
    } finally {
      setIsStarting(false);
    }
  };

  const nameOf = (step) =>
    step.kind === "interval"
      ? t("treadmill.plan.editTitle", { number: step.number })
      : step.kind === "pause"
        ? t("treadmill.plan.editRestTitle")
        : step.kind === "warmup"
          ? t("treadmill.plan.editWarmupTitle")
          : t("treadmill.plan.editCooldownTitle");

  const segmentSummary = (step) =>
    `${formatKm(step.distanceKm, separator)} ${t("treadmill.units.km")} · ${formatSpeed(step.speedKmh, separator)} ${t("treadmill.units.kmh")} · ${formatClock(step.plannedSeconds)} ${t("treadmill.units.min")}`;

  const sectionCard = ({ step, type, Icon, eyebrowKey, addKey }) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={step ? t("treadmill.plan.editSegment", { name: nameOf(step) }) : t(addKey)}
      onPress={() =>
        step ? setEditing(step) : onEdit(() => treadmillService.addSection(db, { workoutId, type }))
      }
      style={({ pressed }) => [
        styles.sectionCard,
        { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder, opacity: pressed ? 0.8 : 1 },
      ]}
    >
      <View style={[styles.sectionIcon, { borderColor: theme.border }]}>{Icon}</View>
      <View style={styles.sectionText}>
        <ThemedText style={styles.eyebrow} setColor={theme.quietText}>
          {t(eyebrowKey)}
        </ThemedText>
        <ThemedText style={styles.sectionTitle} setColor={theme.title} numberOfLines={1}>
          {step ? segmentSummary(step) : t(addKey)}
        </ThemedText>
      </View>
      {step?.done ? (
        <Checkmark width={20} height={20} color={theme.workoutTreadmill} thickness={2.4} />
      ) : !step ? (
        <Plus width={22} height={22} color={theme.primaryText} thickness={2.4} />
      ) : null}
    </Pressable>
  );

  const unit = (text) => <Text style={[styles.unit, { color: theme.quietText }]}>{` ${text}`}</Text>;

  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("treadmill.plan.back")}
          hitSlop={10}
          onPress={() => navigation.goBack()}
          style={styles.headerButton}
        >
          <ArrowLeft color={theme.primaryText} />
        </Pressable>

        <View style={styles.headerTitleGroup}>
          <ThemedText style={styles.headerEyebrow} setColor={theme.quietText} numberOfLines={1}>
            {t("treadmill.plan.eyebrow")}
          </ThemedText>
          <ThemedText style={styles.headerTitle} setColor={theme.title} numberOfLines={1}>
            {title ?? t("treadmill.plan.title")}
          </ThemedText>
        </View>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("treadmill.plan.options")}
          hitSlop={10}
          onPress={onOpenOptions}
          style={styles.headerButton}
        >
          <ThreeDots width={20} height={20} />
        </Pressable>
      </View>

      <PageScrollView contentContainerStyle={styles.planContent}>
        {sectionCard({
          step: warmup,
          type: "WARMUP",
          Icon: <Fire width={20} height={20} color={theme.primaryText} />,
          eyebrowKey: "treadmill.plan.warmup",
          addKey: "treadmill.plan.addWarmup",
        })}

        <View
          style={[
            styles.intervalsCard,
            { backgroundColor: theme.cardBackground, borderColor: theme.primary },
          ]}
        >
          <ThemedText style={styles.intervalsTitle} setColor={theme.title}>
            {t("treadmill.plan.intervals")}
          </ThemedText>

          <View style={[styles.tableRow, styles.tableHead, { borderBottomColor: theme.hairline }]}>
            <ThemedText
              style={[styles.colSet, styles.headCell]}
              setColor={theme.quietText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {t("treadmill.plan.columns.set")}
            </ThemedText>
            <ThemedText
              style={[styles.colDistance, styles.headCell]}
              setColor={theme.quietText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {t("treadmill.plan.columns.distance")}
            </ThemedText>
            <ThemedText
              style={[styles.colSpeed, styles.headCell]}
              setColor={theme.quietText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {t("treadmill.plan.columns.speed")}
            </ThemedText>
            <ThemedText
              style={[styles.colTime, styles.headCell]}
              setColor={theme.quietText}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.6}
            >
              {t("treadmill.plan.columns.time")}
            </ThemedText>
            <View style={styles.colDone} />
          </View>

          {working.length === 0 && (
            <ThemedText style={styles.empty} setColor={theme.quietText}>
              {t("treadmill.plan.empty")}
            </ThemedText>
          )}

          {working.map((step) => {
            const isPause = step.kind === "pause";

            return (
              <Pressable
                key={step.runId}
                accessibilityRole="button"
                accessibilityLabel={`${t("treadmill.plan.editSegment", { name: nameOf(step) })}. ${segmentSummary(step)}`}
                onPress={() => setEditing(step)}
                style={({ pressed }) => [
                  styles.tableRow,
                  styles.bodyRow,
                  { borderBottomColor: theme.hairline, opacity: pressed ? 0.7 : 1 },
                ]}
              >
                <View style={styles.colSet}>
                  <View
                    style={[
                      styles.setBadge,
                      { backgroundColor: isPause ? withAlpha(theme.quietText, 0.18) : theme.primary },
                    ]}
                  >
                    {isPause ? (
                      <View style={styles.pauseGlyph}>
                        <View style={[styles.pauseBar, { backgroundColor: theme.quietText }]} />
                        <View style={[styles.pauseBar, { backgroundColor: theme.quietText }]} />
                      </View>
                    ) : (
                      <Text style={[styles.setNumber, { color: theme.textInverted }]}>{step.number}</Text>
                    )}
                  </View>
                </View>
                <Text style={[styles.colDistance, styles.cell, { color: theme.title }]}>
                  {formatKm(step.distanceKm, separator)}
                  {unit(t("treadmill.units.km"))}
                </Text>
                <Text style={[styles.colSpeed, styles.cell, { color: theme.title }]}>
                  {formatSpeed(step.speedKmh, separator)}
                  {unit(t("treadmill.units.kmh"))}
                </Text>
                <Text style={[styles.colTime, styles.cell, { color: theme.title }]}>
                  {formatClock(step.plannedSeconds)}
                  {unit(t("treadmill.units.min"))}
                </Text>
                <View style={styles.colDone}>
                  {step.done ? (
                    <Checkmark width={18} height={18} color={theme.workoutTreadmill} thickness={2.6} />
                  ) : (
                    <View style={[styles.doneRing, { borderColor: theme.border }]} />
                  )}
                </View>
              </Pressable>
            );
          })}

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("treadmill.plan.addInterval")}
            hitSlop={8}
            onPress={() => onEdit(() => treadmillService.addInterval(db, workoutId))}
            style={({ pressed }) => [styles.addInterval, { opacity: pressed ? 0.6 : 1 }]}
          >
            <Plus width={24} height={24} color={theme.primaryText} thickness={2.4} />
          </Pressable>
        </View>

        {sectionCard({
          step: cooldown,
          type: "COOLDOWN",
          Icon: <Snow width={20} height={20} stroke={theme.quietText} color={theme.quietText} />,
          eyebrowKey: "treadmill.plan.cooldown",
          addKey: "treadmill.plan.addCooldown",
        })}

        <View
          style={[
            styles.totalCard,
            { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
          ]}
        >
          <ThemedText style={[styles.eyebrow, styles.totalEyebrow]} setColor={theme.quietText}>
            {t("treadmill.plan.totalEyebrow")}
          </ThemedText>
          <View style={styles.totalRow}>
            <Text style={[styles.totalValue, { color: theme.title }]}>
              {totals.intervals}
              {unit(t("treadmill.plan.sets", { count: totals.intervals }))}
            </Text>
            <View style={[styles.totalDivider, { backgroundColor: theme.border }]} />
            <Text style={[styles.totalValue, { color: theme.title }]}>
              {formatClock(totals.seconds)}
              {unit(t("treadmill.units.min"))}
            </Text>
            <View style={[styles.totalDivider, { backgroundColor: theme.border }]} />
            <Text style={[styles.totalValue, { color: theme.title }]}>
              {formatKm(totals.distanceKm, separator)}
              {unit(t("treadmill.units.km"))}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !hasOpenStep || isStarting }}
            disabled={!hasOpenStep || isStarting}
            onPress={start}
            style={({ pressed }) => [
              styles.startButton,
              {
                backgroundColor: theme.primary,
                opacity: !hasOpenStep || isStarting ? 0.5 : pressed ? 0.85 : 1,
              },
            ]}
          >
            <Text style={[styles.startLabel, { color: theme.textInverted }]}>
              {hasStarted ? t("treadmill.plan.continue") : t("treadmill.plan.start")}
            </Text>
          </Pressable>
        </View>
      </PageScrollView>

      <SegmentEditModal
        step={editing}
        title={editing ? nameOf(editing) : ""}
        onClose={() => setEditing(null)}
        onSave={({ distanceKm, speedKmh }) => {
          const step = editing;

          setEditing(null);
          void onEdit(() =>
            treadmillService.updateSegment(db, { runId: step.runId, distanceKm, speedKmh })
          );
        }}
        onRemove={() => {
          const step = editing;

          setEditing(null);
          void onEdit(() => treadmillService.removeSegment(db, { workoutId, runId: step.runId }));
        }}
      />
    </View>
  );
}
