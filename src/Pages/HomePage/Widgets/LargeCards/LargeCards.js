import { useMemo } from "react";
import { View, useColorScheme } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useTranslation } from "@localization";

import styles, { FRIEND_PLACEHOLDERS } from "./LargeCardsStyle";
import { FailedCard } from "../CardHolder/CardGuard";
import ExploreCarousel from "../../Components/ExploreCarousel/ExploreCarousel";
import FriendsRow from "../../Components/FriendsRow/FriendsRow";
import HomeSectionHeader from "../../Components/HomeSectionHeader/HomeSectionHeader";
import HomeSkeleton from "../../Components/HomeSkeleton/HomeSkeleton";
import StepsCard from "../../Components/StepsCard/StepsCard";
import SplitCard from "../../../ExerciseLibraryPage/Components/SplitCard/SplitCard";
import SplitFan from "@resources/Components/SplitFan/SplitFan";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { pickFriendsRow } from "@utils/homeSections";

// The parts of Home that are cards here were drawn with the page's margins on
// them. Each wrapper takes them off, so a card fills its own place and no more.
// All of them get { width, height, home }: `home` is useHomeData() and the start.

function FriendsPlaceholder() {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <View>
      <HomeSectionHeader title={t("home.sections.friends")} />
      <View style={styles.faces}>
        {FRIEND_PLACEHOLDERS.map((key) => (
          <View key={key} style={[styles.face, { backgroundColor: withAlpha(theme.title, 0.07) }]} />
        ))}
      </View>
    </View>
  );
}

export function FriendsWidget({ width, height, home }) {
  const navigation = useNavigation();
  const { people, peopleFailed } = home;
  const rows = useMemo(() => pickFriendsRow(people ?? []), [people]);

  // Not the invitation to find friends: that would tell somebody with twenty
  // friends that they have none.
  if (peopleFailed) {
    return <FailedCard width={width} height={height} />;
  }

  return (
    <View style={styles.sectionBleed}>
      {people === null ? (
        <FriendsPlaceholder />
      ) : (
        <FriendsRow
          rows={rows}
          onSeeAll={() => navigation.navigate("SocialPage", { open: "following" })}
          onOpenPerson={(person) => navigation.navigate("PublicProfilePage", { userId: person.id })}
          onFindFriends={() => navigation.navigate("SocialUserListPage")}
        />
      )}
    </View>
  );
}

export function QuickWidget({ height, home }) {
  const navigation = useNavigation();
  const { hasLoadedSplit, splitGroups, splitMuscles, isStarting, start } = home;
  const cards = useMemo(
    () =>
      splitGroups.map((group, index) => ({
        key: `split:${group.entry ?? group.name}:${index}`,
        group,
        muscles: splitMuscles[group.lastWorkoutId] ?? null,
      })),
    [splitGroups, splitMuscles]
  );

  if (hasLoadedSplit && cards.length === 0) {
    // Train's own box, where the split is chosen.
    return (
      <View style={[styles.noSplit, { height }]}>
        <SplitCard split={null} onEdit={() => navigation.navigate("ExerciseLibraryPage")} />
      </View>
    );
  }

  return (
    <View style={styles.fan}>
      {hasLoadedSplit ? (
        <SplitFan
          cards={cards}
          startIndex={Math.max(
            0,
            splitGroups.findIndex((group) => group.isUpNext)
          )}
          isStarting={isStarting}
          onStart={start}
        />
      ) : (
        <HomeSkeleton />
      )}
    </View>
  );
}

export function ExploreWidget({ home }) {
  return (
    <View style={styles.explore}>
      <ExploreCarousel
        refreshKey={home.refreshKey}
        people={home.people ?? []}
        showHomeGym={!home.hasCentreCard}
      />
    </View>
  );
}

export function StepsWidget({ home }) {
  return (
    <View style={styles.steps}>
      <StepsCard refreshKey={home.refreshKey} />
    </View>
  );
}
