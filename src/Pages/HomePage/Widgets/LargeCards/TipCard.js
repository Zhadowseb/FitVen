import { Pressable, View, useColorScheme } from "react-native";
import { useTranslation } from "@localization";

import CardDrawing from "./CardDrawing";
import QuietCard from "./QuietCard";
import styles from "./TipCardStyle";
import { Colors } from "@resources/GlobalStyling/colors";
import Close from "@resources/Icons/UI-icons/Close";
import { ThemedText } from "@resources/ThemedComponents";

/**
 * One short tip. `data.tip` is its name (Utils/homeTips.js); without one the card is
 * only seen while Home is edited, and says what it is. A tap does what the tip says,
 * and the × closes the tip, not the card.
 */
export default function TipCard({ width, height, data, home, editing }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const tip = data?.tip ?? null;

  if (!tip) {
    return (
      <QuietCard
        drawing="edit"
        title={t("home.widgets.names.tip")}
        body={t("home.widgets.tips.none")}
        width={width}
        height={height}
      />
    );
  }

  const title = t(`home.widgets.tips.${tip}.title`);
  const body = t(`home.widgets.tips.${tip}.body`);

  return (
    <View
      style={[
        styles.box,
        { width, height, backgroundColor: theme.cardBackground, borderColor: theme.cardBorder },
      ]}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${title}, ${body}`}
        onPress={() => home.onOpenTip?.(tip)}
        style={({ pressed }) => [styles.tip, pressed && styles.pressed]}
      >
        <CardDrawing name={tip} />
        <View style={styles.copy}>
          <ThemedText
            style={styles.title}
            setColor={theme.title}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {title}
          </ThemedText>
          <ThemedText style={styles.body} setColor={theme.quietText} numberOfLines={2}>
            {body}
          </ThemedText>
        </View>
      </Pressable>
      {editing ? (
        <View style={styles.close} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("home.widgets.tips.close")}
          onPress={() => home.onCloseTip?.(tip)}
          style={({ pressed }) => [styles.close, pressed && styles.pressed]}
        >
          <Close width={16} height={16} color={theme.quietText} thickness={2} />
        </Pressable>
      )}
    </View>
  );
}
