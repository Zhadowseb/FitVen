import { View } from "react-native";

import styles, { PICTURE_HEIGHT } from "./ThemePictureStyle";
import { Colors } from "@resources/GlobalStyling/colors";

const LINE = "rgba(134, 142, 156, 0.5)";

function Page({ palette, width }) {
  return (
    <View style={[styles.page, { width, backgroundColor: palette.background }]}>
      <View style={[styles.heading, { backgroundColor: palette.title }]} />
      {[true, false].map((isDone) => (
        <View key={String(isDone)} style={[styles.row, { backgroundColor: palette.cardBackground }]}>
          <View style={[styles.line, { backgroundColor: LINE }]} />
          <View
            style={[
              styles.dot,
              isDone
                ? { backgroundColor: palette.secondary, borderColor: palette.secondary }
                : { borderColor: palette.primary },
            ]}
          />
        </View>
      ))}
      <View style={[styles.button, { backgroundColor: palette.primary }]} />
    </View>
  );
}

/** A small page of the app in light, in dark, or half of each for "auto". */
export default function ThemePicture({ mode, width }) {
  if (mode !== "auto") {
    return <Page palette={Colors[mode]} width={width} />;
  }

  return (
    <View style={{ width, height: PICTURE_HEIGHT }}>
      <Page palette={Colors.light} width={width} />
      <View style={[styles.half, { width: width / 2 }]}>
        <View style={{ marginLeft: -width / 2 }}>
          <Page palette={Colors.dark} width={width} />
        </View>
      </View>
    </View>
  );
}
