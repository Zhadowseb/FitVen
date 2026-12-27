import { memo, useMemo, useState } from "react";
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import { Circle, G, Path, Rect } from "react-native-svg";

import { formatNumber, useTranslation } from "@localization";
import { Colors } from "../../GlobalStyling/colors";
import PassThroughSvg from "../PassThroughSvg";
import { smallCardPalette } from "./palette";
import { CARD_HEIGHT, CARD_RADIUS, cardFrame } from "./parts";
import { buildSmallCard } from "./smallCardModel";

export { smallCardHeight } from "./parts";

// How far under the middle of a line its baseline lies, in font sizes: half of
// what the phone's own font has above the baseline less what it has below.
const BASELINE = Platform.select({ android: 0.342, ios: 0.355, default: 0.342 });

function Shape({ item }) {
  const { shape, children, ...rest } = item;

  switch (shape) {
    case "circle":
      return <Circle {...rest} />;
    case "rect":
      return <Rect {...rest} />;
    case "group":
      return (
        <G {...rest}>
          {children.map((child, index) => (
            <Shape key={index} item={child} />
          ))}
        </G>
      );
    default:
      return <Path {...rest} />;
  }
}

function Line({ item }) {
  const lineHeight = Math.ceil(item.size * 1.25);

  return (
    <Text
      allowFontScaling={false}
      numberOfLines={1}
      ellipsizeMode="clip"
      adjustsFontSizeToFit={Boolean(item.fits)}
      minimumFontScale={0.4}
      style={[
        styles.text,
        {
          left: item.left,
          width: item.width,
          top: item.y - lineHeight / 2 - BASELINE * item.size,
          fontSize: item.size,
          lineHeight,
          fontWeight: item.weight,
          letterSpacing: item.letterSpacing,
          textAlign: item.align,
          color: item.color,
          opacity: item.opacity ?? 1,
        },
      ]}
    >
      {item.text}
      {item.unit ? (
        <Text
          allowFontScaling={false}
          style={{
            fontSize: item.unit.size,
            fontWeight: "700",
            letterSpacing: 0,
            color: item.unit.color,
          }}
        >
          {`\u00a0${item.unit.text}`}
        </Text>
      ) : null}
    </Text>
  );
}

function Block({ item }) {
  return (
    <Text
      allowFontScaling={false}
      numberOfLines={item.lines}
      style={[
        styles.text,
        {
          left: item.left,
          width: item.width,
          top: item.top,
          bottom: item.bottom,
          fontSize: item.size,
          lineHeight: item.lineHeight,
          fontWeight: item.weight,
          letterSpacing: item.letterSpacing,
          color: item.color,
        },
      ]}
    >
      {item.text}
    </Text>
  );
}

function Person({ item }) {
  const [failedUri, setFailedUri] = useState(null);
  const { size, colors, uri, dim } = item;

  return (
    <View
      style={[
        styles.box,
        styles.clip,
        {
          left: item.left,
          top: item.top,
          width: size,
          height: size,
          borderRadius: item.radius,
          backgroundColor: colors.background,
        },
      ]}
    >
      {uri && uri !== failedUri ? (
        <Image
          source={{ uri }}
          resizeMode="cover"
          onError={() => setFailedUri(uri)}
          style={{ width: size, height: size }}
        />
      ) : (
        <PassThroughSvg width={size} height={size} viewBox="0 0 40 40">
          <Circle cx={20} cy={16} r={6.5} fill={colors.figure} />
          <Path d="M7 41c0-10 5-15 13-15s13 5 13 15z" fill={colors.figure} />
        </PassThroughSvg>
      )}
      {dim ? (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: dim.color, opacity: dim.opacity }]} />
      ) : null}
    </View>
  );
}

function Node({ item, width }) {
  switch (item.node) {
    case "art":
      return (
        <PassThroughSvg style={styles.art} width={width} height={CARD_HEIGHT}>
          <G transform={`translate(${item.shift} 0)`}>
            {item.shapes.map((shape, index) => (
              <Shape key={index} item={shape} />
            ))}
          </G>
        </PassThroughSvg>
      );
    case "text":
      return <Line item={item} />;
    case "block":
      return <Block item={item} />;
    case "person":
      return <Person item={item} />;
    default:
      return (
        <View
          style={[
            styles.box,
            item.clip ? styles.clip : null,
            {
              left: item.left,
              top: item.top,
              width: item.width,
              height: item.height,
              borderRadius: item.radius,
              borderTopLeftRadius: item.radiusTop,
              borderTopRightRadius: item.radiusTop,
              backgroundColor: item.background,
              opacity: item.opacity ?? 1,
              transform: item.rotate ? [{ rotate: `${item.rotate}deg` }] : undefined,
            },
          ]}
        >
          {item.children.map((child, index) => (
            <Node key={index} item={child} width={width} />
          ))}
        </View>
      );
  }
}

/**
 * One of the five small cards on Home, in one of its five looks.
 *
 * - `type`: "pr" | "orm" | "streak" | "total" | "followers"
 * - `look`: "A" to "E"; anything else is drawn as A
 * - `width`: the room it has. It is 104 high, and scaled down below 159 wide
 * - `data`: what homeCardsService returns for the card; undefined while loading
 *
 * It holds nothing that can be pressed: whoever places the card decides what a
 * press does, because on Home the same card can also be picked up and moved.
 * `surface` is the colour behind it, for the one look with holes in it.
 */
function SmallCard({ type, look, width, data, surface, style }) {
  const colorScheme = useColorScheme();
  const isDark = colorScheme === "dark";
  const theme = Colors[colorScheme] ?? Colors.light;
  const { fontScale } = useWindowDimensions();
  const { t } = useTranslation();
  const accent = theme.primary;
  const card = useMemo(
    () =>
      data === undefined
        ? null
        : buildSmallCard({
            type,
            look,
            data,
            width,
            fontScale,
            t,
            number: formatNumber,
            colors: {
              ...smallCardPalette({ theme, lightTheme: Colors.light, darkTheme: Colors.dark, isDark }),
              ...(surface ? { background: surface } : null),
            },
          }),
    // The accent themes change `theme` in place, so its colour is what tells.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [type, look, data, width, fontScale, t, theme, accent, isDark, surface]
  );
  const frame = card?.frame ?? cardFrame(width);

  return (
    <View style={[{ width: frame.outerWidth, height: frame.outerHeight }, style]}>
      <View
        accessible
        accessibilityLabel={card?.label ?? t(`smallCards.title.${type}`)}
        accessibilityState={{ busy: !card }}
        style={[
          styles.card,
          styles.clip,
          {
            width: frame.width,
            backgroundColor: card?.background ?? theme.cardBackground,
            transform: frame.scale < 1 ? [{ scale: frame.scale }] : undefined,
          },
        ]}
      >
        {card?.nodes.map((item, index) => (
          <Node key={index} item={item} width={frame.width} />
        ))}
        {!card || card.border ? (
          <View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, styles.edge, { borderColor: card?.border ?? theme.border }]}
          />
        ) : null}
      </View>
    </View>
  );
}

export default memo(SmallCard);

const styles = StyleSheet.create({
  card: {
    height: CARD_HEIGHT,
    borderRadius: CARD_RADIUS,
    transformOrigin: "top left",
  },
  clip: {
    overflow: "hidden",
  },
  art: {
    position: "absolute",
    left: 0,
    top: 0,
  },
  box: {
    position: "absolute",
  },
  text: {
    position: "absolute",
    includeFontPadding: false,
  },
  edge: {
    borderRadius: CARD_RADIUS,
    borderWidth: 1,
  },
});
