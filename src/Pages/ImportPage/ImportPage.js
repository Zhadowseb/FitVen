import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, TextInput, TouchableOpacity, View, useColorScheme } from "react-native";
import { StatusBar } from "expo-status-bar";
import { useNavigation } from "@react-navigation/native";
import { useSQLiteContext } from "expo-sqlite";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "@contexts/AuthContext";
import { formatNumber, useTranslation } from "@localization";
import { Colors } from "@resources/GlobalStyling/colors";
import ChevronLeft from "@resources/Icons/UI-icons/ChevronLeft";
import Cross from "@resources/Icons/UI-icons/Cross";
import Sparkle from "@resources/Icons/UI-icons/Sparkle";
import {
  ThemedButton,
  ThemedKeyboardProtection,
  ThemedStateBlock,
  ThemedText,
  ThemedView,
} from "@resources/ThemedComponents";
import { askService, importService } from "@services";
import { MAX_TEXT_LENGTH, importMessageFor, linkOf, nextMonday } from "@utils/aiImport";
import { formatDate as formatAppDate } from "@utils/dateUtils";
import ImportConsent from "./Components/ImportConsent";
import ImportPreview from "./Components/ImportPreview";
import styles from "./ImportPageStyle";

/**
 * Import with AI (docs/AI-IMPORT.md): paste a text or a link, or choose a file
 * or a photo, the AI reads it, the person sees what it found and saves it - or not.
 *
 *   input -> (consent) -> reading -> preview -> saved
 *                                 -> none (nothing to import)
 *
 * Nothing is written before Save. While the AI reads and while it saves, the
 * screen cannot be left: an import that is counted is not thrown away by a
 * back swipe.
 */
