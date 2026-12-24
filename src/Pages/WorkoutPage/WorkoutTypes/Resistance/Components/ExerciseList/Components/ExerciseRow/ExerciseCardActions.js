import { TouchableOpacity, View } from "react-native";

import { useTranslation } from "@localization";
import { withAlpha } from "@resources/GlobalStyling/colors";
import Note from "@resources/Icons/UI-icons/Note";
import ReplayHistory from "@resources/Icons/UI-icons/ReplayHistory";

import styles from "./ExerciseCardActionsStyle";

function CardAction({ Icon, label, isOn = false, isOpen, disabled, onPress, theme }) {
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
          isOn
            ? {
                backgroundColor: withAlpha(theme.primary, 0.14),
                borderColor: withAlpha(theme.primary, 0.45),
              }
            : {
                backgroundColor: withAlpha(theme.title, 0.05),
                borderColor: theme.cardBorder,
              },
        ]}
      >
        <Icon
          width={15}
          height={15}
          color={isOn ? theme.primaryText ?? theme.primary : theme.quietText}
        />
      </View>
    </TouchableOpacity>
  );
}

/**
 * The row under the name in the open card: the note and the history. The note
 * is coloured when there is one to read.
 */
export default function ExerciseCardActions({
  hasNote,
  isNoteOpen,
  isHistoryOpen,
  disabled = false,
  onNotePress,
  onHistoryPress,
  theme,
}) {
  const { t } = useTranslation();

  return (
    <View style={styles.row}>
      <CardAction
        Icon={Note}
        label={t("workout.note.title")}
        isOn={hasNote}
        isOpen={isNoteOpen}
        disabled={disabled}
        onPress={onNotePress}
        theme={theme}
      />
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
