import { View, useColorScheme, useWindowDimensions } from "react-native";

import { Colors } from "../../../../Resources/GlobalStyling/colors";
import ThemedText from "../../../../Resources/ThemedComponents/ThemedText";
import styles from "./WalkStyle";

// Narrower than this there is no room for a title beside Auto pause.
export const NARROW_HEADER = 360;

/**
 * The top of the walk screen. `back`, `autoPause` and `options` are its buttons;
 * `autoPause` is null once the walk is done. On a narrow phone it stands on a row of its
 * own under the title, and a long title is made smaller before it is cut.
 */
export default function WalkHeader({ eyebrow, title, back, autoPause, options }) {
  const theme = Colors[useColorScheme()] ?? Colors.light;
  const isNarrow = useWindowDimensions().width < NARROW_HEADER;
  const fit = isNarrow ? { adjustsFontSizeToFit: true, minimumFontScale: 0.6 } : null;

  return (
    <>
      <View style={styles.header}>
        {back}
        <View style={styles.headerTitleGroup}>
          <ThemedText style={styles.eyebrow} setColor={theme.quietText} numberOfLines={1} {...fit}>
            {eyebrow}
          </ThemedText>
          <ThemedText style={styles.title} setColor={theme.title} numberOfLines={1} {...fit}>
            {title}
          </ThemedText>
        </View>
        {isNarrow ? null : autoPause}
        {options}
      </View>
      {isNarrow && autoPause ? <View style={styles.autoPauseRow}>{autoPause}</View> : null}
    </>
  );
}