export default function ImportPage() {
  const { t, language } = useTranslation();
  const navigation = useNavigation();
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  const [phase, setPhase] = useState("input");
  const [text, setText] = useState("");
  const [file, setFile] = useState(null);
  const [notice, setNotice] = useState(null);
  const [usage, setUsage] = useState(null);
  const [result, setResult] = useState(null);
  const [source, setSource] = useState(null);
  const [matchName, setMatchName] = useState(null);
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [consentFailed, setConsentFailed] = useState(false);
  const mountedRef = useRef(true);
  const busyRef = useRef(false);
  // Set before the first await, so a second tap on "Read with AI" or Save
  // does nothing - two reads would count two imports, two saves save twice.
  const actingRef = useRef(false);
  const startDate = useMemo(() => nextMonday(new Date()), []);

  busyRef.current = phase === "reading" || saving;

  useEffect(() => {
    mountedRef.current = true;

    return () => {
      mountedRef.current = false;
    };
  }, []);

  // A counted import is not thrown away by a back swipe while it is read.
  useEffect(
    () =>
      navigation.addListener("beforeRemove", (event) => {
        if (busyRef.current) {
          event.preventDefault();
        }
      }),
    [navigation]
  );

  const refreshUsage = useCallback(async () => {
    const response = await importService.getImportUsage();

    if (mountedRef.current && response.usage) {
      setUsage(response.usage);
    }
  }, []);

  useEffect(() => {
    refreshUsage();
  }, [refreshUsage]);

  const input = file ? file.input : text.trim() ? { kind: "text", text } : null;
  const noneLeft = usage ? usage.left <= 0 : false;

  /* -------------------------------------------------------------- picking -- */

  const pick = async (picker) => {
    setNotice(null);

    try {
      const picked = await picker();

      if (!mountedRef.current || picked.canceled) {
        return;
      }

      if (picked.error) {
        setNotice({ messageKey: `aiImport.pick.${picked.error}` });

        return;
      }

      setFile({ input: picked.input, name: picked.name ?? t("aiImport.input.fileHint") });
    } catch (error) {
      console.warn("Picking a file to import failed:", error?.name ?? "error");

      if (mountedRef.current) {
        setNotice({ messageKey: "aiImport.pick.read" });
      }
    }
  };

  /* -------------------------------------------------------------- reading -- */

  const read = async () => {
    if (!input || busyRef.current || actingRef.current) {
      return;
    }

    actingRef.current = true;
    setNotice(null);

    try {
      const consent = await askService.getAskConsent({ userId });

      if (!mountedRef.current) {
        return;
      }

      if (consent.code) {
        setNotice(importMessageFor(consent.code));

        return;
      }

      if (!consent.consented) {
        setPhase("consent");

        return;
      }

      setPhase("reading");

      const [response, matcher] = await Promise.all([
        importService.parseImport(input, { language }),
        importService.loadCatalogMatcher(db),
      ]);

      if (!mountedRef.current) {
        return;
      }

      if (response.usage) {
        setUsage(response.usage);
      }

      if (response.code) {
        if (response.code === "consent_required") {
          setPhase("consent");

          return;
        }

        setNotice(importMessageFor(response.code));
        setPhase("input");
        refreshUsage();

        return;
      }

      setMatchName(() => matcher);
      setResult(response.result);
      setSource(response.source ?? null);
      setPhase(response.result.kind === "none" ? "none" : "preview");

      if (response.result.kind === "none") {
        // Nothing found is given back: show the count as it is now.
        refreshUsage();
      }
    } catch (error) {
      console.error("Reading an import failed:", error?.name ?? "error");

      if (mountedRef.current) {
        setNotice(importMessageFor("error"));
        setPhase("input");
      }
    } finally {
      actingRef.current = false;
    }
  };

  const continueConsent = async () => {
    setConsentBusy(true);
    setConsentFailed(false);

    const response = await askService.setAskConsent(true, { userId });

    if (!mountedRef.current) {
      return;
    }

    setConsentBusy(false);

    if (response.code) {
      setConsentFailed(true);

      return;
    }

    setPhase("input");
    // The yes was for this import: read it straight away.
    setTimeout(() => read(), 0);
  };

  /* --------------------------------------------------------------- saving -- */

  const save = async () => {
    if (!result || saving || actingRef.current) {
      return;
    }

    actingRef.current = true;
    setSaving(true);
    setNotice(null);

    try {
      const outcome = await importService.saveImport(db, result, { startDate });

      if (mountedRef.current) {
        setSaved(outcome);
        setPhase("saved");
      }
    } catch (error) {
      console.error("Saving an import failed:", error?.name ?? "error");

      if (mountedRef.current) {
        setNotice({ messageKey: "aiImport.saved.failed" });
      }
    } finally {
      actingRef.current = false;

      if (mountedRef.current) {
        setSaving(false);
      }
    }
  };

  const startOver = () => {
    setResult(null);
    setSource(null);
    setSaved(null);
    setNotice(null);
    setPhase("input");
  };

  const openProgram = () => {
    navigation.replace("ProgramOverviewPage", {
      program_id: saved.programId,
      program_name: saved.programName,
      start_date: formatAppDate(startDate),
    });
  };

  /* ------------------------------------------------------------- drawing -- */

  const header = (
    <View style={[styles.header, { borderBottomColor: theme.hairline }]}>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={t("common.goBack")}
        accessibilityState={{ disabled: busyRef.current }}
        activeOpacity={0.8}
        disabled={busyRef.current}
        onPress={() => (phase === "consent" ? setPhase("input") : navigation.goBack())}
        style={[styles.backButton, { backgroundColor: theme.chipBackground }]}
      >
        <ChevronLeft width={18} height={18} color={theme.title} thickness={2} />
      </TouchableOpacity>
      <View style={styles.headerTitle}>
        <Sparkle width={18} height={18} color={theme.aiBox.icon} thickness={2} />
        <ThemedText accessibilityRole="header" numberOfLines={1} style={styles.headerTitleText} setColor={theme.title}>
          {t("aiImport.title")}
        </ThemedText>
      </View>
    </View>
  );

  const noticeLine = notice ? (
    <ThemedText accessibilityLiveRegion="polite" style={styles.errorText} setColor={theme.danger}>
      {t(notice.messageKey)}
    </ThemedText>
  ) : null;

  const footerStyle = [
    styles.footer,
    { borderTopColor: theme.hairline, paddingBottom: 12 + insets.bottom, backgroundColor: theme.background },
  ];

  let body = null;

  if (phase === "consent") {
    body = (
      <ImportConsent
        busy={consentBusy}
        failed={consentFailed}
        onContinue={continueConsent}
        onNotNow={() => setPhase("input")}
      />
    );
  } else if (phase === "reading") {
    body = (
      <View style={styles.reading} accessibilityLiveRegion="polite">
        <ThemedStateBlock variant="loading" indicatorColor={theme.aiBox.icon} />
        <ThemedText style={styles.readingTitle} setColor={theme.title}>
          {t("aiImport.reading.title")}
        </ThemedText>
        <ThemedText style={styles.readingBody} setColor={theme.quietText}>
          {t("aiImport.reading.body")}
        </ThemedText>
      </View>
    );
  } else if (phase === "none") {
    body = (
      <>
        <ThemedStateBlock
          fill
          variant="empty"
          title={t("aiImport.none.title")}
          message={result?.summary || t("aiImport.none.body")}
        />
        <View style={footerStyle}>
          <ThemedButton title={t("aiImport.preview.again")} onPress={startOver} fullWidth />
        </View>
      </>
    );
  } else if (phase === "saved" && saved) {
    const message =
      saved.kind === "program"
        ? t("aiImport.saved.program", { name: saved.programName })
        : t(`aiImport.saved.${saved.kind}`, { count: saved.count });

    body = (
      <>
        <ThemedStateBlock
          fill
          variant="empty"
          icon={<Sparkle width={32} height={32} color={theme.aiBox.icon} thickness={2} />}
          title={t(`aiImport.kind.${saved.kind}`)}
          message={message}
        />
        <View style={footerStyle}>
          {saved.kind === "program" ? (
            <ThemedButton title={t("aiImport.saved.openProgram")} onPress={openProgram} fullWidth />
          ) : null}
          <ThemedButton
            title={t("aiImport.saved.done")}
            variant={saved.kind === "program" ? "secondary" : "primary"}
            onPress={() => navigation.goBack()}
            fullWidth
          />
        </View>
      </>
    );
  } else if (phase === "preview" && result && matchName) {
    body = (
      <>
        <ScrollView
          style={styles.screen}
          contentContainerStyle={[styles.content, { paddingBottom: 24 }]}
          showsVerticalScrollIndicator={false}
        >
          <ImportPreview result={result} source={source} matchName={matchName} startDate={startDate} />
          {noticeLine}
        </ScrollView>
        <View style={footerStyle}>
          <View style={styles.footerRow}>
            <ThemedButton
              style={styles.footerButton}
              title={t("aiImport.preview.again")}
              variant="secondary"
              disabled={saving}
              onPress={startOver}
            />
            <ThemedButton
              style={styles.footerButton}
              title={t("aiImport.preview.save")}
              disabled={saving}
              onPress={save}
            />
          </View>
        </View>
      </>
    );
  } else {
    const usageLine = usage
      ? noneLeft
        ? t("aiImport.usage.none")
        : t("aiImport.usage.left", { count: usage.left })
      : null;

    body = (
      <ThemedKeyboardProtection
        scroll
        contentContainerStyle={styles.content}
        footer={
          <View style={footerStyle}>
            {usageLine ? (
              <ThemedText style={styles.quiet} setColor={noneLeft ? theme.danger : theme.quietText}>
                {usageLine}
              </ThemedText>
            ) : null}
            <ThemedButton
              title={t("aiImport.input.read")}
              disabled={!input || noneLeft}
              onPress={read}
              fullWidth
            />
          </View>
        }
      >
        <ThemedText style={styles.intro} setColor={theme.text}>
          {t("aiImport.input.intro")}
        </ThemedText>

        {file ? (
          <View style={[styles.fileChip, { backgroundColor: theme.cardBackground, borderColor: theme.aiBox.border }]}>
            <ThemedText style={styles.fileName} setColor={theme.title} numberOfLines={1}>
              {file.name}
            </ThemedText>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("aiImport.input.remove", { name: file.name })}
              onPress={() => setFile(null)}
              style={styles.fileRemove}
            >
              <Cross width={16} height={16} color={theme.quietText} thickness={2.2} />
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TextInput
              value={text}
              onChangeText={(value) => setText(value.slice(0, MAX_TEXT_LENGTH))}
              placeholder={t("aiImport.input.placeholder")}
              placeholderTextColor={theme.iconColor}
              multiline
              maxLength={MAX_TEXT_LENGTH}
              accessibilityLabel={t("aiImport.input.placeholder")}
              style={[
                styles.textArea,
                { backgroundColor: theme.uiBackground, borderColor: theme.cardBorder, color: theme.text },
              ]}
            />
            {linkOf(text) ? (
              <ThemedText accessibilityLiveRegion="polite" style={styles.quiet} setColor={theme.quietText}>
                {t("aiImport.input.link")}
              </ThemedText>
            ) : null}
            {text.length > MAX_TEXT_LENGTH * 0.8 ? (
              <ThemedText style={styles.counter} setColor={theme.quietText}>
                {t("aiImport.input.characters", {
                  count: formatNumber(text.length),
                  max: formatNumber(MAX_TEXT_LENGTH),
                })}
              </ThemedText>
            ) : null}
          </>
        )}

        <View style={styles.pickRow}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityHint={t("aiImport.input.fileHint")}
            activeOpacity={0.8}
            onPress={() => pick(importService.pickImportFile)}
            style={[styles.pickButton, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
          >
            <ThemedText style={styles.pickTitle} setColor={theme.title}>
              {t("aiImport.input.file")}
            </ThemedText>
            <ThemedText style={styles.pickHint} setColor={theme.quietText} numberOfLines={2}>
              {t("aiImport.input.fileHint")}
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.8}
            onPress={() => pick(importService.pickImportPhoto)}
            style={[styles.pickButton, { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder }]}
          >
            <ThemedText style={styles.pickTitle} setColor={theme.title}>
              {t("aiImport.input.photo")}
            </ThemedText>
          </TouchableOpacity>
        </View>

        <ThemedText style={styles.quiet} setColor={theme.quietText}>
          {t("aiImport.input.note")}
        </ThemedText>

        {noticeLine}
      </ThemedKeyboardProtection>
    );
  }

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.screen}>
      <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
      {header}
      {body}
    </ThemedView>
  );
}
