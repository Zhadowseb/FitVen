import { View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import styles from "./CardGuardStyle";
import ErrorGuard from "@resources/Components/ErrorGuard";
import { Colors } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";

/** The quiet card in place of one that cannot be shown. */
export function FailedCard({ width, height }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View
      style={[
        styles.card,
        { width, height, backgroundColor: theme.cardBackground, borderColor: theme.border },
      ]}
    >
      <ThemedText style={styles.text} setColor={theme.mutedStrong} numberOfLines={3}>
        {t("home.widgets.cardFailed")}
      </ThemedText>
    </View>
  );
}

/**
 * Around every card on Home. A card that fails leaves a quiet one of its own size
 * in its place, so nothing else moves and it can still be lifted and removed. It
 * is tried again when `resetKey` changes.
 */
export default function CardGuard({ id, width, height, resetKey, children }) {
  return (
    <ErrorGuard
      resetKey={resetKey}
      fallback={<FailedCard width={width} height={height} />}
      onError={(error) => console.error(`Home: the card ${id} could not be drawn:`, error)}
    >
      {children}
    </ErrorGuard>
  );
}
