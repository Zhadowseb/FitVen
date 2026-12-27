import { ScrollView, TouchableOpacity, View, useColorScheme } from "react-native";
import { Circle, Path } from "react-native-svg";
import { useTranslation } from "@localization";

import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import { ThemedText } from "@resources/ThemedComponents";
import PassThroughSvg from "@resources/Components/PassThroughSvg";
import { FRIENDS_ROW_SIZE } from "@utils/homeSections";
import FriendFace from "../FriendFace/FriendFace";
import HomeSectionHeader from "../HomeSectionHeader/HomeSectionHeader";
import styles from "./FriendsRowStyle";

const FACE_SIZE = 56;
const NOBODY = [0, 1, 2, 3];

function whenLabel(days, t) {
  if (days === null || days === undefined) {
    return "";
  }

  if (days === 0) {
    return t("time.today");
  }

  if (days === 1) {
    return t("time.yesterday");
  }

  return t("home.sections.days", { count: days });
}

/**
 * The friends row: faces and when each last trained, whoever trained last
 * first. Four fit across; with more, the row scrolls sideways - the fifth
 * face peeks in at the edge to say so - and ends in a way to find more.
 * Fewer than four, and the empty places become that way; nobody at all, and
 * the places are empty, with one line on what they are for.
 *
 * `rows` is pickFriendsRow(): [{ person, days, recent, training }]. Somebody
 * training now has a dot on the face, and says so under it.
 */
export default function FriendsRow({ rows, onSeeAll, onOpenPerson, onFindFriends }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const missing = FRIENDS_ROW_SIZE - rows.length;

  const renderFriend = ({ person, days, recent, training }, style) => {
    const name = person.displayName || person.username || "";
    const when = training ? t("home.sections.now") : whenLabel(days, t);

    return (
      <TouchableOpacity
        key={person.id}
        accessibilityRole="button"
        accessibilityLabel={t("home.sections.openFriend", { name, when })}
        activeOpacity={0.85}
        onPress={() => onOpenPerson?.(person)}
        style={style}
      >
        <View>
          <FriendFace person={person} size={FACE_SIZE} ring={recent ? "recent" : "quiet"} />
          {training ? (
            <View
              style={[
                styles.nowDot,
                { backgroundColor: theme.primary, borderColor: theme.background },
              ]}
            />
          ) : null}
        </View>
        <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
          {name.split(/\s+/)[0]}
        </ThemedText>
        <ThemedText
          style={styles.when}
          setColor={training ? theme.primaryText : theme.quietText}
          numberOfLines={1}
          adjustsFontSizeToFit={training}
          minimumFontScale={0.8}
        >
          {when}
        </ThemedText>
      </TouchableOpacity>
    );
  };
  const renderFollowMore = (style) => (
    <TouchableOpacity
      key="follow-more"
      accessibilityRole="button"
      accessibilityLabel={t("home.sections.findFriends")}
      activeOpacity={0.85}
      onPress={onFindFriends}
      style={style}
    >
      <View style={styles.plusSlot}>
        <PlusCircle theme={theme} size={FACE_SIZE} />
      </View>
      <ThemedText style={styles.name} setColor={theme.title} numberOfLines={1}>
        {t("home.sections.followMore")}
      </ThemedText>
      <ThemedText style={styles.when} setColor={theme.quietText} numberOfLines={1}>
        {t("home.sections.findFriends")}
      </ThemedText>
    </TouchableOpacity>
  );

  if (rows.length === 0) {
    return (
      <View>
        <HomeSectionHeader
          title={t("home.sections.friends")}
          actionLabel={t("home.sections.findFriends")}
          onAction={onFindFriends}
        />
        <View style={styles.row}>
          {NOBODY.map((place) => (
            <View key={place} style={styles.friend}>
              <View style={[styles.nobody, { backgroundColor: withAlpha(theme.title, 0.08) }]}>
                <PassThroughSvg width={57} height={57} viewBox="0 0 57 57">
                  <Circle cx="28.5" cy="23" r="9" fill={withAlpha(theme.title, 0.24)} />
                  <Path
                    d="M10 57c0-12 8-19 18.500-19S47 45 47 57z"
                    fill={withAlpha(theme.title, 0.24)}
                  />
                </PassThroughSvg>
              </View>
            </View>
          ))}
        </View>
        <ThemedText style={styles.nobodyText} setColor={theme.quietText} numberOfLines={2}>
          {t("home.sections.nobodyYet")}
        </ThemedText>
      </View>
    );
  }

  if (missing <= 0) {
    return (
      <View>
        <HomeSectionHeader title={t("home.sections.friends")} actionLabel={t("common.seeAll")} onAction={onSeeAll} />

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
        >
          {rows.map((row) => renderFriend(row, styles.railFriend))}
          {renderFollowMore(styles.railFriend)}
        </ScrollView>
      </View>
    );
  }

  return (
    <View>
      <HomeSectionHeader title={t("home.sections.friends")} />

      <View style={styles.row}>
        {rows.map((row) => renderFriend(row, styles.friend))}

        {missing === 1 ? (
          renderFollowMore(styles.friend)
        ) : missing > 1 ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={t("home.sections.findFriends")}
            activeOpacity={0.85}
            onPress={onFindFriends}
            style={[
              styles.more,
              { flex: missing, backgroundColor: theme.cardBackground, borderColor: withAlpha(theme.title, 0.2) },
            ]}
          >
            <PlusCircle theme={theme} size={34} />
            <View style={styles.inviteCopy}>
              <ThemedText style={styles.moreTitle} setColor={theme.title} numberOfLines={1}>
                {missing >= 3 ? t("home.sections.followMoreFriends") : t("home.sections.followMore")}
              </ThemedText>
              <ThemedText style={styles.moreSub} setColor={theme.quietText} numberOfLines={1}>
                {missing >= 3 ? t("home.sections.followFriendsSub") : t("home.sections.findFriends")}
              </ThemedText>
            </View>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

function PlusCircle({ theme, size }) {
  return (
    <View
      style={[
        styles.plusCircle,
        { width: size, height: size, borderRadius: size / 2, borderColor: theme.primary },
      ]}
    >
      <ThemedText style={[styles.plus, { fontSize: Math.round(size * 0.42) }]} setColor={theme.primaryText}>
        +
      </ThemedText>
    </View>
  );
}
