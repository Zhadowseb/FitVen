import { TouchableOpacity, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import AiIcon from "@resources/Icons/UI-icons/AiIcon";
import styles from "../AskPageStyle";

// Nothing asked yet: the title, and four questions to start from. What the AI
// reads is behind "Only your data" in the header and on the consent screen. The rows
// are made from the person's own data where there is any (see askPrompts).
export default function EmptyState({ rows, onPick }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View style={styles.empty}>
      <View style={styles.emptyHead}>
        <View style={[styles.emptyIcon, { backgroundColor: theme.fields }]}>
          <AiIcon width={30} height={30} />
        </View>
        <ThemedText style={styles.emptyTitle} setColor={theme.title}>
          {t("ask.empty.title")}
        </ThemedText>
      </View>

      <View style={styles.suggestRows}>
        {rows.map((row) => (
          <TouchableOpacity
            key={row.id}
            accessibilityRole="button"
            activeOpacity={0.85}
            onPress={() => onPick(row.text)}
            style={[
              styles.suggestRow,
              { backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
            ]}
          >
            <ThemedText style={styles.suggestRowText} setColor={theme.title}>
              {row.text}
            </ThemedText>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
