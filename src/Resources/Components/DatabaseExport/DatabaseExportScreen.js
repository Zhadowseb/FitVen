// The first screen of a test build, before the app has opened a database: see
// Services/databaseExportService.js. It comes back at every start until the
// file has been saved and the person has let the sync start.

import { useState } from "react";
import { Alert, ScrollView, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import { databaseExportService } from "../../../Services";
import { Colors } from "../../GlobalStyling/colors";
import { ThemedButton, ThemedText, ThemedView } from "../../ThemedComponents";
import DatabaseExportCard from "./DatabaseExportCard";
import styles from "./DatabaseExportStyle";

export default function DatabaseExportScreen({ onContinue }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  // null, "shared" or "saved": a share sheet does not say what became of it.
  const [outcome, setOutcome] = useState(null);
  // It can also be back only because the cloud is still held.
  const isSaved =
    outcome === "saved" || databaseExportService.prepareDatabaseExport().isExported;

  const leave = (exported) => {
    databaseExportService.leaveDatabaseExport({ exported });
    onContinue();
  };

  const handleContinue = () => {
    if (isSaved) {
      leave(true);
      return;
    }

    const isShared = outcome === "shared";

    Alert.alert(
      t(isShared ? "settings.databaseExport.leaveSharedTitle" : "settings.databaseExport.leaveTitle"),
      t(isShared ? "settings.databaseExport.leaveSharedBody" : "settings.databaseExport.leaveBody"),
      [
        { text: t("settings.databaseExport.back"), style: "cancel" },
        { text: t("settings.databaseExport.leaveConfirm"), onPress: () => leave(isShared) },
      ]
    );
  };

  return (
    <ThemedView safe={["top", "left", "right", "bottom"]} style={styles.screen}>
      <ScrollView contentContainerStyle={styles.screenContent}>
        <ThemedText style={styles.eyebrow} setColor={theme.quietText}>
          {t("settings.databaseExport.gateEyebrow")}
        </ThemedText>
        <ThemedText style={styles.body} setColor={theme.text}>
          {t("settings.databaseExport.gateBody")}
        </ThemedText>
        <DatabaseExportCard
          onSaved={(next) => setOutcome((current) => (current === "saved" ? current : next))}
        />
      </ScrollView>

      <View style={styles.footer}>
        <ThemedButton
          title={t(
            isSaved
              ? "settings.databaseExport.continue"
              : "settings.databaseExport.continueWithout"
          )}
          variant={isSaved ? "primary" : "secondary"}
          onPress={handleContinue}
          fullWidth
        />
      </View>
    </ThemedView>
  );
}
