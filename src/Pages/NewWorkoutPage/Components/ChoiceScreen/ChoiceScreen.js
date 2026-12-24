import { Pressable, View, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";

import { Colors } from "../../../../Resources/GlobalStyling/colors";
import { PageScrollView, ThemedText, ThemedView } from "../../../../Resources/ThemedComponents";
import ChevronLeft from "../../../../Resources/Icons/UI-icons/ChevronLeft";
import styles from "./ChoiceScreenStyle";

// The frame of the pages you choose a workout on: a back link named after the
// page it goes back to, the title, a line saying what to do if the page has one, and the choices.
export default function ChoiceScreen({ backLabel, title, intro, children }) {
  const navigation = useNavigation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <ThemedView safe={["top", "left", "right"]}>
      <PageScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={backLabel}
          hitSlop={8}
          onPress={() => navigation.goBack()}
          style={({ pressed }) => [styles.back, { opacity: pressed ? 0.6 : 1 }]}
        >
          <ChevronLeft width={22} height={22} color={theme.quietText} thickness={2.4} />
          <ThemedText style={styles.backLabel} setColor={theme.title}>
            {backLabel}
          </ThemedText>
        </Pressable>

        <ThemedText style={styles.title} setColor={theme.title} accessibilityRole="header">
          {title}
        </ThemedText>
        {!!intro && (
          <ThemedText style={styles.intro} setColor={theme.quietText}>
            {intro}
          </ThemedText>
        )}

        <View style={styles.choices}>{children}</View>
      </PageScrollView>
    </ThemedView>
  );
}
