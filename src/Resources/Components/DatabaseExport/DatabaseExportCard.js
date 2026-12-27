// "Save this phone's training data", in test builds only (see
// Utils/databaseExport.js). On the first screen of such a build, in Settings
// and on the login page. `db` is the database the app has open, if any;
// `onSaved` is told "saved" or, when only the person can know, "shared".

import { useState } from "react";
import { Alert, View, useColorScheme } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import { databaseExportService } from "../../../Services";
import { isDatabaseExportEnabled } from "../../../Utils/databaseExport";
import { Colors } from "../../GlobalStyling/colors";
import { ThemedButton, ThemedText } from "../../ThemedComponents";
import styles from "./DatabaseExportStyle";

export default function DatabaseExportCard({ db = null, onSaved, style }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { t } = useTranslation();
  const [isWorking, setIsWorking] = useState(false);
  const [result, setResult] = useState(null);
  const [isHeld, setIsHeld] = useState(() => databaseExportService.isCloudHeld());
  const [isSyncStarted, setIsSyncStarted] = useState(false);

  if (!isDatabaseExportEnabled()) {
    return null;
  }

  const { firstCopy } = databaseExportService.prepareDatabaseExport();
  const canSaveToFolder = databaseExportService.canSaveDatabaseToFolder();

  const run = async (exportDatabase, outcome) => {
    if (isWorking) {
      return;
    }

    setIsWorking(true);
    setResult(null);

    try {
      const file = await exportDatabase(db);

      if (file) {
        const params = {
          name: file.name,
          size: formatNumber(file.size / 1e6, { maximumFractionDigits: 1 }),
        };
        const isReadable = file.check.total > 0 && file.check.readable === file.check.total;

        setResult({
          text: t(
            outcome === "saved" ? "settings.databaseExport.saved" : "settings.databaseExport.shared",
            params
          ),
          check: t(
            isReadable ? "settings.databaseExport.checkOk" : "settings.databaseExport.checkBad",
            file.check
          ),
          color: theme.title,
          checkColor: isReadable ? theme.title : theme.danger,
        });
        onSaved?.(outcome);
      }
    } catch (error) {
      setResult({
        text: error?.message || t("settings.databaseExport.failed"),
        color: theme.danger,
      });
    } finally {
      setIsWorking(false);
    }
  };

  const askToStartSync = () => {
    Alert.alert(
      t("settings.databaseExport.syncTitle"),
      t("settings.databaseExport.syncBody"),
      [
        { text: t("settings.databaseExport.back"), style: "cancel" },
        {
          text: t("settings.databaseExport.startSync"),
          onPress: () => {
            databaseExportService.allowCloud();
            setIsHeld(false);
            setIsSyncStarted(true);
          },
        },
      ]
    );
  };

  return (
    <View
      style={[
        styles.card,
        { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
        style,
      ]}
    >
      <ThemedText style={styles.title} setColor={theme.title}>
        {t("settings.databaseExport.title")}
      </ThemedText>
      <ThemedText style={styles.body} setColor={theme.quietText}>
        {t("settings.databaseExport.body")}
      </ThemedText>
      {firstCopy === databaseExportService.FIRST_COPY.FAILED ? (
        <ThemedText style={styles.body} setColor={theme.danger}>
          {t("settings.databaseExport.firstCopyMissing")}
        </ThemedText>
      ) : null}
      {canSaveToFolder ? (
        <ThemedText style={styles.body} setColor={theme.quietText}>
          {t("settings.databaseExport.pickHint")}
        </ThemedText>
      ) : null}
      <ThemedText style={styles.warning} setColor={theme.title}>
        {t("settings.databaseExport.private")}
      </ThemedText>

      {canSaveToFolder ? (
        <ThemedButton
          title={t(isWorking ? "settings.databaseExport.working" : "settings.databaseExport.save")}
          onPress={() => run(databaseExportService.saveDatabaseExportToFolder, "saved")}
          disabled={isWorking}
          fullWidth
        />
      ) : null}
      <ThemedButton
        title={t(
          isWorking && !canSaveToFolder
            ? "settings.databaseExport.working"
            : "settings.databaseExport.share"
        )}
        variant={canSaveToFolder ? "secondary" : "primary"}
        onPress={() => run(databaseExportService.shareDatabaseExport, "shared")}
        disabled={isWorking}
        fullWidth
      />

      {result ? (
        <View accessibilityLiveRegion="polite" style={styles.result}>
          <ThemedText style={styles.body} setColor={result.color} selectable>
            {result.text}
          </ThemedText>
          {result.check ? (
            <ThemedText style={styles.body} setColor={result.checkColor}>
              {result.check}
            </ThemedText>
          ) : null}
        </View>
      ) : null}

      {isHeld ? (
        <>
          <ThemedText style={styles.body} setColor={theme.quietText}>
            {t("settings.databaseExport.held")}
          </ThemedText>
          <ThemedButton
            title={t("settings.databaseExport.startSync")}
            variant="secondary"
            onPress={askToStartSync}
            disabled={isWorking}
            fullWidth
          />
        </>
      ) : null}
      {isSyncStarted ? (
        <ThemedText style={styles.body} setColor={theme.title}>
          {t("settings.databaseExport.syncOn")}
        </ThemedText>
      ) : null}
    </View>
  );
}
