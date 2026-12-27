import { StatusBar } from "expo-status-bar";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import Animated from "react-native-reanimated";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  BackHandler,
  RefreshControl,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { NavigationContext, useFocusEffect, useNavigation, useRoute } from "@react-navigation/native";
import { useTranslation } from "@localization";

import styles from "./HomePageStyle";
import useHomeData from "./useHomeData";
import useHomeEditing from "./useHomeEditing";
import useHomeTip from "./useHomeTip";
import useSmallCards from "./useSmallCards";
import useStartSplitWorkout from "./useStartSplitWorkout";
import AskBar from "./Components/AskBar/AskBar";
import BackgroundPostBar from "./Components/BackgroundPostBar/BackgroundPostBar";
import GreetingHeader from "./Components/GreetingHeader/GreetingHeader";
import AddWidgetPage from "./Widgets/AddWidgetPage/AddWidgetPage";
import { CardSettings } from "./Widgets/CardSettings";
import EditBar from "./Widgets/Editing/EditBar";
import EditHeader from "./Widgets/Editing/EditHeader";
import useCardDrag from "./Widgets/Editing/useCardDrag";
import HomeBoard from "./Widgets/HomeBoard/HomeBoard";
import { useAuth } from "@contexts/AuthContext";
import { useRoomForWorkoutBar, useWorkoutBarInset } from "@contexts/WorkoutBarInsetContext";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText, ThemedView } from "@resources/ThemedComponents";
import ChangeGymSheet from "@resources/Components/ChangeGymSheet/ChangeGymSheet";
import { homeLayoutService } from "@services";
import { BAR_HEIGHT, HEADER_HEIGHT, scrollToCard } from "@utils/homeEditing";
import { cardWithLooks } from "@utils/homeTips";
import { smallCardContent } from "@utils/smallCardNumbers";

const NUMBER_KINDS = ["pr", "orm", "streak", "total"];
const LOADING = { state: "loading", data: null };
// A moment for the page to get its new height before it scrolls.
const SETTLE_MS = 60;

/**
 * Home, made of the cards the person has put there (docs/HOME-WIDGETS.md). Fixed at
 * the top: Ask FitVen, the bell and the profile, a post on its way, and what could
 * not be loaded. Everything under it is the layout's.
 * Editing it is useHomeEditing.
 */
