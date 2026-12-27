// The calendar's one scrolling list of months: which rows it has, where each of
// them sits, and what a day's cell shows. WorkoutCalendarPage draws it.
//
// Every row's height is known before anything is drawn, so the list can open on
// today, name the month under the header from the scroll position alone, and
// hold decades of months while only drawing the ones on screen. Nothing is
// added to either end while someone scrolls, so nothing can jump.
//
// Pure: no React and no icons, so scripts/test-calendar-scroll.js runs it in
// Node.

import {
  MONTH_KEYS,
  WEEKDAY_LABELS,
  formatIsoDate,
  formatLocalDate,
  getMondayWeekdayIndex,
} from "./calendarDays";

// How far the list reaches from the month it opens on. Today's date is years
// from both ends, so neither is met by scrolling.
export const CALENDAR_MONTHS_BACK = 50 * 12;
export const CALENDAR_MONTHS_AHEAD = 20 * 12;

// Rows per month before its first week: the heading, then the gap under it.
// The list opens on the gap, because the page's header already names the month.
const ROWS_BEFORE_WEEKS = 2;

/**
 * The whole list: one light object per row, and each month's first row and
 * position. `heights` is `{ heading, gap, week }`.
 */
export function buildCalendarScroll({
  anchorDate,
  heights,
  monthsBack = CALENDAR_MONTHS_BACK,
  monthsAhead = CALENDAR_MONTHS_AHEAD,
}) {
  const rows = [];
  const months = [];
  let offset = 0;

  for (let monthOffset = -monthsBack; monthOffset <= monthsAhead; monthOffset += 1) {
    const monthDate = new Date(
      anchorDate.getFullYear(),
      anchorDate.getMonth() + monthOffset,
      1
    );
    const daysInMonth = new Date(
      monthDate.getFullYear(),
      monthDate.getMonth() + 1,
      0
    ).getDate();
    const leadingBlanks = getMondayWeekdayIndex(monthDate);
    const weekCount = Math.ceil((leadingBlanks + daysInMonth) / WEEKDAY_LABELS.length);
    const key = formatIsoDate(monthDate).slice(0, 7);

    months.push({
      key,
      monthDate,
      daysInMonth,
      leadingBlanks,
      weekCount,
      offset,
      firstRow: rows.length,
    });

    const month = months[months.length - 1];

    rows.push({ key: `${key}-heading`, type: "heading", month });
    rows.push({ key: `${key}-gap`, type: "gap", month });

    for (let weekIndex = 0; weekIndex < weekCount; weekIndex += 1) {
      rows.push({ key: `${key}-w${weekIndex}`, type: "week", month, weekIndex });
    }

    offset += heights.heading + heights.gap + weekCount * heights.week;
  }

  const lastMonth = months[months.length - 1];

  return {
    rows,
    months,
    heights,
    totalHeight: offset,
    openingRow: months[monthsBack].firstRow + 1,
    startIsoDate: formatIsoDate(months[0].monthDate),
    endIsoDate: `${lastMonth.key}-${lastMonth.daysInMonth}`,
  };
}

/** A FlatList's getItemLayout for one row. */
export function getCalendarRowLayout(scroll, index) {
  const { heights } = scroll;
  const row = scroll.rows[index];

  // The list also asks for the row after the last one.
  if (!row) {
    return { length: 0, offset: scroll.totalHeight, index };
  }

  if (row.type === "heading") {
    return { length: heights.heading, offset: row.month.offset, index };
  }

  if (row.type === "gap") {
    return { length: heights.gap, offset: row.month.offset + heights.heading, index };
  }

  return {
    length: heights.week,
    offset:
      row.month.offset + heights.heading + heights.gap + row.weekIndex * heights.week,
    index,
  };
}

