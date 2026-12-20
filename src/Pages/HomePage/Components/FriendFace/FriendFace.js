import { View, useColorScheme } from "react-native";

import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import UserAvatar from "@resources/ThemedComponents/UserAvatar";
import { initialsOf } from "@utils/homeSections";
import styles from "./FriendFaceStyle";

/**
 * A friend's face on Home: the picture, or their initials when there is
 * none. `ring="recent"` draws the accent ring the friends row uses for
 * somebody who trained today or yesterday, `ring="quiet"` the grey one.
 */
export default function FriendFace({ person, size = 56, ring = null }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const name = person?.displayName || person?.username || "";
  const ringColor =
    ring === "recent" ? theme.primary : ring === "quiet" ? withAlpha(theme.title, 0.16) : null;
  const face = person?.avatarUrl ? (
    <UserAvatar uri={person.avatarUrl} size={size} />
  ) : (
    <View
      style={[
        styles.initials,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: withAlpha(theme.title, colorScheme === "light" ? 0.08 : 0.12),
        },
      ]}
    >
      <ThemedText
        style={[styles.initialsText, { fontSize: Math.round(size * 0.3) }]}
        setColor={theme.title}
        numberOfLines={1}
      >
        {initialsOf(name)}
      </ThemedText>
    </View>
  );

  if (!ringColor) {
    return face;
  }

  // The ring sits a background-coloured gap away from the face.
  return (
    <View
      style={[
        styles.ring,
        { borderColor: ringColor, borderRadius: size / 2 + 5, padding: 2.5 },
      ]}
    >
      {face}
    </View>
  );
}
