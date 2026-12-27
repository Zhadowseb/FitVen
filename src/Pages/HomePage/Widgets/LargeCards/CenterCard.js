import { useState } from "react";
import { Image, View, useColorScheme } from "react-native";
import { formatNumber, useTranslation } from "@localization";

import styles, { PHOTO_WIDTH } from "./CenterCardStyle";
import { FailedCard } from "../CardHolder/CardGuard";
import { Colors, withAlpha } from "@resources/GlobalStyling/colors";
import MapPin from "@resources/Icons/UI-icons/MapPin";
import Social from "@resources/Icons/UI-icons/Social";
import { ThemedText } from "@resources/ThemedComponents";
import { centreInitials } from "@utils/homeCards";

/**
 * Your centre: its picture (or the first letters of its name), its name and how many
 * use FitVen there. `size` "S" is one line without the picture. `data` is
 * { name, photo, users }; the number is left out when there is none. `state` "empty"
 * is nobody's centre: the way to choose one.
 */
export default function CenterCard({ size, width, height, state, data }) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const [failedPhoto, setFailedPhoto] = useState(null);
  const box = {
    width,
    height,
    backgroundColor: theme.cardBackground,
    borderColor: theme.cardBorder,
  };
  const isEmpty = state === "empty";
  const name = isEmpty ? t("home.widgets.noCentre.title") : data?.name ?? "";
  const users = data?.users > 0 ? data.users : null;
  const usersLabel = users === null ? "" : t("home.sections.fitvenUsers", { count: users });

  if (state === "failed") {
    return <FailedCard width={width} height={height} />;
  }

  if (size === "S") {
    return (
      <View style={[styles.box, styles.small, box]}>
        <View style={styles.smallCopy}>
          <ThemedText style={styles.smallKicker} setColor={theme.quietText} numberOfLines={1}>
            {t("home.widgets.centre")}
          </ThemedText>
          <ThemedText style={styles.smallName} setColor={theme.title} numberOfLines={1}>
            {name}
          </ThemedText>
        </View>
        {isEmpty ? (
          <ThemedText style={styles.smallUsers} setColor={theme.primaryText} numberOfLines={1}>
            {t("home.widgets.noCentre.choose")}
          </ThemedText>
        ) : users === null ? null : (
          <ThemedText style={styles.smallUsers} setColor={theme.title} numberOfLines={1}>
            {`${formatNumber(users)} ${usersLabel}`}
          </ThemedText>
        )}
      </View>
    );
  }

  const letters = centreInitials(name);
  const showPhoto = Boolean(data?.photo) && failedPhoto !== data.photo;

  return (
    <View style={[styles.box, styles.large, box]}>
      {showPhoto ? (
        <Image
          source={{ uri: data.photo }}
          onError={() => setFailedPhoto(data.photo)}
          resizeMode="cover"
          accessibilityIgnoresInvertColors
          style={{ width: PHOTO_WIDTH, height }}
        />
      ) : (
        <View style={[styles.noPhoto, { height, backgroundColor: withAlpha(theme.title, 0.08) }]}>
          {state === "loading" ? null : isEmpty ? (
            <MapPin width={30} height={30} color={theme.quietText} thickness={1.7} />
          ) : letters ? (
            <ThemedText style={styles.letters} setColor={theme.quietText} numberOfLines={1}>
              {letters}
            </ThemedText>
          ) : (
            <Social width={34} height={34} color={theme.quietText} />
          )}
        </View>
      )}
      <View style={styles.copy}>
        <ThemedText style={styles.kicker} setColor={theme.record} numberOfLines={1}>
          {t("home.widgets.centre")}
        </ThemedText>
        <ThemedText
          style={styles.name}
          setColor={theme.title}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.79}
        >
          {name}
        </ThemedText>
        {isEmpty ? (
          <>
            <ThemedText style={styles.chooseBody} setColor={theme.quietText} numberOfLines={2}>
              {t("home.widgets.noCentre.body")}
            </ThemedText>
            <ThemedText style={styles.choose} setColor={theme.primaryText} numberOfLines={1}>
              {t("home.widgets.noCentre.choose")}
            </ThemedText>
          </>
        ) : null}
        {users === null ? null : (
          <View style={styles.users}>
            <View style={styles.number}>
              <ThemedText style={styles.value} setColor={theme.title} numberOfLines={1}>
                {formatNumber(users)}
              </ThemedText>
              <Social width={19} height={19} color={theme.quietText} thickness={1.7} />
            </View>
            <ThemedText style={styles.valueLabel} setColor={theme.quietText} numberOfLines={1}>
              {usersLabel}
            </ThemedText>
          </View>
        )}
      </View>
    </View>
  );
}
