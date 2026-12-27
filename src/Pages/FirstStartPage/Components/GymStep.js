import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Keyboard,
  ScrollView,
  TextInput,
  TouchableOpacity,
  View,
  useColorScheme,
} from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { useTranslation } from "@localization";

import styles from "../FirstStartPageStyle";
import { useGymSearch } from "@resources/Components/useGymSearch";
import { Colors } from "@resources/GlobalStyling/colors";
import Checkmark from "@resources/Icons/UI-icons/Checkmark";
import ChevronRight from "@resources/Icons/UI-icons/ChevronRight";
import Search from "@resources/Icons/UI-icons/Search";
import { ThemedText, ThemedTitle } from "@resources/ThemedComponents";
import { firstStartService, gymService } from "@services";

/**
 * Step 2: the centre, by name or town. It never asks where the phone is. A tap on any
 * row is the answer and goes on; there is no button to press afterwards.
 */
export default function GymStep({ userId, gymId, onChosen, onNext, onDoneElsewhere }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [savingKey, setSavingKey] = useState(null);
  const [chosen, setChosen] = useState(null);
  const savingRef = useRef(false);
  // "Skip" and back work while it is being kept, and this must not then go on again.
  const isHereRef = useRef(true);
  const { results, isSearching } = useGymSearch(query, setError);

  useEffect(() => {
    isHereRef.current = true;

    return () => {
      isHereRef.current = false;
    };
  }, []);

  // Been here before: the centre already chosen stands first.
  useEffect(() => {
    let active = true;

    if (gymId !== null) {
      gymService
        .getGymById(gymId)
        .then((gym) => active && setChosen(gym))
        .catch(() => {});
    }

    return () => {
      active = false;
    };
  }, [gymId]);

  const answer = async (key, nextId) => {
    if (savingRef.current) {
      return;
    }

    Keyboard.dismiss();

    if (nextId === gymId) {
      onNext();
      return;
    }

    savingRef.current = true;
    setSavingKey(key);
    setError("");

    try {
      const isKept = await firstStartService.chooseGym({ userId, gymId: nextId });

      if (!isKept) {
        onDoneElsewhere();
        return;
      }

      onChosen(nextId);

      if (isHereRef.current) {
        onNext();
      }
    } catch (saveError) {
      console.warn("Could not keep the centre:", saveError);
      setError(t("firstStart.gym.saveFailed"));
    } finally {
      savingRef.current = false;
      setSavingKey(null);
    }
  };

  const renderRow = ({ key, title, meta, isChosen = false, isLast = false, onPress }) => (
    <TouchableOpacity
      key={key}
      accessibilityRole="button"
      accessibilityState={{ selected: isChosen, busy: savingKey === key }}
      activeOpacity={0.7}
      onPress={onPress}
      style={[styles.row, { borderBottomColor: theme.border }, isLast && styles.rowLast]}
    >
      <View style={styles.rowText}>
        <ThemedText style={styles.rowTitle} setColor={theme.title} numberOfLines={2}>
          {title}
        </ThemedText>
        {meta ? (
          <ThemedText style={styles.rowMeta} setColor={theme.quietText} numberOfLines={2}>
            {meta}
          </ThemedText>
        ) : null}
      </View>
      {savingKey === key ? (
        <ActivityIndicator size="small" color={theme.primary} />
      ) : isChosen ? (
        <Checkmark width={18} height={18} color={theme.primaryText} thickness={2.6} />
      ) : (
        <ChevronRight width={18} height={18} color={theme.quietText} />
      )}
    </TouchableOpacity>
  );

  const renderGym = (gym) =>
    renderRow({
      key: `gym-${gym.id}`,
      title: gym.shortName || gym.name,
      meta: gym.city,
      isChosen: gym.id === gymId,
      onPress: () => answer(`gym-${gym.id}`, gym.id),
    });

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.fill}>
      <View style={styles.top}>
        <ThemedTitle type="h2" style={styles.title} accessibilityRole="header">
          {t("firstStart.gym.title")}
        </ThemedTitle>
        <ThemedText style={styles.sub} setColor={theme.quietText}>
          {t("firstStart.gym.seen")}
        </ThemedText>
        <View
          style={[
            styles.search,
            { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
          ]}
        >
          <Search width={20} height={20} color={theme.quietText} />
          <TextInput
            value={query}
            onChangeText={(text) => {
              setError("");
              setQuery(text);
            }}
            placeholder={t("firstStart.gym.search")}
            placeholderTextColor={theme.quietText}
            accessibilityLabel={t("firstStart.gym.search")}
            autoCorrect={false}
            returnKeyType="search"
            style={[styles.searchInput, { color: theme.title }]}
          />
          {isSearching ? <ActivityIndicator size="small" color={theme.primary} /> : null}
        </View>
        {error ? (
          <ThemedText style={styles.error} setColor={theme.danger} accessibilityLiveRegion="polite">
            {error}
          </ThemedText>
        ) : null}
      </View>

      <ScrollView
        style={styles.fill}
        contentContainerStyle={styles.rows}
        keyboardShouldPersistTaps="handled"
      >
        {results ? (
          <>
            {results.map(renderGym)}
            {renderRow({
              key: "not-listed",
              title: t("firstStart.gym.notListed"),
              meta: t("firstStart.gym.notListedMeta"),
              isLast: true,
              onPress: () => answer("not-listed", null),
            })}
          </>
        ) : (
          <>
            {chosen && chosen.id === gymId ? renderGym(chosen) : null}
            {renderRow({
              key: "several",
              title: t("firstStart.gym.several"),
              meta: t("firstStart.gym.severalMeta"),
              onPress: () => answer("several", null),
            })}
            {renderRow({
              key: "at-home",
              title: t("firstStart.gym.atHome"),
              meta: t("firstStart.gym.atHomeMeta"),
              isLast: true,
              onPress: () => answer("at-home", null),
            })}
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
