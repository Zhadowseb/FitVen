import { useEffect, useRef, useState } from "react";
import { Pressable, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./CardSettingsStyle";
import { Colors } from "@resources/GlobalStyling/colors";
import ChevronRight from "@resources/Icons/UI-icons/ChevronRight";
import { ThemedBottomSheet, ThemedText } from "@resources/ThemedComponents";
import { HOME_WIDGETS, lookOf } from "@utils/homeWidgets";
import ChooseExercise from "./ChooseExercise";
import LookPicker from "./LookPicker";

// iOS drops a modal shown while another is still leaving, so the sheet and the
// list take turns, with a step for each on its way out.
const SHEET = "sheet";
const SHEET_LEAVING = "sheetLeaving";
const LIST = "list";
const LIST_LEAVING = "listLeaving";

const sameName = (name) => name;
const NO_CARDS = [];

/**
 * What the gear on a small card opens: its exercise and its look. Open while
 * there is an `item`. Every tap is told at once through `onChange` and there is
 * nothing to save; see docs/HOME-WIDGETS.md.
 */
export default function CardSettings({
  item = null,
  content,
  numbers,
  exerciseNameOf = sameName,
  onHome = NO_CARDS,
  onChange,
  onClose,
  onHeight,
}) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [step, setStep] = useState(SHEET);
  const id = item?.id ?? null;
  const isOpen = item !== null;
  const onHeightRef = useRef(onHeight);

  onHeightRef.current = onHeight;

  useEffect(() => setStep(SHEET), [id]);

  // Behind the exercise list nobody sees Home, so only closing counts.
  useEffect(() => {
    if (!isOpen) onHeightRef.current?.(0);
  }, [isOpen]);

  return (
    <>
      <ThemedBottomSheet
        visible={isOpen && step === SHEET}
        onClose={onClose}
        onDismiss={() => setStep((now) => (now === SHEET_LEAVING ? LIST : now))}
        onLayout={(event) => onHeight?.(event.nativeEvent.layout.height)}
        edgeToEdge
      >
        {isOpen ? (
          <View>
            <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
              {t(`smallCards.title.${item.kind}`)}
            </ThemedText>
            <ThemedText style={styles.subtitle} setColor={theme.quietText}>
              {t("smallCards.settings.onlyThisCard")}
            </ThemedText>

            {HOME_WIDGETS[item.kind].exercise ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => setStep(SHEET_LEAVING)}
                style={({ pressed }) => [
                  styles.exercise,
                  { backgroundColor: theme.background },
                  pressed ? styles.pressed : null,
                ]}
              >
                <ThemedText style={styles.exerciseLabel} setColor={theme.quietText}>
                  {t("smallCards.settings.exercise")}
                </ThemedText>
                <ThemedText style={styles.exerciseName} setColor={theme.title} numberOfLines={1}>
                  {item.exercise ? exerciseNameOf(item.exercise) : t("smallCards.chooseExercise")}
                </ThemedText>
                <ChevronRight width={18} height={18} color={theme.quietText} />
              </Pressable>
            ) : null}

            <ThemedText style={styles.heading} setColor={theme.title} accessibilityRole="header">
              {t("smallCards.settings.look")}
            </ThemedText>
            <LookPicker
              kind={item.kind}
              look={lookOf(item)}
              state={content.state}
              data={content.data}
              onPick={(look) => onChange({ look })}
            />
          </View>
        ) : null}
      </ThemedBottomSheet>

      <ChooseExercise
        visible={isOpen && step === LIST}
        kind={item?.kind}
        numbers={numbers}
        exerciseNameOf={exerciseNameOf}
        onHome={onHome}
        chosen={item?.exercise ?? null}
        isChange
        onPick={(exercise) => {
          onChange({ exercise });
          setStep(LIST_LEAVING);
        }}
        onClose={() => setStep(LIST_LEAVING)}
        onDismiss={() => setStep((now) => (now === LIST_LEAVING ? SHEET : now))}
      />
    </>
  );
}
