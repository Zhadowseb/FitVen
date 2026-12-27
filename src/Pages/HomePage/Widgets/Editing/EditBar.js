import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./EditBarStyle";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import Checkmark from "@resources/Icons/UI-icons/Checkmark";
import Magnet from "@resources/Icons/UI-icons/Magnet";
import Plus from "@resources/Icons/UI-icons/Plus";
import { ThemedText } from "@resources/ThemedComponents";

/**
 * Along the bottom while Home is edited: what was just done, with a way to undo it, and
 * under it snapping and the way to more widgets. `note` stays after Done until its time
 * is up. On or off is said with a word, a tick and the edge, not by colour alone.
 * `lift` is what the floating bar of a workout in progress takes at the bottom.
 */
export default function EditBar({ isOn, lift = 0, note, snap, onUndo, onSnap, onAdd }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const shadow = withAlpha(theme.ink, colorScheme === "dark" ? 0.45 : 0.15);
  const above = { boxShadow: `0px 0px 0px 3px ${theme.background}, 0px 10px 26px ${shadow}` };
  const snapColor = snap ? theme.title : theme.quietText;

  return (
    <View pointerEvents="box-none" style={[styles.bar, lift > 0 && { bottom: styles.bar.bottom + lift }]}>
      {note ? (
        <View
          accessibilityLiveRegion="polite"
          style={[
            styles.note,
            above,
            { backgroundColor: theme.raisedSurface, borderColor: theme.cardBorder },
          ]}
        >
          <View style={styles.noteCopy}>
            <ThemedText style={styles.noteText} setColor={theme.title} numberOfLines={2}>
              {note.text}
            </ThemedText>
            {note.sub ? (
              <ThemedText style={styles.noteSub} setColor={theme.quietText} numberOfLines={2}>
                {note.sub}
              </ThemedText>
            ) : null}
          </View>
          <TouchableOpacity accessibilityRole="button" onPress={onUndo} style={styles.undo}>
            <ThemedText style={styles.noteText} setColor={theme.primaryText}>
              {t("home.widgets.edit.undo")}
            </ThemedText>
          </TouchableOpacity>
        </View>
      ) : null}
      {isOn ? (
        <View pointerEvents="box-none" style={styles.buttons}>
          <TouchableOpacity
            accessibilityRole="switch"
            accessibilityLabel={t("home.widgets.edit.snapping")}
            accessibilityState={{ checked: snap }}
            activeOpacity={0.85}
            onPress={onSnap}
            style={[
              styles.snap,
              above,
              {
                backgroundColor: theme.cardBackground,
                borderWidth: snap ? 2 : 1,
                borderColor: snap ? theme.mutedStrong : theme.chevron,
              },
            ]}
          >
            <Magnet width={17} height={17} color={snapColor} thickness={1.9} />
            <ThemedText style={styles.snapText} setColor={snapColor} maxFontSizeMultiplier={1.3}>
              {t("home.widgets.edit.snapping")}
            </ThemedText>
            {snap ? <Checkmark width={14} height={14} color={snapColor} thickness={2.8} /> : null}
            <ThemedText style={styles.snapText} setColor={snapColor} maxFontSizeMultiplier={1.3}>
              {t(snap ? "home.widgets.edit.on" : "home.widgets.edit.off")}
            </ThemedText>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("home.widgets.add")}
            activeOpacity={0.85}
            onPress={onAdd}
            style={[styles.add, above, { backgroundColor: theme.primary }]}
          >
            <Plus width={26} height={26} color={theme.ink} thickness={2.8} />
          </TouchableOpacity>
        </View>
      ) : null}
    </View>
  );
}
