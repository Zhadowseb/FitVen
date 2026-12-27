import { memo, useCallback, useRef } from "react";
import {
  ActivityIndicator,
  FlatList,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { formatNumber, useTranslation } from "@localization";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import ChevronRight from "@resources/Icons/UI-icons/ChevronRight";
import ReplayHistory from "@resources/Icons/UI-icons/ReplayHistory";
import Star from "@resources/Icons/UI-icons/Star";
import { ThemedBottomSheet, ThemedText } from "@resources/ThemedComponents";
import { historyCellTone, historyLayout } from "@utils/exerciseHistoryTable";
import { isPerSide } from "@utils/weightMode";

import styles, { SHEET_PADDING } from "./ExerciseHistorySheetStyle";

// The air between the workout's progress bar and the sheet.
const GAP_UNDER_HEADER = 8;
// Until the header has been measured, which it has long before a press.
const TOP_WITHOUT_HEADER = 0.25;

function formatWeight(value) {
  return formatNumber(value, { maximumFractionDigits: 2 });
}

/** The colours a set is drawn in, from the theme so light mode works too. */
function cellColors(tone, theme) {
  const color = { record: theme.record, amrap: theme.amrap, drop: theme.dropSet }[tone];

  return color
    ? { backgroundColor: withAlpha(color, 0.1), borderColor: withAlpha(color, 0.38) }
    : { backgroundColor: withAlpha(theme.title, 0.04), borderColor: "transparent" };
}

function HistorySet({ set, width, theme }) {
  const { t } = useTranslation();

  return (
    <View style={[styles.cell, { width }, cellColors(historyCellTone(set), theme)]}>
      <ThemedText
        style={styles.cellWeight}
        setColor={theme.title}
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
      >
        {/* Pull-ups and the like: a set without a weight is its reps. */}
        {set.weight > 0 ? (
          <>
            {formatWeight(set.weight)}
            <ThemedText style={styles.cellReps} setColor={theme.quietText}>
              {` × ${set.reps}`}
            </ThemedText>
          </>
        ) : (
          t("common.reps", { count: set.reps })
        )}
      </ThemedText>
    </View>
  );
}

const HistorySession = memo(function HistorySession({ session, isNewest, layout, theme }) {
  const { t } = useTranslation();

  return (
    <View
      style={[
        styles.session,
        layout.stacked && styles.sessionStacked,
        !isNewest && [styles.sessionDivider, { borderColor: theme.cardBorder }],
      ]}
    >
      <View style={[styles.date, layout.stacked ? null : { width: layout.dateWidth }]}>
        <ThemedText
          style={styles.dateLabel}
          setColor={isNewest ? theme.primaryText ?? theme.primary : theme.title}
        >
          {session.dateLabel}
        </ThemedText>
        {/* One line whatever the font; the words are short enough in Roboto. */}
        <ThemedText
          style={styles.dateDetail}
          setColor={theme.quietText}
          accessibilityLabel={session.relativeLabelFull}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.85}
        >
          {session.relativeLabel}
        </ThemedText>
        {/* The weights are shown as they were written (4d): per side says so. */}
        {isPerSide(session.weightMode) ? (
          <ThemedText style={styles.dateDetail} setColor={theme.quietText}>
            {t("workout.weightMode.suffix")}
          </ThemedText>
        ) : null}
      </View>

      <View style={[styles.sets, layout.stacked && styles.setsStacked]}>
        {session.sets.map((set) => (
          <HistorySet key={set.setNumber} set={set} width={layout.cellWidth} theme={theme} />
        ))}
      </View>
    </View>
  );
});

