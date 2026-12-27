import { ThemedText } from "@resources/ThemedComponents";
import { useTranslation } from "@localization";
import { getMonthTitle } from "@utils/calendarDays";

/** "December 2026" with the year quieter, in the order the language writes it. */
export default function MonthTitle({ monthDate, color, yearColor, style, ...props }) {
  const { t } = useTranslation();
  const year = String(monthDate.getFullYear());
  const [before, after] = getMonthTitle(monthDate, t).split(year);

  return (
    <ThemedText
      accessibilityRole="header"
      numberOfLines={1}
      style={style}
      setColor={color}
      {...props}
    >
      {before}
      <ThemedText setColor={yearColor}>{year}</ThemedText>
      {after}
    </ThemedText>
  );
}
