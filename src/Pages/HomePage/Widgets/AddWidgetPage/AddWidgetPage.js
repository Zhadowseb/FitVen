import { useEffect, useState } from "react";
import { Modal, Pressable, ScrollView, TouchableOpacity, View, useColorScheme } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTranslation } from "@localization";

import styles from "./AddWidgetPageStyle";
import CardGuard from "../CardHolder/CardGuard";
import { ChooseExercise } from "../CardSettings";
import { HOME_CARDS } from "../homeCards";
import useCards from "../useCards";
import { CardTextContext } from "@contexts/CardTextContext";
import { Colors } from "@resources/GlobalStyling/colors";
import ChevronLeft from "@resources/Icons/UI-icons/ChevronLeft";
import { ThemedText, ThemedView } from "@resources/ThemedComponents";
import { cardName } from "@utils/homeCardTexts";
import { hasGear, isWide } from "@utils/homeEditing";
import {
  HOME_WIDGETS,
  MAX_CARD_TEXT,
  WIDGET_GROUPS,
  boxOf,
  isOnHome,
  lookOf,
  newItem,
} from "@utils/homeWidgets";
import { bestOneRepMaxExercise } from "@utils/smallCardNumbers";

const GROUP_COLORS = {
  social: "dropSet",
  training: "muscleLegs",
  explore: "musclePull",
  you: "record",
};

/**
 * The widgets that can be put on Home, each as it looks there. The ones on Home already
 * are dimmed. `group` is the one that is open first, and `onAdd(kind, exercise)` puts it
 * there and closes this. A record is about an exercise, so that is chosen first.
 */
export default function AddWidgetPage({ visible, group, layout, home, width, onAdd, onClose }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const insets = useSafeAreaInsets();
  const [open, setOpen] = useState(group);
  // "choosing", or the exercise that was chosen, until its list has left the screen.
  const [picking, setPicking] = useState(null);
  const { cardOf, heights, away, text } = useCards(home, width);
  const numbers = home.small?.numbers ?? null;
  const best = bestOneRepMaxExercise(numbers?.exercises);
  const items = layout?.items ?? [];
  const closeList = () => setPicking(null);

  useEffect(() => {
    if (visible) {
      setOpen(group);
      setPicking(null);
    }
  }, [group, visible]);

  // A card about an exercise asks which first; Home can hold several of them.
  const add = (kind) => {
    if (HOME_WIDGETS[kind].many) {
      setPicking({ kind, exercise: null });
    } else {
      onAdd(kind, null);
    }
  };

  const renderWidget = (kind) => {
    const mine = items.find((item) => item.kind === kind);
    const isOn = !HOME_WIDGETS[kind].many && isOnHome(items, { kind });
    const item = newItem(kind, { id: `preview-${kind}`, exercise: mine?.exercise ?? best });
    const { w, h } = boxOf(item, width, text, heights);
    const Card = HOME_CARDS[kind];
    const name = cardName(kind, t);

    return (
      <View key={kind} style={styles.widget}>
        <View style={styles.row}>
          <ThemedText style={styles.name} setColor={theme.title} accessibilityRole="header">
            {name}
          </ThemedText>
          {isOn ? (
            <ThemedText style={styles.onHome} setColor={theme.quietText}>
              {`✓ ${t("smallCards.exercises.onHome")}`}
            </ThemedText>
          ) : (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={t("home.widgets.edit.addA11y", { name })}
              activeOpacity={0.85}
              hitSlop={6}
              onPress={() => add(kind)}
              style={[styles.add, { backgroundColor: theme.primary }]}
            >
              <ThemedText style={styles.addText} setColor={theme.ink}>
                {t("home.widgets.edit.add")}
              </ThemedText>
            </TouchableOpacity>
          )}
        </View>
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[styles.card, isOn && styles.dimmed, w >= width && styles.edge]}
        >
          <CardTextContext.Provider value={MAX_CARD_TEXT}>
            <View style={{ width: w, height: h }}>
              <CardGuard id={kind} width={w} height={h} resetKey={visible}>
                <Card
                  look={lookOf(item)}
                  size={item.size}
                  width={w}
                  height={h}
                  home={home}
                  editing
                  preview
                  {...cardOf(item)}
                />
              </CardGuard>
            </View>
          </CardTextContext.Provider>
          {hasGear(kind) && !isWide(w, width) ? (
            <ThemedText style={styles.about} setColor={theme.quietText}>
              {t(`home.widgets.about.${kind}`)}
            </ThemedText>
          ) : null}
        </View>
      </View>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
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
            {t("home.widgets.add")}
          </ThemedText>
        </View>

        <View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.groups}
          >
            {Object.keys(WIDGET_GROUPS).map((key) => (
              <Pressable
                key={key}
                accessibilityRole="tab"
                accessibilityState={{ selected: key === open }}
                hitSlop={6}
                onPress={() => setOpen(key)}
                style={[
                  styles.group,
                  {
                    backgroundColor: key === open ? theme[GROUP_COLORS[key]] : theme.chipBackground,
                  },
                ]}
              >
                <ThemedText
                  style={styles.groupText}
                  setColor={key === open ? theme.background : theme.text}
                >
                  {t(`home.widgets.groups.${key}`)}
                </ThemedText>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        <ScrollView
          key={open}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[styles.list, { paddingBottom: insets.bottom + 40 }]}
        >
          {visible && width > 0
            ? WIDGET_GROUPS[open].filter((kind) => !away.includes(kind)).map(renderWidget)
            : null}
        </ScrollView>
      </ThemedView>

      <ChooseExercise
        visible={picking !== null && picking.exercise === null}
        kind={picking?.kind ?? "pr"}
        numbers={numbers}
        onHome={items}
        onPick={(exercise) => setPicking((now) => now && { ...now, exercise })}
        onClose={closeList}
        onDismiss={() => {
          if (picking?.exercise) {
            onAdd(picking.kind, picking.exercise);
          }
        }}
      />
    </Modal>
  );
}
