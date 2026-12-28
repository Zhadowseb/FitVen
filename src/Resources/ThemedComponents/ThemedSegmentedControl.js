import { useEffect, useId, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  useColorScheme,
  useWindowDimensions,
} from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { useTranslation } from "@localization";

import { useReduceMotion } from "../Components/animationHooks";
import { Colors } from "../GlobalStyling/colors";
import { Radius } from "../GlobalStyling/spacing";
import ChevronLeft from "../Icons/UI-icons/ChevronLeft";
import ChevronRight from "../Icons/UI-icons/ChevronRight";
import ThemedText from "./ThemedText";
import {
  ROW_BORDER,
  ROW_GAP,
  ROW_PADDING,
  SEGMENT_PADDING,
  hiddenSides,
  offsetToShow,
  rowOverflows,
  shareOverflows,
} from "@utils/segmentedRow";

// A row of mutually exclusive options, any number of them. Replaces
// ThemedSegmentedToggle, which was locked to exactly two and had no call
// sites; the look here is the appearance control's, which is the one the
// redesign actually shipped.
//
// Sized to about 40 px with 13 px labels. It used to be 26 px with 11 px
// text, relying on hitSlop for the rest of the target - which works for the
// finger and not at all for the eye: a control that small does not read as
// something you can press. The hitSlop stays, and now adds to a real target.
//
// A row that is wider than its place - a long language, a narrow phone, large
// text - scrolls sideways instead, with the chosen one in view. Only then: one
// that fits is a plain row, and has no gesture of its own.
export default function ThemedSegmentedControl({
  options = [],
  value,
  onChange,
  style,
  // The segments share the row equally, for a control that spans the screen.
  stretch = false,
}) {
  const { t } = useTranslation();
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const { width: windowWidth, fontScale } = useWindowDimensions();
  // What the widths depend on. Found too wide once, a row is so until one of them changes.
  const measuredFor = [windowWidth, fontScale, ...options.map(({ label }) => label)].join("|");
  const [tooWideFor, setTooWideFor] = useState(null);
  const scrolls = tooWideFor === measuredFor;
  const sizes = useRef({}).current;
  const measured = (what, size) => {
    sizes[what] = size;

    const texts = options.map((_option, index) => sizes[`text${index}`]);
    const isTooWide = stretch
      ? !texts.includes(undefined) && shareOverflows({ width: sizes.row, texts })
      : rowOverflows({ width: sizes.row, end: sizes.end });

    if (isTooWide) setTooWideFor(measuredFor);
  };

  const box = { backgroundColor: theme.uiBackground, borderColor: theme.border };
  const segments = (onSegmentLayout) =>
    options.map((option, index) => {
      const isActive = value === option.value;

      return (
        <TouchableOpacity
          key={option.value}
          accessibilityRole="button"
          accessibilityLabel={option.label}
          accessibilityState={{ selected: isActive }}
          accessibilityValue={{
            text: t("common.choicePosition", { number: index + 1, total: options.length }),
          }}
          activeOpacity={0.8}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
          onLayout={({ nativeEvent }) => onSegmentLayout(index, nativeEvent.layout)}
          onPress={() => onChange(option.value)}
          style={[
            styles.segment,
            stretch ? (scrolls ? styles.segmentGrow : styles.segmentStretch) : null,
            isActive ? { backgroundColor: theme.primary } : null,
          ]}
        >
          <ThemedText
            style={styles.segmentText}
            setColor={isActive ? theme.textInverted : theme.quietText}
            numberOfLines={scrolls ? 1 : undefined}
          >
            {option.label}
          </ThemedText>
        </TouchableOpacity>
      );
    });

  if (scrolls) {
    return (
      <View style={[styles.box, box, style, styles.scrollBox]}>
        <ScrollingRow
          key={measuredFor}
          chosen={options.findIndex((option) => option.value === value)}
          theme={theme}
        >
          {segments}
        </ScrollingRow>
      </View>
    );
  }

  return (
    <View
      onLayout={({ nativeEvent }) => measured("row", nativeEvent.layout.width)}
      style={[styles.box, styles.row, box, style]}
    >
      {segments((index, { x, width }) => {
        if (index === options.length - 1) measured("end", x + width);
      })}
      {/* Segments of the same width say nothing about their texts, so those are
          measured here, unseen, each on one line. */}
      {stretch ? (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={styles.measure}
        >
          {options.map((option, index) => (
            <View
              key={option.value}
              onLayout={({ nativeEvent }) => measured(`text${index}`, nativeEvent.layout.width)}
            >
              <ThemedText style={styles.segmentText}>{option.label}</ThemedText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The row when it is wider than its place. `chosen` is brought into view, by its number. */
function ScrollingRow({ chosen, theme, children }) {
  const reduceMotion = useReduceMotion();
  const scroller = useRef(null);
  const now = useRef({ offset: 0, view: 0, content: 0, segments: [], hasShown: false }).current;
  const [hidden, setHidden] = useState({ left: false, right: false });

  const seeSides = () => {
    const next = hiddenSides(now);

    setHidden((before) =>
      before.left === next.left && before.right === next.right ? before : next
    );
  };
  const show = (animated) => {
    const segment = now.segments[chosen];

    if (segment && now.view > 0 && now.content > 0) {
      now.hasShown = true;
      scroller.current?.scrollTo({ x: offsetToShow({ ...now, segment }), y: 0, animated });
    }
  };
  // The sizes come one by one, in no certain order: there at once with the last of them.
  const measured = () => {
    seeSides();
    if (!now.isMoved) show(false);
  };

  useEffect(() => {
    if (now.hasShown) show(!reduceMotion);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chosen]);

  return (
    <>
      <ScrollView
        ref={scroller}
        horizontal
        // Typing somewhere else on the page must not cost the first tap here.
        keyboardShouldPersistTaps="handled"
        showsHorizontalScrollIndicator={false}
        overScrollMode="never"
        bounces={false}
        scrollEventThrottle={16}
        onLayout={({ nativeEvent }) => {
          now.view = nativeEvent.layout.width;
          measured();
        }}
        onContentSizeChange={(width) => {
          now.content = width;
          measured();
        }}
        onScrollBeginDrag={() => {
          now.isMoved = true;
        }}
        onScroll={({ nativeEvent }) => {
          now.offset = nativeEvent.contentOffset.x;
          seeSides();
        }}
        style={styles.scroll}
        contentContainerStyle={[styles.row, styles.scrollContent]}
      >
        {children((index, layout) => {
          now.segments[index] = layout;
          if (index === chosen) measured();
        })}
      </ScrollView>
      {hidden.left ? <MoreThisWay side="left" theme={theme} /> : null}
      {hidden.right ? <MoreThisWay side="right" theme={theme} /> : null}
    </>
  );
}

/** The row fades out towards the side where there is more, with an arrow. */
function MoreThisWay({ side, theme }) {
  const id = `${useId().replace(/\W/g, "")}more`;
  const isLeft = side === "left";
  const Arrow = isLeft ? ChevronLeft : ChevronRight;

  return (
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.more, isLeft ? styles.moreLeft : styles.moreRight]}
    >
      <Svg width="100%" height="100%" style={StyleSheet.absoluteFill}>
        <Defs>
          <LinearGradient id={id} x1={isLeft ? "1" : "0"} y1="0" x2={isLeft ? "0" : "1"} y2="0">
            <Stop offset="0" stopColor={theme.uiBackground} stopOpacity={0} />
            <Stop offset="0.6" stopColor={theme.uiBackground} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      <View style={styles.moreArrow}>
        <Arrow width={14} height={14} color={theme.quietText} />
      </View>
    </View>
  );
}

const MORE_WIDTH = 36;

const styles = StyleSheet.create({
  box: {
    borderRadius: Radius.md,
    borderWidth: ROW_BORDER,
    // One that is as wide as its choices would grow past its place, and never be too narrow.
    maxWidth: "100%",
  },

  row: {
    flexDirection: "row",
    alignItems: "center",
    padding: ROW_PADDING,
    gap: ROW_GAP,
  },

  // The whole width, also for a control that is otherwise only as wide as its choices.
  scrollBox: {
    alignSelf: "stretch",
    overflow: "hidden",
  },

  scroll: {
    flexGrow: 0,
  },

  scrollContent: {
    flexGrow: 1,
  },

  segment: {
    borderRadius: Radius.sm,
    minHeight: 32,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 6,
    paddingHorizontal: SEGMENT_PADDING,
  },

  segmentStretch: {
    flex: 1,
  },

  segmentGrow: {
    flexGrow: 1,
  },

  segmentText: {
    fontSize: 13,
    fontWeight: "700",
  },

  // Wide enough for any text, so none of them is folded or cut while it is measured.
  measure: {
    position: "absolute",
    left: 0,
    top: 0,
    width: 4000,
    height: 0,
    flexDirection: "row",
    overflow: "hidden",
    opacity: 0,
  },

  // No padding here: a phone takes it off the width of the fade, which then stops short
  // of the edge.
  more: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: MORE_WIDTH,
    justifyContent: "center",
  },

  moreLeft: {
    left: 0,
    alignItems: "flex-start",
  },

  moreRight: {
    right: 0,
    alignItems: "flex-end",
  },

  moreArrow: {
    paddingHorizontal: 4,
  },
});
