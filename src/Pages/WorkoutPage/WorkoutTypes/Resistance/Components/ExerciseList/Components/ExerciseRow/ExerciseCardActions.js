import { TouchableOpacity, View } from "react-native";

import { useTranslation } from "@localization";
import { withAlpha } from "@resources/GlobalStyling/colors";
import Note from "@resources/Icons/UI-icons/Note";
import ReplayHistory from "@resources/Icons/UI-icons/ReplayHistory";

import styles from "./ExerciseCardActionsStyle";
import NoteBadge from "./NoteBadge";

function CardAction({ Icon, label, isOpen, disabled, onPress, theme, children }) {
  return (
    <TouchableOpacity
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ expanded: isOpen, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={styles.touch}
    >
      <View
        style={[
          styles.button,
          {
            backgroundColor: withAlpha(theme.title, isOpen ? 0.18 : 0.08),
            borderColor: withAlpha(theme.title, isOpen ? 0.4 : 0.14),
          },
        ]}
      >
        <Icon width={15} height={15} color={theme.title} />
        {children}
      </View>
    </TouchableOpacity>
  );
}

/**
 * The row under the name in the open card: the note and the history. The two
 * always look the same, so neither looks switched off beside the other. That
 * there is a note is the badge's to say, and a lighter button is an open one.
 */
export default function ExerciseCardActions({
  hasNote,
  isNoteOpen,
  isHistoryOpen,
  disabled = false,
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
        disabled={disabled}
        onPress={onNotePress}
        theme={theme}
      >
        {hasNote ? <NoteBadge cardColor={cardColor} /> : null}
      </CardAction>
      <CardAction
        Icon={ReplayHistory}
        label={t("workout.history.title")}
        isOpen={isHistoryOpen}
        disabled={disabled}
        onPress={onHistoryPress}
        theme={theme}
      />
    </View>
  );
}
