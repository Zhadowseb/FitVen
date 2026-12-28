import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  Pressable,
  SectionList,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { formatNumber, useTranslation } from "@localization";

import styles from "./ChooseExerciseStyle";
import BodyMapPreview from "@resources/Components/BodyMapPreview/BodyMapPreview";
import { Colors } from "@resources/GlobalStyling/colors";
import ChevronLeft from "@resources/Icons/UI-icons/ChevronLeft";
import Search from "@resources/Icons/UI-icons/Search";
import { ThemedText, ThemedView } from "@resources/ThemedComponents";
import { weightliftingService } from "@services";
import { formatRelativeDay } from "@utils/dateUtils";
import { buildExerciseChoices } from "@utils/exerciseChoices";

const keyOf = (row) => row.key;
const sameName = (name) => name;
const NO_CARDS = [];

/** What an exercise has to show for itself: its record, or its estimated 1RM. */
function subtitleOf(row, { kind, t }) {
  if (!row.best) return t("smallCards.exercises.afterFirstRecord");

  if (kind === "orm") {
    return row.best.oneRepMax
      ? `${formatNumber(row.best.oneRepMax.value)} ${t("smallCards.kgOneRepMax")}`
      : t("smallCards.noRecentSet");
  }

  return `${formatNumber(row.best.record)} ${t("smallCards.kg")} · ${formatRelativeDay(row.best.recordAt)}`;
}

function ExerciseRow({ row, kind, isChange, theme, onPick }) {
  const { t } = useTranslation();
  const { figure, status } = row;
  const isFree = status === "free";
  const quiet = isFree ? null : styles.quiet;

  return (
    <View style={[styles.row, { borderBottomColor: theme.border }]}>
      <View style={[styles.figure, quiet]}>
        {figure ? (
          <BodyMapPreview
            bodyView={figure.body_map_view}
            primaryRegionKeys={figure.primary_body_map_region_keys}
            secondaryRegionKeys={figure.secondary_body_map_region_keys}
            style={styles.body}
          />
        ) : null}
      </View>
      <View style={[styles.words, quiet]}>
        <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
          {row.label}
        </ThemedText>
        <ThemedText style={styles.subtitle} setColor={theme.quietText} numberOfLines={1}>
          {subtitleOf(row, { kind, t })}
        </ThemedText>
      </View>
      {isFree ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(
            isChange ? "smallCards.exercises.chooseA11y" : "smallCards.exercises.addA11y",
            { name: row.label }
          )}
          hitSlop={8}
          onPress={() => onPick(row.name)}
          style={({ pressed }) => [
            styles.button,
            { backgroundColor: theme.primary },
            pressed ? styles.pressed : null,
          ]}
        >
          <ThemedText style={styles.buttonText} setColor={theme.ink}>
            {t(isChange ? "smallCards.exercises.choose" : "smallCards.exercises.add")}
          </ThemedText>
        </Pressable>
      ) : status === "noRecord" ? null : (
        <ThemedText style={styles.taken} setColor={theme.quietText}>
          {`✓ ${t(`smallCards.exercises.${status}`)}`}
        </ThemedText>
      )}
    </View>
  );
}

/**
 * The exercises a card can be about, over the whole screen: the same list when
 * a card is added and when its exercise is changed (`isChange`). `onPick` gets
 * the stored name. `onDismiss` comes when the list is gone from the screen: wait
 * for it before opening a sheet, or iOS drops the sheet.
 */
export default function ChooseExercise({
  visible,
  kind,
  numbers,
  exerciseNameOf = sameName,
  onHome = NO_CARDS,
  chosen = null,
  isChange = false,
  onPick,
  onClose,
  onDismiss,
}) {
  const db = useSQLiteContext();
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [catalog, setCatalog] = useState([]);
  const [isFetching, setIsFetching] = useState(true);
  const [query, setQuery] = useState("");
  const exercises = numbers?.exercises ?? null;
  const wasVisibleRef = useRef(visible);
  const onDismissRef = useRef(onDismiss);

  onDismissRef.current = onDismiss;

  // Modal's own onDismiss only comes on iOS, and only there is it needed.
  useEffect(() => {
    const wasVisible = wasVisibleRef.current;

    wasVisibleRef.current = visible;

    if (wasVisible && !visible && Platform.OS !== "ios") onDismissRef.current?.();
  }, [visible]);

  useEffect(() => {
    if (!visible) return undefined;

    let cancelled = false;

    setQuery("");
    setIsFetching(true);
    weightliftingService
      .getExerciseLibraryEntries(db)
      .then((entries) => {
        if (!cancelled) setCatalog(entries);
      })
      // The exercises somebody has trained are in the numbers already.
      .catch((error) => console.warn("Could not read the exercises to choose from:", error))
      .finally(() => {
        if (!cancelled) setIsFetching(false);
      });

    return () => {
      cancelled = true;
    };
  }, [db, visible]);

  const sections = useMemo(() => {
    if (!visible) return [];

    const { withRecord, withoutRecord } = buildExerciseChoices({
      kind,
      exercises,
      catalog,
      onHome,
      chosen,
      query,
      nameOf: exerciseNameOf,
    });

    return [
      { title: t("smallCards.exercises.withRecord"), data: withRecord },
      { title: t("smallCards.exercises.withoutRecord"), data: withoutRecord },
    ].filter((section) => section.data.length > 0);
  }, [catalog, chosen, exerciseNameOf, exercises, kind, onHome, query, t, visible]);

  const renderItem = useCallback(
    ({ item }) => (
      <ExerciseRow row={item} kind={kind} isChange={isChange} theme={theme} onPick={onPick} />
    ),
    [isChange, kind, onPick, theme]
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={onClose}
      onDismiss={Platform.OS === "ios" ? onDismiss : undefined}
    >
      <ThemedView safe={["top", "left", "right"]}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("common.goBack")}
            onPress={onClose}
            style={styles.back}
          >
            <ChevronLeft width={22} height={22} color={theme.title} />
          </Pressable>
          <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
            {t("smallCards.exercises.title")}
          </ThemedText>
        </View>

        <View style={[styles.search, { borderColor: theme.border }]}>
          <Search width={17} height={17} color={theme.quietText} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("smallCards.exercises.search")}
            accessibilityLabel={t("smallCards.exercises.search")}
            placeholderTextColor={theme.quietText}
            selectionColor={theme.primary}
            keyboardAppearance={colorScheme === "dark" ? "dark" : "light"}
            autoCorrect={false}
            style={[styles.input, { color: theme.title }]}
          />
        </View>

        <SectionList
          sections={sections}
          keyExtractor={keyOf}
          renderItem={renderItem}
          renderSectionHeader={({ section }) => (
            <ThemedText
              style={styles.heading}
              setColor={theme.quietText}
              accessibilityRole="header"
            >
              {section.title}
            </ThemedText>
          )}
          ListEmptyComponent={
            isFetching ? (
              <View style={styles.fetching}>
                <ActivityIndicator color={theme.primaryText ?? theme.primary} />
                <ThemedText style={styles.fetchingText} setColor={theme.quietText}>
                  {t("exercises.loading")}
                </ThemedText>
              </View>
            ) : query.trim() ? (
              <ThemedText style={styles.none} setColor={theme.quietText}>
                {t("smallCards.exercises.none")}
              </ThemedText>
            ) : null
          }
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.list}
        />
      </ThemedView>
    </Modal>
  );
}