export default function WidgetHome() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const navigation = useNavigation();
  // The settings ask for Home to be edited (EditHomeTile).
  const isAskedToEdit = Boolean(useRoute().params?.edit);
  const { width, height: windowHeight } = useWindowDimensions();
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

  // What the bar and the buttons need to know without drawing the page again.
  const boardRef = useRef(null);
  const layoutRef = useRef(null);
  const isEditingRef = useRef(false);
  const wasEdited = useRef(false);
  const drag = useCardDrag();
  // What the floating bar of a workout in progress covers of the page.
  const workoutBar = useWorkoutBarInset();
  const { scrollRef } = drag;
  // `height` is what is seen of the page, `top` where the cards begin on it, and `covered`
  // what a sheet hides of the bottom. Where it is scrolled to is drag.v.scrollY.
  const page = useRef({ height: 0, top: 0, covered: 0 }).current;
  const [sheetHeight, setSheetHeight] = useState(0);
  const [isPlaced, setIsPlaced] = useState(false);
  const handlePlaced = useCallback(() => setIsPlaced(true), []);
  // The group the page that adds widgets opens on, or null while it is closed.
  const [adding, setAdding] = useState(null);
  const { tip, choose: chooseTip, finish: finishTip, restart: restartTips } = useHomeTip({
    userId,
    layoutRef,
    isBusy: isEditingRef,
  });

  layoutRef.current = layout;

  const scroll = useMemo(() => {
    // The row at the top lies over the page, so the cards are seen from under it.
    const seen = () => drag.v.scrollY.value + HEADER_HEIGHT - page.top;
    const to = (y) =>
      setTimeout(
        () =>
          scrollRef.current?.scrollTo({
            y: Math.max(0, y - HEADER_HEIGHT + page.top),
            animated: true,
          }),
        SETTLE_MS
      );

    return {
      follow: (howFar) => {
        const by = howFar(seen());

        if (by !== 0) {
          to(seen() + by);
        }
      },
      show: (rect) => {
        const y = scrollToCard(rect, {
          scrollY: seen(),
          height: page.height - HEADER_HEIGHT,
          covered: Math.max(BAR_HEIGHT + drag.v.lift.value, page.covered),
        });

        if (y !== null) {
          to(y);
        }
      },
    };
  }, [drag, page, scrollRef]);

  const editing = useHomeEditing({
    boardRef,
    drag,
    scroll,
    keep: (next, isDone) => {
      setKept({ userId, layout: next });

      if (!isDone) {
        return;
      }

      homeLayoutService.saveHomeLayout(next, { userId });
      wasEdited.current = true;
    },
    onAdded: (kind) => {
      if (kind === "tip") {
        wasEdited.current = false;
        restartTips();
      }
    },
    // The first tip has been followed.
    onEnd: () => {
      if (wasEdited.current) {
        wasEdited.current = false;
        finishTip("edit");
      }
    },
  });
  const { end, start: startEditing, isOn: isEditing, settingsOf, whenIdle } = editing;

  isEditingRef.current = isEditing;

  const chosen = layout?.items.find((item) => item.id === settingsOf) ?? null;
  const has = (kinds) => Boolean(layout?.items.some((item) => kinds.includes(item.kind)));
  const small = useSmallCards({
    userId,
    needsNumbers: adding !== null || has(NUMBER_KINDS),
    needsFollowers: adding !== null || has(["followers"]),
    refreshKey: data.refreshKey,
  });

  // Another tab, or another screen on top: it is over, as with Done.
  useFocusEffect(useCallback(() => end, [end]));

  // What takes the settings' request off again, for as long as there is one. A ref: only
  // leaving Home may run it, not a new `navigation`.
  const forgetRef = useRef(null);

  forgetRef.current = isAskedToEdit ? () => navigation.setParams({ edit: undefined }) : null;

  // Left again before the cards were there: the next visit is an ordinary one.
  useFocusEffect(useCallback(() => () => forgetRef.current?.(), []));

  useEffect(() => {
    if (!isAskedToEdit || !isPlaced || !hasLayout || !boardRef.current) {
      return;
    }

    // Once, or it would begin again the next time Home is drawn from the start.
    forgetRef.current?.();
    drag.v.scrollY.value = 0;
    scrollRef.current?.scrollTo({ y: 0, animated: false });

    // Without a card there is nothing to mark, and the box that adds one is all there is.
    if (boardRef.current.rects.length > 0) {
      startEditing(null, { stay: true });
    }
  }, [drag, hasLayout, isAskedToEdit, isPlaced, scrollRef, startEditing]);

  useEffect(() => {
    drag.v.lift.value = workoutBar;
  }, [drag, workoutBar]);

  useEffect(() => {
    drag.setActive(isEditing);

    if (!isEditing) {
      return undefined;
    }

    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      end();
      return true;
    });
    // A phone may keep a finger's touch when a call or another app comes in front.
    const away = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        drag.stop();
      }
    });

    return () => {
      subscription.remove();
      away.remove();
    };
  }, [drag, end, isEditing]);

  // A button on a card is let go of after the hold that started the editing.
  const calmNavigation = useMemo(
    () => ({
      ...navigation,
      navigate: whenIdle((...where) => navigation.navigate(...where)),
      push: whenIdle((...where) => navigation.push?.(...where)),
    }),
    [navigation, whenIdle]
  );
  const home = {
    ...data,
    small,
    tip,
    navigation: calmNavigation,
    whenIdle,
    isStarting,
    start: whenIdle(start),
    onCheer: whenIdle(data.onCheer),
    onChooseCentre: whenIdle(() => setIsChoosingCentre(true)),
    // A card without its exercise, tapped: where it is chosen.
    onChooseExercise: whenIdle(editing.openSettings),
    onCloseTip: whenIdle((name) => {
      editing.settle();
      finishTip(name);
    }),
    onOpenTip: whenIdle((name) => {
      if (name === "edit") {
        editing.start();
      } else if (name === "look") {
        editing.start(cardWithLooks(layout.items)?.id);
      } else {
        setAdding(name === "record" ? "you" : "training");
      }
    }),
  };

  // PageScrollView's own room, on a scroller the drag can move.
  const room = useRoomForWorkoutBar(
    useMemo(
      () => [
        styles.contentContainer,
        styles.fill,
        isEditing && { paddingBottom: 28 + Math.max(BAR_HEIGHT, sheetHeight) },
      ],
      [isEditing, sheetHeight]
    )
  );

  const showOverSheet = (covered) => {
    // From the bottom of the screen; the page ends above the menu.
    page.covered = covered === 0 ? 0 : covered - Math.max(0, windowHeight - page.bottom);
    setSheetHeight(Math.max(0, page.covered));

    const rect = covered > 0 && boardRef.current?.rects.find((one) => one.id === settingsOf);

    if (rect) {
      scroll.show(rect);
    }
  };

  useEffect(() => {
    if (hasLayout) {
      return undefined;
    }

    let active = true;

    homeLayoutService
      .loadHomeLayout({ userId, width })
      // The tip first, so the page is drawn once.
      .then((loaded) => chooseTip(loaded).catch(() => {}).then(() => loaded))
      .then((loaded) => {
        if (active) {
          setKept({ userId, layout: loaded });
        }
      });

    return () => {
      active = false;
    };
  }, [chooseTip, hasLayout, userId, width]);

  return (
    <ThemedView safe={["top", "left", "right"]} style={styles.container}>
      <View
        style={styles.content}
        onLayout={({ nativeEvent }) => {
          page.height = nativeEvent.layout.height;
          drag.v.height.value = nativeEvent.layout.height;
          page.bottom = nativeEvent.layout.y + nativeEvent.layout.height;
        }}
      >
        {/* Around the cards only: nothing else in the app is under these gestures. */}
        <GestureHandlerRootView style={styles.content}>
          <Animated.ScrollView
            ref={scrollRef}
            style={styles.content}
            contentContainerStyle={room}
            onScroll={drag.onScroll}
            onContentSizeChange={(_width, height) => {
              drag.v.content.value = height;
            }}
            scrollEventThrottle={16}
            showsVerticalScrollIndicator={false}
            refreshControl={
              <RefreshControl
                enabled={!isEditing}
                refreshing={data.isRefreshing}
                onRefresh={data.refresh}
                tintColor={theme.primary}
                colors={[theme.primary]}
                progressBackgroundColor={theme.cardBackground}
              />
            }
          >
            {/* Keeps its place under the row that says Home is being edited. */}
            <View
              pointerEvents={isEditing ? "none" : "auto"}
              accessibilityElementsHidden={isEditing}
              importantForAccessibility={isEditing ? "no-hide-descendants" : "auto"}
              style={isEditing && styles.away}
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
            </View>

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

            <View
              onLayout={({ nativeEvent }) => {
                page.top = nativeEvent.layout.y;
                drag.v.top.value = nativeEvent.layout.y;
              }}
              style={styles.fill}
            >
              <NavigationContext.Provider value={calmNavigation}>
                <HomeBoard
                  layout={layout}
                  home={home}
                  editing={editing}
                  drag={drag}
                  boardRef={boardRef}
                  onPlaced={handlePlaced}
                  onAdd={() => setAdding("social")}
                />
              </NavigationContext.Provider>
            </View>
          </Animated.ScrollView>
        </GestureHandlerRootView>

        {isEditing ? <EditHeader onDone={end} /> : null}
        <EditBar
          isOn={isEditing}
          lift={workoutBar}
          note={editing.note}
          snap={layout?.snap !== false}
          onUndo={editing.undo}
          onSnap={editing.snap}
          onAdd={() => setAdding("social")}
        />
      </View>

      <AddWidgetPage
        visible={adding !== null}
        group={adding ?? "social"}
        layout={layout}
        home={home}
        width={width}
        onClose={() => setAdding(null)}
        onAdd={(kind, exercise) => {
          setAdding(null);
          editing.add(kind, exercise);
        }}
      />

      <CardSettings
        item={chosen}
        content={
          !chosen
            ? LOADING
            : chosen.kind === "followers"
              ? small.followers ?? LOADING
              : smallCardContent(chosen, small.numbers)
        }
        numbers={small.numbers}
        onHome={layout?.items}
        onChange={(what) => editing.change(chosen.id, what)}
        onClose={editing.closeSettings}
        onHeight={showOverSheet}
      />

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
