import { useMemo, useState } from "react";
import { View, useWindowDimensions } from "react-native";

import styles from "./HomePreviewStyle";
import { AskBarView } from "./Components/AskBar/AskBar";
import GreetingHeader from "./Components/GreetingHeader/GreetingHeader";
import HomeBoard from "./Widgets/HomeBoard/HomeBoard";
import { useTranslation } from "@localization";
import { startLayout } from "@utils/homeLayout";

const nothing = () => {};
// The picture may stand where there is no navigation.
const NAVIGATION = { navigate: nothing };

/**
 * A picture of the Home somebody gets with the start layout of this name, as it is on
 * their first day: nobody followed, nothing trained, and their centre (`gymName`) when
 * they have chosen one. The real cards, drawn as wide as the phone and scaled down to
 * `width`; as high as they are, so a place that is lower scrolls or cuts it.
 *
 * It takes no taps, loads nothing and works outside the navigation. A screen reader
 * hears one sentence with what is on it.
 */
export default function HomePreview({ name, width, gymName = null, showHeader = true, style }) {
  const { t } = useTranslation();
  const { width: pageWidth } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const scale = width / pageWidth;
  const layout = useMemo(() => startLayout(pageWidth, name), [name, pageWidth]);
  const home = useMemo(
    () => ({
      isPreview: true,
      navigation: NAVIGATION,
      currentUser: { homeGym: gymName ? { id: null, name: gymName } : null },
      people: [],
      peopleFailed: false,
      centreFailed: false,
      hasSteps: true,
      lastTrained: { days: null, name: "" },
      splitGroups: [],
      splitMuscles: {},
      hasLoadedSplit: true,
      refreshKey: 0,
      tip: "edit",
      training: { people: [], cheers: {} },
    }),
    [gymName]
  );

  const cards = layout.items.map((item) => t(`home.widgets.names.${item.kind}`)).join(", ");

  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("home.widgets.preview", { cards })}
      style={[styles.window, { width, height: height * scale }, style]}
    >
      <View
        pointerEvents="none"
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        onLayout={(event) => setHeight(event.nativeEvent.layout.height)}
        style={[styles.page, { width: pageWidth, transform: [{ scale }] }]}
      >
        {showHeader ? (
          <GreetingHeader
            askBar={<AskBarView style={styles.askBar} showMic={false} navigation={NAVIGATION} />}
          />
        ) : null}
        <HomeBoard key={name} layout={layout} home={home} onAdd={nothing} />
      </View>
    </View>
  );
}
