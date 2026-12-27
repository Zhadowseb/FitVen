import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Linking,
  Pressable,
  TextInput,
  View,
  useColorScheme,
} from "react-native";
import { useFocusEffect } from "@react-navigation/native";
import { useTranslation } from "@localization";

import styles from "./NotificationSettingsPageStyle";
import { useAuth } from "../../Contexts/AuthContext";
import {
  liveWorkoutService,
  notificationService,
  socialService,
} from "../../Services";
import { Colors, withAlpha } from "../../Resources/GlobalStyling/colors";
import Checkmark from "../../Resources/Icons/UI-icons/Checkmark";
import Cross from "../../Resources/Icons/UI-icons/Cross";
import Search from "../../Resources/Icons/UI-icons/Search";
import {
  ThemedHeader,
  ThemedKeyboardProtection,
  ThemedText,
  ThemedTitle,
  ThemedView,
ThemedCard,
  ThemedSwitch,
} from "../../Resources/ThemedComponents";

// Keys rather than text: a constant built at module load would be frozen in
// whatever language the app started in. The screen translates them.
const WORKOUT_START_OPTIONS = [
  {
    value: notificationService.WORKOUT_START_NOTIFICATION_MODES.NONE,
    titleKey: "notifications.settings.modes.none.title",
    bodyKey: "notifications.settings.modes.none.body",
  },
  {
    value: notificationService.WORKOUT_START_NOTIFICATION_MODES.FOLLOWING,
    titleKey: "notifications.settings.modes.following.title",
    bodyKey: "notifications.settings.modes.following.body",
  },
  {
    value: notificationService.WORKOUT_START_NOTIFICATION_MODES.CUSTOM,
    titleKey: "notifications.settings.modes.custom.title",
    bodyKey: "notifications.settings.modes.custom.body",
  },
];

// Why a saved choice may still not reach this device, by the reason the
// service gives back.
const REGISTRATION_WARNING_KEYS = {
  permission_denied: "notifications.settings.savedPermissionDenied",
  blocked_by_active_owner: "notifications.settings.savedBlockedByOwner",
};

function getInitials(profile) {
  const name = profile?.displayName || profile?.usernameBase || profile?.username;
  const words = `${name ?? ""}`
    .replace(/#\d+$/, "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  if (!words.length) {
    return "?";
  }

  return words
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
}

function matchesProfileQuery(profile, query) {
  const normalizedQuery = query.trim().toLowerCase();

  if (!normalizedQuery) {
    return true;
  }

  return [profile.displayName, profile.username, profile.usernameBase]
    .filter(Boolean)
    .some((value) => value.toLowerCase().includes(normalizedQuery));
}