/** The month at `offset` down the list: what the header names. */
export function getMonthAtOffset(scroll, offset) {
  const { months } = scroll;
  let low = 0;
  let high = months.length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if (months[middle].offset <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return months[low];
}

/** Where a date's week sits in the list, or null when the list does not reach it. */
export function getDateRowPosition(scroll, date) {
  const first = scroll.months[0].monthDate;
  const month =
    scroll.months[
      (date.getFullYear() - first.getFullYear()) * 12 +
        (date.getMonth() - first.getMonth())
    ];

  if (!month) {
    return null;
  }

  const weekIndex = Math.floor(
    (month.leadingBlanks + date.getDate() - 1) / WEEKDAY_LABELS.length
  );
  const index = month.firstRow + ROWS_BEFORE_WEEKS + weekIndex;

  return {
    ...getCalendarRowLayout(scroll, index),
    openingRow: month.firstRow + 1,
    openingOffset: month.offset + scroll.heights.heading,
  };
}

/**
 * Which way today is once it has left the screen: "up", "down", or null while
 * at least half of its row is showing.
 */
export function getTodayDirection(todayRow, scrollOffset, viewportHeight) {
  if (!todayRow || !viewportHeight) {
    return null;
  }

  const middle = todayRow.offset + todayRow.length / 2;

  if (middle < scrollOffset) {
    return "up";
  }

  return middle > scrollOffset + viewportHeight ? "down" : null;
}

/**
 * The seven days of a week row, Monday first. A day outside the month is null:
 * it is drawn in its own month, so each date appears once.
 */
export function getCalendarRowDays(row) {
  const { month, weekIndex } = row;

  return WEEKDAY_LABELS.map((label, index) => {
    const dayOfMonth =
      weekIndex * WEEKDAY_LABELS.length + index - month.leadingBlanks + 1;

    if (dayOfMonth < 1 || dayOfMonth > month.daysInMonth) {
      return null;
    }

    const date = new Date(
      month.monthDate.getFullYear(),
      month.monthDate.getMonth(),
      dayOfMonth
    );

    return {
      date,
      dateLabel: formatLocalDate(date),
      isoDate: formatIsoDate(date),
      inMonth: true,
      label,
    };
  });
}

/**
 * What a day's cell shows, from a day out of enrichCalendarDay.
 *
 * `state` is "done" only when everything on the day is done, "open" when
 * something is not, "rest" with nothing on it. `cards` are the workouts drawn
 * as an icon: the only one, or two of different kinds side by side. Any other
 * number is one icon and `count`: "3", or "1/3" when only some are done. The
 * icon is the workouts' own when they share one, and null (the page draws a
 * dumbbell) when they do not.
 */
export function describeCalendarDay(day) {
  const cards = day?.workoutCards ?? [];
  const doneCount = cards.filter((card) => card.completed).length;
  const state =
    cards.length === 0 ? "rest" : doneCount === cards.length ? "done" : "open";
  const kinds = new Set(cards.map((card) => card.icon ?? card.iconLabel));

  if (cards.length <= 1 || (cards.length === 2 && kinds.size === 2)) {
    return { state, cards, count: null };
  }

  return {
    state,
    cards: [kinds.size === 1 ? cards[0] : null],
    count:
      state === "open" && doneCount > 0
        ? `${doneCount}/${cards.length}`
        : String(cards.length),
  };
}

/** One workout's status on its day: the text's key, and the tone it is drawn in. */
export function getWorkoutDayStatus(workout, { isSick = false, isPast = false } = {}) {
  const isDone = Number(workout?.done) === 1;

  if (isDone) {
    return Number(workout?.has_personal_record) === 1
      ? { labelKey: "calendar.status.completedRecord", tone: "record" }
      : { labelKey: "calendar.status.completed", tone: "done" };
  }

  if (isSick) {
    return {
      labelKey: isPast ? "calendar.status.missedSick" : "calendar.status.sickDay",
      tone: "sick",
    };
  }

  return isPast
    ? { labelKey: "calendar.status.overdue", tone: "overdue" }
    : { labelKey: "calendar.status.planned", tone: "planned" };
}

/**
 * What a screen reader says for a day: its date, today, each workout with its
 * status, sick, program day. `nameFor(workout)` names a workout.
 */
export function getCalendarDayLabel(day, { t, todayIsoDate, nameFor }) {
  const parts = [
    t("calendar.day.date", {
      weekday: t(`calendar.weekdays.${day.label.toLowerCase()}`),
      day: day.date.getDate(),
      month: t(`calendar.months.${MONTH_KEYS[day.date.getMonth()]}`),
      year: day.date.getFullYear(),
    }),
  ];

  if (day.active) {
    parts.push(t("calendar.day.today"));
  }

  if (day.isSick) {
    parts.push(t("calendar.status.sickDay"));
  }

  if (day.workouts.length === 0) {
    parts.push(t("calendar.day.noWorkout"));
  }

  for (const workout of day.workouts) {
    const status = getWorkoutDayStatus(workout, {
      isSick: day.isSick,
      isPast: day.isoDate < todayIsoDate,
    });

    parts.push(`${nameFor(workout)}: ${t(status.labelKey)}`);
  }

  if (day.hasProgram) {
    parts.push(t("calendar.programLocation.programDay"));
  }

  return parts.join(", ");
}
