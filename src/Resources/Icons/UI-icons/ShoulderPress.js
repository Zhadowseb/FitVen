import * as React from "react";
import { useColorScheme } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";

import { Colors } from "../../GlobalStyling/colors";

/**
 * A small figure pressing a barbell over its head: the Train tab.
 */
function ShoulderPress({ width = 24, height = 24, color, thickness = 1.6, ...props }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;
  const iconColor = color ?? theme.iconColor;

  return (
    <Svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      width={width}
      height={height}
      color={iconColor}
      fill="none"
      stroke={iconColor}
      strokeWidth={thickness}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      {/* The bar and its plates. */}
      <Path d="M2.5 4h19M4.5 2v4M19.5 2v4" />
      <Circle cx={12} cy={9} r={2} />
      {/* Arms up to the bar, the body, and the legs apart. */}
      <Path d="M7.5 4 10 12.5h4L16.5 4M12 12.5V17M12 17l-3 4.75M12 17l3 4.75" />
    </Svg>
  );
}

export default ShoulderPress;
