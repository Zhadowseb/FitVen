import { useEffect, useState } from "react";
import { View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import { Colors } from "../../../../Resources/GlobalStyling/colors";
import {
  ThemedButton,
  ThemedModal,
  ThemedText,
  ThemedTextInput,
} from "../../../../Resources/ThemedComponents";
import { formatClock, segmentSeconds } from "../../../../Utils/treadmillPlan";
import styles from "./TreadmillStyle";

const parse = (text) => {
  const number = Number(String(text ?? "").trim().replace(",", "."));

  return Number.isFinite(number) && number > 0 ? number : null;
};

// Distance and speed of one segment. The time it will take is shown as you
// type, worked out from the two - it is never typed in.
export default function SegmentEditModal({ step, title, onClose, onSave, onRemove }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t, language } = useTranslation();
  const separator = language === "en" ? "." : ",";
  const [distanceText, setDistanceText] = useState("");
  const [speedText, setSpeedText] = useState("");

  useEffect(() => {
    if (!step) {
      return;
    }

    setDistanceText(step.distanceKm > 0 ? String(step.distanceKm).replace(".", separator) : "");
    setSpeedText(step.speedKmh > 0 ? String(step.speedKmh).replace(".", separator) : "");
  }, [separator, step]);

  const distanceKm = parse(distanceText);
  const speedKmh = parse(speedText);
  const canSave = distanceKm !== null && speedKmh !== null && distanceKm <= 100 && speedKmh <= 40;
  const seconds = canSave ? segmentSeconds({ distanceKm, speedKmh }) : null;

  return (
    <ThemedModal visible={!!step} title={title} onClose={onClose}>
      <View style={styles.modalFields}>
        <View style={styles.modalField}>
          <ThemedText style={styles.modalLabel} setColor={theme.quietText}>
            {t("treadmill.plan.distanceLabel")}
          </ThemedText>
          <ThemedTextInput
            value={distanceText}
            onChangeText={setDistanceText}
            keyboardType="decimal-pad"
            accessibilityLabel={t("treadmill.plan.distanceLabel")}
            suffix={t("treadmill.units.km")}
            maxLength={5}
          />
        </View>
        <View style={styles.modalField}>
          <ThemedText style={styles.modalLabel} setColor={theme.quietText}>
            {t("treadmill.plan.speedLabel")}
          </ThemedText>
          <ThemedTextInput
            value={speedText}
            onChangeText={setSpeedText}
            keyboardType="decimal-pad"
            accessibilityLabel={t("treadmill.plan.speedLabel")}
            suffix={t("treadmill.units.kmh")}
            maxLength={4}
          />
        </View>
      </View>

      <ThemedText style={styles.modalHint} setColor={theme.quietText}>
        {seconds !== null ? t("treadmill.plan.worksOutTo", { time: formatClock(seconds) }) : " "}
      </ThemedText>

      <View style={styles.modalActions}>
        <ThemedButton
          title={t("treadmill.plan.remove")}
          variant="danger"
          onPress={onRemove}
          style={styles.modalAction}
        />
        <ThemedButton
          title={t("treadmill.plan.save")}
          disabled={!canSave}
          onPress={() => onSave({ distanceKm, speedKmh })}
          style={styles.modalAction}
        />
      </View>
    </ThemedModal>
  );
}
