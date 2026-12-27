import { useColorScheme } from "react-native";
import { Circle, Path, Rect } from "react-native-svg";

import PassThroughSvg from "@resources/Components/PassThroughSvg";
import { Colors } from "@resources/GlobalStyling/colors";

const DRAWINGS = {
  friend: (grey, _accent, card) => (
    <>
      <Circle cx={24} cy={24} r={20} stroke={grey} />
      <Circle cx={24} cy={19} r={6} stroke={grey} />
      <Path d="M12 38c1-7 6-10 12-10s11 3 12 10" stroke={grey} />
      <Circle cx={38} cy={38} r={5} fill={grey} stroke={card} strokeWidth={2.5} />
    </>
  ),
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

/** The small drawing on a tip, by the tip's name, and on a card that hides itself. */
export default function CardDrawing({ name }) {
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
      {DRAWINGS[name](theme.chevron, theme.primary, theme.cardBackground)}
    </PassThroughSvg>
  );
}
