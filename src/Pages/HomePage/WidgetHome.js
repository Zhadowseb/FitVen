import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  RefreshControl,
  ScrollView,
  TouchableOpacity,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "@localization";

import styles from "./HomePageStyle";
import useHomeData from "./useHomeData";
import useStartSplitWorkout from "./useStartSplitWorkout";
import AskBar from "./Components/AskBar/AskBar";
import BackgroundPostBar from "./Components/BackgroundPostBar/BackgroundPostBar";
import GreetingHeader from "./Components/GreetingHeader/GreetingHeader";
import HomeBoard from "./Widgets/HomeBoard/HomeBoard";
import { useAuth } from "@contexts/AuthContext";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText, ThemedView } from "@resources/ThemedComponents";
import ChangeGymSheet from "@resources/Components/ChangeGymSheet/ChangeGymSheet";
import { homeLayoutService } from "@services";

/**
 * Home, made of the cards the person has put there (docs/HOME-WIDGETS.md). Fixed at
 * the top: Ask FitVen, the bell and the profile, a post on its way, and what could
 * not be loaded. Everything under it is the layout's.
 */
export default function WidgetHome() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const data = useHomeData();
  const { isStarting, start } = useStartSplitWorkout();
  const [kept, setKept] = useState(null);
  const [isChoosingCentre, setIsChoosingCentre] = useState(false);
  // Another account's cards are never shown while this one's are read.
  const layout = kept?.userId === userId ? kept.layout : null;
  const hasLayout = layout !== null;
  const { currentUser, error } = data;

  useEffect(() => {
    if (hasLayout) {
      return undefined;
    }

    let active = true;

    homeLayoutService.loadHomeLayout({ userId, width }).then((loaded) => {
      if (active) {
        setKept({ userId, layout: loaded });
      }
    });

    return () => {
      active = false;
    };
  }, [hasLayout, userId, width]);

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <ScrollView
        style={styles.content}
        contentContainerStyle={[styles.contentContainer, styles.fill]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={data.isRefreshing}
            onRefresh={data.refresh}
            tintColor={theme.primary}
            colors={[theme.primary]}
            progressBackgroundColor={theme.cardBackground}
          />
        }
      >
        <GreetingHeader
          unreadNotificationCount={data.unreadNotificationCount}
          onOpenNotifications={() =>
            navigation.navigate("NotificationHistoryPage", {
              markNotificationsRead: true,
              notificationHistoryOpenId: Date.now(),
            })
          }
          onOpenProfile={() => navigation.navigate("ProfilePage")}
          displayName={
            currentUser?.displayName ??
            user?.user_metadata?.display_name ??
            user?.email?.split("@")[0] ??
            null
          }
          avatarUrl={currentUser?.avatarUrl ?? null}
          askBar={data.askEnabled ? <AskBar style={styles.askBar} showMic={false} /> : null}
        />

        <BackgroundPostBar />

        {error ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`${error} ${t("home.retry")}`}
            activeOpacity={0.85}
            onPress={data.retry}
            style={[
              styles.errorBanner,
              {
                backgroundColor: withAlpha(theme.danger, 0.12),
                borderColor: withAlpha(theme.danger, 0.4),
              },
            ]}
          >
            <ThemedText style={styles.errorText} setColor={theme.danger}>
              {error}
            </ThemedText>
            <ThemedText style={styles.errorRetry} setColor={theme.danger}>
              {t("home.retry")}
            </ThemedText>
          </TouchableOpacity>
        ) : null}

        <HomeBoard
          layout={layout}
          home={{
            ...data,
            navigation,
            isStarting,
            start,
            onChooseCentre: () => setIsChoosingCentre(true),
          }}
        />
      </ScrollView>

      <ChangeGymSheet
        visible={isChoosingCentre}
        onClose={() => setIsChoosingCentre(false)}
        currentHomeGymId={currentUser?.homeGymId ?? null}
        isAutomatic={false}
        onChanged={data.reloadCircle}
      />

      <StatusBar style="auto" />
    </ThemedView>
  );
}