function Message({ title, detail, tall, onRetry, theme }) {
  const { t } = useTranslation();
  const accent = theme.primaryText ?? theme.primary;

  return (
    <View style={[styles.message, tall && styles.messageTall]}>
      <View style={[styles.messageIcon, { backgroundColor: withAlpha(theme.primary, 0.12) }]}>
        <ReplayHistory width={22} height={22} color={accent} />
      </View>
      <View style={styles.messageText}>
        <ThemedText style={styles.messageTitle} setColor={theme.title}>
          {title}
        </ThemedText>
        {detail ? (
          <ThemedText style={styles.messageDetail} setColor={theme.quietText}>
            {detail}
          </ThemedText>
        ) : null}
        {onRetry ? (
          <TouchableOpacity accessibilityRole="button" hitSlop={10} onPress={onRetry}>
            <ThemedText style={styles.retry} setColor={accent}>
              {t("common.retry")}
            </ThemedText>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

/**
 * Every time an exercise was done, over the running workout.
 *
 * The sheet starts just under the workout's clock and is always that tall, so
 * the time, the rest and the set count stay in sight. The heading and the best
 * lift stay put; only the sessions scroll. With nothing to list it is a short
 * sheet that says so. `sheet` is what useExerciseHistorySheet returns.
 */
export default function ExerciseHistorySheet({ sheet, exerciseName, topAreaBottom }) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width, height, fontScale } = useWindowDimensions();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const opensRecordsRef = useRef(false);
  const { sessions, best, close } = sheet;
  // One object as long as the numbers are the same, or every row draws again
  // with the workout's clock.
  const listWidth = width - insets.left - insets.right - SHEET_PADDING * 2;
  const layoutRef = useRef(null);
  const layoutKey = `${listWidth}:${fontScale}`;

  if (layoutRef.current?.key !== layoutKey) {
    layoutRef.current = { key: layoutKey, value: historyLayout(listWidth, fontScale) };
  }

  const layout = layoutRef.current.value;

  const renderSession = useCallback(
    ({ item, index }) => (
      <HistorySession session={item} isNewest={index === 0} layout={layout} theme={theme} />
    ),
    [layout, theme]
  );

  // A sheet lies over every page, so it is gone before the records are pushed.
  // Pushed, so the back arrow returns to the workout.
  const openRecords = () => {
    opensRecordsRef.current = true;
    close();
  };

  const handleDismiss = () => {
    if (opensRecordsRef.current) {
      opensRecordsRef.current = false;
      navigation.push("RecordsExercisePage", { exerciseName });
    }
  };

  const message = (tall) => {
    if (sheet.hasError) {
      return (
        <Message
          title={t("workout.history.couldNotLoad")}
          onRetry={sheet.retry}
          tall={tall}
          theme={theme}
        />
      );
    }

    if (sheet.isLoading) {
      return (
        <View style={styles.footer}>
          <ActivityIndicator
            accessibilityLabel={t("workout.history.loading")}
            color={theme.quietText}
          />
        </View>
      );
    }

    // Tried but never finished is not the first time.
    return sheet.isFirstTime ? (
      <Message
        title={t("workout.history.firstTime")}
        detail={t("workout.history.firstTimeDetail")}
        tall={tall}
        theme={theme}
      />
    ) : (
      <Message title={t("workout.history.empty")} tall={tall} theme={theme} />
    );
  };

  const bestLabel = best?.dateLabel
    ? t("workout.history.best", { date: best.dateLabel })
    : t("workout.history.bestUndated");
  const bestValue = best
    ? t(
        isPerSide(best.weightMode)
          ? "workout.history.heaviestLiftPerSide"
          : "workout.history.heaviestLift",
        { weight: formatWeight(best.weight), reps: best.reps }
        // A lift that takes two lines does not leave its reps alone on one.
      ).replace(/× /, "×\u00a0")
    : null;

  return (
    <ThemedBottomSheet
      visible={sheet.visible}
      onClose={close}
      onDismiss={handleDismiss}
      closeLabel={t("workout.history.close")}
      top={sheet.isShort ? null : (topAreaBottom ?? height * TOP_WITHOUT_HEADER) + GAP_UNDER_HEADER}
      scroll={sheet.isShort}
      header={
        <>
          <ThemedText style={styles.overline} setColor={theme.quietText}>
            {t("workout.history.title")}
          </ThemedText>
          <ThemedText style={styles.title} setColor={theme.title} numberOfLines={2}>
            {exerciseName}
          </ThemedText>
        </>
      }
    >
      {sheet.isShort ? (
        message(false)
      ) : (
        <>
          <TouchableOpacity
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={[
              best ? `${bestLabel}, ${bestValue}` : null,
              t("workout.history.openRecords", { name: exerciseName }),
            ]
              .filter(Boolean)
              .join(". ")}
            onPress={openRecords}
            style={[
              styles.best,
              { backgroundColor: withAlpha(theme.record, 0.06), borderColor: theme.cardBorder },
            ]}
          >
            <Star width={20} height={20} color={theme.record} filled />
            <View style={styles.bestLift}>
              {best ? (
                <>
                  <ThemedText style={styles.bestDate} setColor={theme.record}>
                    {bestLabel}
                  </ThemedText>
                  <ThemedText style={styles.bestValue} setColor={theme.title}>
                    {bestValue}
                  </ThemedText>
                </>
              ) : null}
            </View>
            <View style={styles.bestLink}>
              <ThemedText style={styles.bestLinkText} setColor={theme.text}>
                {t("workout.history.records")}
              </ThemedText>
              <ChevronRight width={16} height={16} color={theme.text} />
            </View>
          </TouchableOpacity>

          <FlatList
            data={sessions}
            keyExtractor={(session) => String(session.id)}
            renderItem={renderSession}
            style={styles.list}
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            initialNumToRender={10}
            onEndReached={sheet.loadMore}
            onEndReachedThreshold={0.5}
            ListEmptyComponent={message(true)}
            ListFooterComponent={
              sessions.length > 0 && sheet.hasMore ? (
                <View style={styles.footer}>
                  {sheet.hasMoreError ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      hitSlop={10}
                      onPress={sheet.loadMore}
                    >
                      <ThemedText style={styles.dateDetail} setColor={theme.quietText}>
                        {`${t("workout.history.couldNotLoad")} ${t("common.retry")}`}
                      </ThemedText>
                    </TouchableOpacity>
                  ) : sheet.isLoadingMore ? (
                    <ActivityIndicator color={theme.quietText} />
                  ) : null}
                </View>
              ) : null
            }
          />
        </>
      )}
    </ThemedBottomSheet>
  );
}
