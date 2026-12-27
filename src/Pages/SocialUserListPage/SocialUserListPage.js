import { StatusBar } from "expo-status-bar";
import {
  Pressable,
  ScrollView,
  View,
  useColorScheme,
} from "react-native";
import { useCallback, useEffect, useState } from "react";
import { useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import { useTranslation } from "@localization";

import styles from "./SocialUserListPageStyle";
import { Colors } from "../../Resources/GlobalStyling/colors";
import { useAuth } from "../../Contexts/AuthContext";
import { notificationService, socialService } from "../../Services";
import {
  ThemedButton,
  ThemedCard,
  ThemedConfirmModal,
  ThemedHeader,
  ThemedStateBlock,
  ThemedText,
  ThemedTextInput,
  ThemedTitle,
  ThemedView,
  UserAvatar,
} from "../../Resources/ThemedComponents";

const SocialUserListPage = () => {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { user } = useAuth();
  const navigation = useNavigation();
  const route = useRoute();
  // Explore's search hands over what was typed there, so "see everyone" lands
  // on the same people with the follow buttons.
  const [query, setQuery] = useState(
    typeof route.params?.query === "string" ? route.params.query : ""
  );
  const [results, setResults] = useState([]);
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [refreshKey, setRefreshKey] = useState(0);
  const [busyUserId, setBusyUserId] = useState(null);
  const [unfollowTarget, setUnfollowTarget] = useState(null);
  const quietText = theme.quietText ?? theme.iconColor ?? theme.text;
  const titleColor = theme.title ?? theme.text;
  const cardSurface = theme.cardBackground ?? theme.background;
  const cardBorder = theme.cardBorder ?? theme.border ?? theme.iconColor;
  const secondaryDark = theme.secondaryDark ?? theme.secondary ?? titleColor;

  useFocusEffect(
    useCallback(() => {
      setRefreshKey((currentValue) => currentValue + 1);
    }, [])
  );

  useEffect(() => {
    if (!user?.id) {
      setIsLoading(false);
      setResults([]);
      setErrorMessage(t("social.search.signInToSearch"));
      return;
    }

    let isCancelled = false;
    const timeoutId = setTimeout(async () => {
      setIsLoading(true);
      setErrorMessage("");

      try {
        await socialService.ensureOwnProfile(user);
        const nextResults = await socialService.searchUsers({
          query,
          currentUserId: user.id,
        });

        if (!isCancelled) {
          setResults(nextResults);
        }
      } catch (error) {
        if (!isCancelled) {
          setResults([]);
          setErrorMessage(
            error instanceof Error
              ? error.message
              : t("social.search.loadFailed")
          );
        }
      } finally {
        if (!isCancelled) {
          setIsLoading(false);
        }
      }
    }, 220);

    return () => {
      isCancelled = true;
      clearTimeout(timeoutId);
    };
  }, [query, refreshKey, t, user]);

  const requestToggleFollow = (profile) => {
    if (profile?.isFollowing) {
      setUnfollowTarget(profile);
      return;
    }

    void handleToggleFollow(profile);
  };

  const confirmUnfollow = () => {
    const profile = unfollowTarget;
    setUnfollowTarget(null);

    if (profile) {
      void handleToggleFollow(profile);
    }
  };

  const handleToggleFollow = async (profile) => {
    if (!user?.id || busyUserId) {
      return;
    }

    const wasFollowing = profile.isFollowing;
    setBusyUserId(profile.id);
    setErrorMessage("");
    setResults((currentResults) =>
      currentResults.map((currentProfile) =>
        currentProfile.id === profile.id
          ? { ...currentProfile, isFollowing: !wasFollowing }
          : currentProfile
      )
    );

    try {
      if (wasFollowing) {
        await socialService.unfollowUser({
          userId: user.id,
          targetUserId: profile.id,
        });
      } else {
        await socialService.followUser({
          userId: user.id,
          targetUserId: profile.id,
        });
        // The first follow is what notifications are for. Not awaited: the
        // follow is done, whatever they answer.
        void notificationService.askForNotificationsOnce();
      }
    } catch (error) {
      setResults((currentResults) =>
        currentResults.map((currentProfile) =>
          currentProfile.id === profile.id
            ? { ...currentProfile, isFollowing: wasFollowing }
            : currentProfile
        )
      );
      setErrorMessage(
        error instanceof Error
          ? error.message
          : t("social.errors.updateFollowFailed")
      );
    } finally {
      setBusyUserId(null);
    }
  };

  const trimmedQuery = query.trim();
  const isSearching =
    trimmedQuery.length >= socialService.USER_SEARCH_MIN_LENGTH;
  // Three answers now. The list used to open on every user in the app, which is
  // what the search function was tightened to stop; below the minimum there is
  // nothing to show and the screen has to say why rather than look broken.
  const emptyStateTitle = isSearching
    ? t("social.search.noMatch", { query: trimmedQuery })
    : t("social.search.emptyTitle");
  const emptyStateBody = isSearching
    ? t("social.search.noMatchBody")
    : t("social.search.emptyBody", {
        count: socialService.USER_SEARCH_MIN_LENGTH,
      });

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <ThemedHeader>
        <View style={styles.pageHeaderTitleGroup}>
          <ThemedText
            size={12}
            style={[
              styles.pageHeaderTitleEyebrow,
              { color: quietText },
            ]}
          >
            {t("social.discover")}
          </ThemedText>

          <ThemedTitle
            type="pageTitle"
            style={styles.pageHeaderTitleMain}
            numberOfLines={1}
          >
            {t("social.findFriends")}
          </ThemedTitle>
        </View>
      </ThemedHeader>

      <ScrollView
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.searchSection}>
          <ThemedTextInput
            value={query}
            onChangeText={setQuery}
            placeholder={t("social.search.placeholder")}
            autoCapitalize="none"
            autoCorrect={false}
            style={styles.searchInputWrapper}
          />
        </View>

        {errorMessage ? (
          <ThemedCard
            style={[
              styles.noticeCard,
              {
                backgroundColor: cardSurface,
                borderColor: theme.danger ?? cardBorder,
              },
            ]}
          >
            <ThemedText style={styles.noticeTitle} setColor={titleColor}>
              {t("social.search.unavailable")}
            </ThemedText>
            <ThemedText style={styles.noticeBody} setColor={quietText}>
              {errorMessage}
            </ThemedText>
          </ThemedCard>
        ) : null}

        {isLoading ? (
          <ThemedStateBlock
            style={styles.loadingState}
            message={t("social.search.loadingPeople")}
          />
        ) : results.length > 0 ? (
          <View style={styles.resultsList}>
            {results.map((profile) => (
              <View
                key={profile.id}
                style={[
                  styles.resultRow,
                  {
                    borderColor: cardBorder,
                  },
                ]}
              >
                {/* The picture and the name open their profile; the button
                    beside them still follows. */}
                <Pressable
                  onPress={() =>
                    navigation.navigate("PublicProfilePage", { userId: profile.id })
                  }
                  accessibilityRole="button"
                  accessibilityHint={t("publicProfile.opensProfile")}
                  style={({ pressed }) => [
                    styles.resultPerson,
                    pressed ? styles.resultPersonPressed : null,
                  ]}
                >
                  <UserAvatar
                    uri={profile.avatarUrl}
                    size={48}
                    iconSize={24}
                    iconColor={theme.primary ?? titleColor}
                    backgroundColor={
                      theme.fields ?? theme.uiBackground ?? theme.background
                    }
                    borderColor={cardBorder}
                    borderWidth={1}
                  />

                  <View style={styles.resultCopy}>
                    <ThemedText
                      style={styles.resultDisplayName}
                      setColor={titleColor}
                    >
                      {profile.displayName}
                    </ThemedText>
                    <ThemedText
                      style={styles.resultUsername}
                      setColor={secondaryDark}
                    >
                      {profile.username}
                    </ThemedText>
                  </View>
                </Pressable>

                <ThemedButton
                  title={
                    busyUserId === profile.id
                      ? t("social.saving")
                      : profile.isFollowing
                        ? t("social.followingCheck")
                        : t("social.follow")
                  }
                  onPress={() => requestToggleFollow(profile)}
                  width={112}
                  height={36}
                  textSize={13}
                  variant={profile.isFollowing ? "secondary" : "primary"}
                  disabled={busyUserId === profile.id}
                  style={styles.followButton}
                />
              </View>
            ))}
          </View>
        ) : (
          <ThemedCard
            style={[
              styles.emptyStateCard,
              {
                backgroundColor: cardSurface,
                borderColor: cardBorder,
              },
            ]}
          >
            <ThemedText style={styles.emptyStateTitle} setColor={titleColor}>
              {emptyStateTitle}
            </ThemedText>
            <ThemedText style={styles.emptyStateBody} setColor={quietText}>
              {emptyStateBody}
            </ThemedText>
          </ThemedCard>
        )}
      </ScrollView>

      <ThemedConfirmModal
        visible={Boolean(unfollowTarget)}
        title={t("social.unfollowConfirm.title")}
        message={t("social.unfollowConfirm.message", {
          name:
            unfollowTarget?.displayName ??
            unfollowTarget?.username ??
            t("social.thisPersonSubject"),
        })}
        confirmLabel={t("social.unfollowConfirm.confirm")}
        cancelLabel={t("social.unfollowConfirm.cancel")}
        tone="danger"
        isWorking={Boolean(busyUserId)}
        onConfirm={confirmUnfollow}
        onClose={() => setUnfollowTarget(null)}
      />

      <StatusBar style={colorScheme === "dark" ? "light" : "dark"} />
    </ThemedView>
  );
};

export default SocialUserListPage;
