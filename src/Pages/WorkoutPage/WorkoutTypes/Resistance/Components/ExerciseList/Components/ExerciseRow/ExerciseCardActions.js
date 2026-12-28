import { TouchableOpacity, View } from "react-native";

import { useTranslation } from "@localization";
import Note from "@resources/Icons/UI-icons/Note";
import ReplayHistory from "@resources/Icons/UI-icons/ReplayHistory";

import styles from "./ExerciseCardActionsStyle";
import NoteBadge from "./NoteBadge";
import { actionButtonColors } from "./actionButtonColors";

function CardAction({ Icon, label, isOpen, onPress, theme, style, children }) {
  const { surface, ink } = actionButtonColors(theme, isOpen);

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: isOpen }}
      onPress={onPress}
      style={[styles.touch, style]}
    >
      <View
        style={[styles.button, surface]}
      >
        <Icon width={15} height={15} color={ink} />
        {children}
      </View>
    </TouchableOpacity>
  );
}

/**
 * Beside the name in the open card: the note and the history. The two
 * always look the same, so neither looks switched off beside the other. That
 * there is a note is the badge's to say, and a fuller button is an open one.
 */
export default function ExerciseCardActions({
  hasNote,
  isNoteOpen,
  isHistoryOpen,
  onNotePress,
  onHistoryPress,
  // What the badge is cut free with: the card as it looks, without see-through.
  cardColor,
  theme,
}) {
  const { t } = useTranslation();

  return (
    <View style={styles.row}>
      <CardAction
        Icon={Note}
        label={hasNote ? t("workout.note.titleWritten") : t("workout.note.title")}
        isOpen={isNoteOpen}
        onPress={onNotePress}
        theme={theme}
      >
        {hasNote ? <NoteBadge cardColor={cardColor} /> : null}
      </CardAction>
      <CardAction
        Icon={ReplayHistory}
        label={t("workout.history.title")}
        isOpen={isHistoryOpen}
        onPress={onHistoryPress}
        theme={theme}
        style={styles.nextTouch}
      />
    </View>
  );
}
