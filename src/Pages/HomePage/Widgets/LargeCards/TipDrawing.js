import { useColorScheme } from "react-native";
import { Circle, Path, Rect } from "react-native-svg";

import PassThroughSvg from "@resources/Components/PassThroughSvg";
import { Colors } from "@resources/GlobalStyling/colors";

const DRAWINGS = {
  edit: (grey, accent, card) => (
    <>
      <Rect x={4} y={5} width={40} height={9} rx={3} stroke={grey} />
      <Rect x={4} y={34} width={40} height={9} rx={3} stroke={grey} />
      <Rect x={25} y={18} width={19} height={12} rx={3} stroke={grey} />
      <Rect x={3} y={17} width={20} height={13} rx={3.5} stroke={accent} fill={card} transform="rotate(-8 13 23.5)" />
    </>
  ),
  record: (grey, accent) => (
    <>
      <Rect x={4} y={9} width={40} height={30} rx={6} stroke={grey} />
      <Circle cx={24} cy={21} r={6.5} stroke={accent} />
      <Path d="m20 27-2 7 6-3 6 3-2-7" stroke={accent} />
    </>
  ),
  look: (grey, accent) => (
    <>
      <Rect x={4} y={6} width={24} height={17} rx={4} stroke={grey} />
      <Rect x={20} y={25} width={24} height={17} rx={4} stroke={accent} />
      <Path d="M9 17l4-5 4 3 5-5" stroke={grey} />
      <Path d="M26 37v-3M32 37v-6M38 37v-8" stroke={accent} />
    </>
  ),
  split: (grey, accent, card) => (
    <>
      <Rect x={5} y={13} width={16} height={24} rx={3.5} stroke={grey} transform="rotate(-10 13 25)" />
      <Rect x={27} y={13} width={16} height={24} rx={3.5} stroke={grey} transform="rotate(10 35 25)" />
      <Rect x={15} y={9} width={18} height={29} rx={4} stroke={accent} fill={card} />
    </>
  ),
};

/** The small drawing beside a tip. */
export default function TipDrawing({ tip }) {
  const colorScheme = useColorScheme();
  const theme = Colors[colorScheme] ?? Colors.light;

  return (
    <PassThroughSvg
      width={48}
      height={48}
      viewBox="0 0 48 48"
      fill="none"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {DRAWINGS[tip](theme.chevron, theme.primary, theme.cardBackground)}
    </PassThroughSvg>
  );
}