export default function NotificationSettingsPage() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { user } = useAuth();
  const [selectedMode, setSelectedMode] = useState(
    notificationService.DEFAULT_WORKOUT_START_NOTIFICATION_MODE
  );
  const [selectedSourceIds, setSelectedSourceIds] = useState([]);
  const [followingProfiles, setFollowingProfiles] = useState([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [savingMode, setSavingMode] = useState(null);
  const [savingSourceId, setSavingSourceId] = useState(null);
  const [feedback, setFeedback] = useState("");
  const [feedbackTone, setFeedbackTone] = useState("error");
  // This phone's own setting, so it is read whether or not anybody is signed
  // in, and never waits for the push settings.
  const [lockScreenEnabled, setLockScreenEnabled] = useState(null);
  const [lockScreenSupported, setLockScreenSupported] = useState(true);
  // Whether the card would be seen: on Android it needs the phone's permission.
  const [lockScreenVisible, setLockScreenVisible] = useState(true);
  // { enabled, available } once read. Read apart from the push settings, so a
  // database without the column only greys this switch out.
  const [postLikes, setPostLikes] = useState(null);
  const [savingPostLikes, setSavingPostLikes] = useState(false);
  // The same for "When someone cheers you on".
  const [cheers, setCheers] = useState(null);
  const [savingCheers, setSavingCheers] = useState(false);
  const titleColor = theme.title ?? theme.text;
  const quietText = theme.iconColor ?? theme.quietText ?? theme.text;
  const cardSurface = theme.cardBackground ?? theme.background;
  const customPanelSurface = theme.fields ?? cardSurface;
  const pageSurface = theme.background;
  const cardBorder = theme.cardBorder ?? theme.border ?? theme.iconColor;
  const primaryColor = theme.primary;
  const primaryTextColor = theme.primaryText ?? theme.primary;
  const selectedSurface = withAlpha(
    theme.primary,
    colorScheme === "dark" ? 0.12 : 0.14
  );
  // A saved choice whose device registration failed is a warning, not a
  // failure: the preference is stored either way.
  const showFeedback = (text, tone = "error") => {
    setFeedback(text);
    setFeedbackTone(tone);
  };

  const selectedSourceIdSet = useMemo(
    () => new Set(selectedSourceIds),
    [selectedSourceIds]
  );
  const selectedProfiles = followingProfiles.filter((profile) =>
    selectedSourceIdSet.has(profile.id)
  );
  const filteredProfiles = followingProfiles.filter((profile) =>
    matchesProfileQuery(profile, searchQuery)
  );

  const loadSettings = useCallback(async () => {
    if (!user?.id) {
      showFeedback(t("notifications.settings.signInToManage"));
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    showFeedback("");

    notificationService
      .getPostLikeNotificationSetting({ user })
      .then(setPostLikes)
      .catch((error) => {
        console.warn("Could not load the setting for likes:", error);
        setPostLikes({ enabled: true, available: false });
      });

    notificationService
      .getCheerNotificationSetting({ user })
      .then(setCheers)
      .catch((error) => {
        console.warn("Could not load the setting for cheers:", error);
        setCheers({ enabled: true, available: false });
      });

    try {
      const [nextSettings, nextFollowingProfiles] = await Promise.all([
        notificationService.getPushNotificationSettings({ user }),
        socialService.getFollowing({
          userId: user.id,
          currentUserId: user.id,
          limit: 100,
        }),
      ]);

      setSelectedMode(nextSettings.workoutStartMode);
      setSelectedSourceIds(nextSettings.selectedSourceIds ?? []);
      setFollowingProfiles(nextFollowingProfiles);
    } catch (error) {
      showFeedback(
        error instanceof Error
          ? error.message
          : t("notifications.settings.loadFailed")
      );
    } finally {
      setIsLoading(false);
    }
  }, [t, user]);

  useFocusEffect(
    useCallback(() => {
      loadSettings();
    }, [loadSettings])
  );

  const readLockScreen = useCallback(async () => {
    setLockScreenSupported(liveWorkoutService.isLockScreenCardSupported());

    const [enabled, visible] = await Promise.all([
      liveWorkoutService.getLockScreenCardEnabled(),
      liveWorkoutService.canShowLockScreenCard().catch(() => false),
    ]);

    setLockScreenEnabled(enabled);
    setLockScreenVisible(visible);
  }, []);

  // Read on every visit, and when the app comes back from the phone's own
  // settings: notifications and Live Activities can be switched there.
  useFocusEffect(
    useCallback(() => {
      readLockScreen();

      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") {
          readLockScreen();
        }
      });

      return () => subscription.remove();
    }, [readLockScreen])
  );

  // What was switched on is saved, but this phone may not be allowed to show it.
  // When the phone will not ask any more, its settings are the only way on.
  const followUpOnPhone = ({ skipped, reason, mustOpenSettings }) => {
    if (!skipped || reason === "unsupported_platform") {
      return;
    }

    showFeedback(
      t(REGISTRATION_WARNING_KEYS[reason] ?? "notifications.settings.savedRegistrationFailed"),
      "warning"
    );

    if (mustOpenSettings) {
      Linking.openSettings().catch((error) => {
        console.warn("Could not open the phone's settings:", error);
      });
    }
  };

  const toggleLockScreen = async (enabled) => {
    showFeedback("");
    setLockScreenEnabled(enabled);
    setLockScreenEnabled(await liveWorkoutService.setLockScreenCardEnabled(enabled));

    if (enabled) {
      const { granted, ...answer } = await notificationService.askForNotificationsAgain();

      followUpOnPhone({ skipped: !granted, reason: "permission_denied", ...answer });
      await readLockScreen();
    }
  };

  const togglePostLikes = async (enabled) => {
    if (!user?.id || savingPostLikes || !postLikes?.available) {
      return;
    }

    const previous = postLikes;
    setPostLikes({ ...postLikes, enabled });
    setSavingPostLikes(true);
    showFeedback("");

    try {
      setPostLikes(
        await notificationService.setPostLikeNotificationsEnabled({ user, enabled })
      );

      if (enabled) {
        followUpOnPhone(await notificationService.turnOnNotificationsHere({ user }));
      }
    } catch (error) {
      console.warn("Could not save the setting for likes:", error);
      setPostLikes(previous);
      showFeedback(t("notifications.settings.postLikesSaveFailed"));
    } finally {
      setSavingPostLikes(false);
    }
  };

  const toggleCheers = async (enabled) => {
    if (!user?.id || savingCheers || !cheers?.available) {
      return;
    }

    const previous = cheers;
    setCheers({ ...cheers, enabled });
    setSavingCheers(true);
    showFeedback("");

    try {
      setCheers(
        await notificationService.setCheerNotificationsEnabled({ user, enabled })
      );

      if (enabled) {
        followUpOnPhone(await notificationService.turnOnNotificationsHere({ user }));
      }
    } catch (error) {
      console.warn("Could not save the setting for cheers:", error);
      setCheers(previous);
      showFeedback(t("cheers.settingSaveFailed"));
    } finally {
      setSavingCheers(false);
    }
  };

  const selectMode = async (mode) => {
    if (!user?.id || savingMode) {
      return;
    }

    if (mode === selectedMode) {
      // Already the choice, and still nothing arrives here until the phone allows it.
      if (mode !== notificationService.WORKOUT_START_NOTIFICATION_MODES.NONE) {
        setSavingMode(mode);
        showFeedback("");
        followUpOnPhone(await notificationService.turnOnNotificationsHere({ user }));
        setSavingMode(null);
      }

      return;
    }

    const previousMode = selectedMode;
    setSelectedMode(mode);
    setSavingMode(mode);
    showFeedback("");

    try {
      const nextSettings =
        await notificationService.setWorkoutStartNotificationMode({
          user,
          mode,
        });

      setSelectedMode(nextSettings.workoutStartMode);
      setSelectedSourceIds(nextSettings.selectedSourceIds ?? selectedSourceIds);

      followUpOnPhone(nextSettings);
    } catch (error) {
      setSelectedMode(previousMode);
      showFeedback(
        error instanceof Error
          ? error.message
          : t("notifications.settings.saveFailed")
      );
    } finally {
      setSavingMode(null);
    }
  };

  const toggleSource = async (profile) => {
    if (!user?.id || savingSourceId) {
      return;
    }

    const wasSelected = selectedSourceIdSet.has(profile.id);
    const previousSourceIds = selectedSourceIds;
    const nextSourceIds = wasSelected
      ? selectedSourceIds.filter((sourceId) => sourceId !== profile.id)
      : [...selectedSourceIds, profile.id];

    setSelectedSourceIds(nextSourceIds);
    setSavingSourceId(profile.id);
    showFeedback("");

    try {
      const nextSettings =
        await notificationService.setWorkoutStartNotificationSources({
          user,
          sourceUserIds: nextSourceIds,
        });

      setSelectedSourceIds(nextSettings.selectedSourceIds ?? nextSourceIds);
    } catch (error) {
      setSelectedSourceIds(previousSourceIds);
      showFeedback(
        error instanceof Error
          ? error.message
          : t("notifications.settings.updateSourcesFailed")
      );
    } finally {
      setSavingSourceId(null);
    }
  };

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <ThemedHeader>
        <View style={styles.pageHeaderTitleGroup}>
          <ThemedText
            size={12}
            style={[styles.pageHeaderTitleEyebrow, { color: quietText }]}
          >
            {t("notifications.settings.eyebrow")}
          </ThemedText>
          <ThemedTitle
            type="pageTitle"
            style={styles.pageHeaderTitleMain}
            numberOfLines={1}
          >
            {t("notifications.title")}
          </ThemedTitle>
        </View>
      </ThemedHeader>

      <ThemedKeyboardProtection
        scroll
        bottomOffset={180}
        contentContainerStyle={styles.scrollContent}
        scrollViewProps={{
          style: styles.content,
          showsVerticalScrollIndicator: false,
        }}
      >
        <ThemedCard
          style={[
            styles.card,
            {
              backgroundColor: cardSurface,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.cardHeader}>
            <ThemedText style={styles.cardTitleText} setColor={titleColor}>
              {t("notifications.settings.workoutStartTitle")}
            </ThemedText>
            <ThemedText style={styles.cardBodyText} setColor={quietText}>
              {t("notifications.settings.workoutStartBody")}
            </ThemedText>
          </View>

          {isLoading ? (
            <View style={styles.loadingRow}>
              <ActivityIndicator color={primaryTextColor} />
            </View>
          ) : (
            <View style={styles.optionList}>
              {WORKOUT_START_OPTIONS.map((option) => {
                const selected = selectedMode === option.value;
                const saving = savingMode === option.value;

                return (
                  <Pressable
                    key={option.value}
                    disabled={Boolean(savingMode)}
                    onPress={() => selectMode(option.value)}
                    style={({ pressed }) => [
                      styles.optionRow,
                      selected
                        ? {
                            backgroundColor: selectedSurface,
                          }
                        : null,
                      pressed && !savingMode ? styles.pressed : null,
                    ]}
                  >
                    <View
                      style={[
                        styles.radioOuter,
                        {
                          borderColor: selected ? primaryColor : cardBorder,
                        },
                      ]}
                    >
                      {selected ? (
                        <View
                          style={[
                            styles.radioInner,
                            { backgroundColor: primaryColor },
                          ]}
                        />
                      ) : null}
                    </View>

                    <View style={styles.optionCopy}>
                      <ThemedText
                        style={styles.optionTitle}
                        setColor={selected ? primaryColor : titleColor}
                      >
                        {t(option.titleKey)}
                      </ThemedText>
                      <ThemedText style={styles.optionBody} setColor={quietText}>
                        {t(option.bodyKey)}
                      </ThemedText>
                    </View>

                    {saving ? (
                      <ActivityIndicator size="small" color={primaryTextColor} />
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          )}

          {!isLoading &&
          selectedMode ===
            notificationService.WORKOUT_START_NOTIFICATION_MODES.CUSTOM ? (
            <View
              style={[
                styles.customPanel,
                {
                  backgroundColor: customPanelSurface,
                },
              ]}
            >
              <View style={styles.selectedBlock}>
                <ThemedText style={styles.selectedLabel} setColor={quietText}>
                  {t("notifications.settings.selectedCount", {
                    count: selectedProfiles.length,
                  })}
                </ThemedText>

                {selectedProfiles.length ? (
                  <View style={styles.chipRow}>
                    {selectedProfiles.map((profile) => (
                      <Pressable
                        key={profile.id}
                        accessibilityRole="button"
                        accessibilityLabel={t("notifications.settings.removeNamed", {
                          name:
                            profile.displayName ??
                            profile.username ??
                            t("notifications.settings.personFallback"),
                        })}
                        disabled={Boolean(savingSourceId)}
                        onPress={() => toggleSource(profile)}
                        style={({ pressed }) => [
                          styles.chip,
                          {
                            backgroundColor: selectedSurface,
                            borderColor: withAlpha(theme.primary, 0.45),
                          },
                          pressed && !savingSourceId ? styles.pressed : null,
                        ]}
                      >
                        <ThemedText
                          style={styles.chipText}
                          setColor={primaryTextColor}
                          numberOfLines={1}
                        >
                          {profile.displayName ?? profile.username}
                        </ThemedText>

                        {savingSourceId === profile.id ? (
                          <ActivityIndicator
                            size="small"
                            color={primaryTextColor}
                          />
                        ) : (
                          <Cross width={12} height={12} color={primaryTextColor} />
                        )}
                      </Pressable>
                    ))}
                  </View>
                ) : (
                  <ThemedText style={styles.chipHint} setColor={quietText}>
                    {t("notifications.settings.nobodySelected")}
                  </ThemedText>
                )}
              </View>

              <View
                style={[
                styles.searchBox,
                {
                  backgroundColor: pageSurface,
                  borderColor: cardBorder,
                },
              ]}
              >
                <Search width={18} height={18} color={quietText} />
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder={t("notifications.settings.searchPlaceholder")}
                  placeholderTextColor={quietText}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[styles.searchInput, { color: titleColor }]}
                />
              </View>

              <View style={styles.peopleList}>
                {filteredProfiles.length ? (
                  filteredProfiles.map((profile) => {
                    const selected = selectedSourceIdSet.has(profile.id);
                    const saving = savingSourceId === profile.id;

                    return (
                      <Pressable
                        key={profile.id}
                        disabled={Boolean(savingSourceId)}
                        onPress={() => toggleSource(profile)}
                        style={({ pressed }) => [
                          styles.personRow,
                          {
                            borderBottomColor: cardBorder,
                          },
                          pressed && !savingSourceId ? styles.pressed : null,
                        ]}
                      >
                        <View
                          style={[
                            styles.initialsAvatar,
                            {
                              backgroundColor: theme.fields ?? cardSurface,
                              borderColor: cardBorder,
                            },
                          ]}
                        >
                          <ThemedText
                            style={styles.initialsText}
                            setColor={titleColor}
                          >
                            {getInitials(profile)}
                          </ThemedText>
                        </View>

                        <View style={styles.personCopy}>
                          <ThemedText
                            style={styles.personName}
                            setColor={titleColor}
                            numberOfLines={1}
                          >
                            {profile.displayName}
                          </ThemedText>
                          <ThemedText
                            style={styles.personUsername}
                            setColor={quietText}
                            numberOfLines={1}
                          >
                            {profile.username}
                          </ThemedText>
                        </View>

                        <View
                          style={[
                            styles.checkOuter,
                            {
                              borderColor: selected ? primaryColor : cardBorder,
                              backgroundColor: selected
                                ? primaryColor
                                : "transparent",
                            },
                          ]}
                        >
                          {saving ? (
                            <ActivityIndicator size="small" color={primaryTextColor} />
                          ) : selected ? (
                            <Checkmark
                              width={15}
                              height={15}
                              color={theme.textInverted}
                              thickness={2.2}
                            />
                          ) : null}
                        </View>
                      </Pressable>
                    );
                  })
                ) : (
                  <View style={styles.emptyPeopleState}>
                    <ThemedText
                      style={styles.emptyPeopleText}
                      setColor={quietText}
                    >
                      {t("notifications.settings.noMatches")}
                    </ThemedText>
                  </View>
                )}
              </View>
            </View>
          ) : null}
        </ThemedCard>

        <ThemedCard
          style={[
            styles.card,
            styles.cardSpacing,
            {
              backgroundColor: cardSurface,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.toggleRow}>
            <View style={styles.toggleCopy}>
              <ThemedText style={styles.cardTitleText} setColor={titleColor}>
                {t("notifications.settings.postLikesTitle")}
              </ThemedText>
              <ThemedText style={styles.cardBodyText} setColor={quietText}>
                {t("notifications.settings.postLikesBody")}
              </ThemedText>
            </View>

            <ThemedSwitch
              accessibilityLabel={t("notifications.settings.postLikesTitle")}
              value={postLikes?.enabled !== false}
              disabled={!postLikes?.available || savingPostLikes}
              onValueChange={togglePostLikes}
            />
          </View>

          {postLikes && !postLikes.available ? (
            <ThemedText style={styles.toggleNote} setColor={quietText}>
              {t("notifications.settings.postLikesUnavailable")}
            </ThemedText>
          ) : null}
        </ThemedCard>

        <ThemedCard
          style={[
            styles.card,
            styles.cardSpacing,
            {
              backgroundColor: cardSurface,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.toggleRow}>
            <View style={styles.toggleCopy}>
              <ThemedText style={styles.cardTitleText} setColor={titleColor}>
                {t("cheers.settingTitle")}
              </ThemedText>
              <ThemedText style={styles.cardBodyText} setColor={quietText}>
                {t("cheers.settingBody")}
              </ThemedText>
            </View>

            <ThemedSwitch
              accessibilityLabel={t("cheers.settingTitle")}
              value={cheers?.enabled !== false}
              disabled={!cheers?.available || savingCheers}
              onValueChange={toggleCheers}
            />
          </View>

          {cheers && !cheers.available ? (
            <ThemedText style={styles.toggleNote} setColor={quietText}>
              {t("cheers.settingUnavailable")}
            </ThemedText>
          ) : null}
        </ThemedCard>

        <ThemedCard
          style={[
            styles.card,
            styles.cardSpacing,
            {
              backgroundColor: cardSurface,
              borderColor: cardBorder,
            },
          ]}
        >
          <View style={styles.toggleRow}>
            <View style={styles.toggleCopy}>
              <ThemedText style={styles.cardTitleText} setColor={titleColor}>
                {t("notifications.settings.lockScreenTitle")}
              </ThemedText>
              <ThemedText style={styles.cardBodyText} setColor={quietText}>
                {t("notifications.settings.lockScreenBody")}
              </ThemedText>
            </View>

            <ThemedSwitch
              accessibilityLabel={t("notifications.settings.lockScreenTitle")}
              value={lockScreenEnabled === true && lockScreenVisible}
              disabled={lockScreenEnabled === null}
              onValueChange={toggleLockScreen}
            />
          </View>

          {lockScreenEnabled && !lockScreenSupported ? (
            <ThemedText style={styles.toggleNote} setColor={quietText}>
              {t("notifications.settings.lockScreenUnavailable")}
            </ThemedText>
          ) : null}
        </ThemedCard>

        {feedback ? (
          <ThemedText
            style={styles.feedbackText}
            setColor={
              feedbackTone === "warning"
                ? theme.planned ?? theme.danger
                : theme.danger
            }
          >
            {feedback}
          </ThemedText>
        ) : null}
      </ThemedKeyboardProtection>
    </ThemedView>
  );
}
