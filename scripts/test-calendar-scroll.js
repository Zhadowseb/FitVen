// The calendar's one list of months (Utils/calendarScroll.js): that every row
// sits where getItemLayout says, that each date is in it exactly once, which
// month the header names, the way back to today, and what a day's cell and its
// screen reader label say.

const assert = require("assert/strict");
const loadAppModule = require("./lib/loadAppModule");

const scrollUtil = loadAppModule("src/Utils/calendarScroll.js");
const days = loadAppModule("src/Utils/calendarDays.js");
const i18n = loadAppModule("src/Localization/i18n.js");

const heights = { heading: 38, gap: 8, cell: 58, week: 64 };
const today = new Date(2026, 11, 9);
const scroll = scrollUtil.buildCalendarScroll({ anchorDate: today, heights });

/* ------------------------------------------------- rows and positions -- */

{
  // Stacked on top of each other, no holes and no overlaps, first to last.
  let offset = 0;

  scroll.rows.forEach((row, index) => {
    const layout = scrollUtil.getCalendarRowLayout(scroll, index);
    assert.equal(layout.offset, offset, `${row.key} sits where the one before it ends`);
    assert.equal(layout.index, index);
    offset += layout.length;
  });

  assert.equal(scroll.totalHeight, offset);
  assert.deepEqual(scrollUtil.getCalendarRowLayout(scroll, scroll.rows.length), {
    length: 0,
    offset,
    index: scroll.rows.length,
  });
  assert.equal(new Set(scroll.rows.map((row) => row.key)).size, scroll.rows.length);
  assert.equal(scroll.months.length, 50 * 12 + 20 * 12 + 1);
  assert.equal(scroll.startIsoDate, "1976-12-01");
  assert.equal(scroll.endIsoDate, "2046-12-31");
}

{
  // Every date once, in order, under its own weekday - leap days and the
  // clock changes included.
  let expected = new Date(1976, 11, 1);
  let count = 0;

  for (const row of scroll.rows) {
    if (row.type !== "week") continue;

    const week = scrollUtil.getCalendarRowDays(row);
    assert.equal(week.length, 7);
    assert.ok(week.some(Boolean), `${row.key} is not an empty row`);

    week.forEach((day, index) => {
      if (!day) return;
      assert.equal(day.isoDate, days.formatIsoDate(expected));
      assert.equal(day.dateLabel, days.formatLocalDate(expected));
      assert.equal(days.getMondayWeekdayIndex(day.date), index);
      assert.equal(day.label, days.WEEKDAY_LABELS[index]);
      expected = new Date(expected.getFullYear(), expected.getMonth(), expected.getDate() + 1);
      count += 1;
    });
  }

  assert.equal(days.formatIsoDate(expected), "2047-01-01");
  assert.ok(count > 25000);
}

/* ------------------------------------------------- opening and today -- */

{
  const opening = scroll.rows[scroll.openingRow];
  assert.equal(opening.key, "2026-12-gap", "opens on this month, past its heading");

  const row = scrollUtil.getDateRowPosition(scroll, today);
  const openingOffset = scrollUtil.getCalendarRowLayout(scroll, scroll.openingRow).offset;
  assert.equal(row.openingOffset, openingOffset);
  assert.equal(row.offset, openingOffset + 8 + 64, "the 9th is in December's second week");

  // On opening today is on screen in every month, even as the sixth row on a
  // small phone.
  for (let month = 0; month < 12; month += 1) {
    const last = new Date(2026, month + 1, 0);
    const own = scrollUtil.buildCalendarScroll({ anchorDate: last, heights });
    const position = scrollUtil.getDateRowPosition(own, last);
    assert.equal(
      scrollUtil.getTodayDirection(position, position.openingOffset, 420),
      null,
      `${days.formatIsoDate(last)} is on screen on opening`
    );
  }

  assert.equal(scrollUtil.getTodayDirection(row, row.offset - 100, 500), null);
  assert.equal(scrollUtil.getTodayDirection(row, row.offset + 40, 500), "up");
  assert.equal(scrollUtil.getTodayDirection(row, row.offset - 500, 500), "down");
  assert.equal(scrollUtil.getTodayDirection(row, 0, 0), null, "nothing before the list has a size");
  assert.equal(scrollUtil.getDateRowPosition(scroll, new Date(1970, 0, 1)), null);
}

/* --------------------------------------------------- the header's month -- */

{
  for (const month of scroll.months) {
    assert.equal(scrollUtil.getMonthAtOffset(scroll, month.offset).key, month.key);
    assert.equal(
      scrollUtil.getMonthAtOffset(scroll, month.offset + month.weekCount * 64 + 45).key,
      month.key
    );
  }

  // Pulled past either end, as iOS lets a list be.
  assert.equal(scrollUtil.getMonthAtOffset(scroll, -80).key, "1976-12");
  assert.equal(scrollUtil.getMonthAtOffset(scroll, scroll.totalHeight + 80).key, "2046-12");
}

/* ------------------------------------------------------ what a day shows -- */

const DUMBBELL = () => null;
const RUNNER = () => null;
const iconFor = (type) => ({
  icon: type === "Resistance" ? DUMBBELL : type === "Run" ? RUNNER : undefined,
  iconLabel: undefined,
});

function dayWith(workouts, { sick = false, program = false, date = new Date(2026, 11, 8) } = {}) {
  const dateLabel = days.formatLocalDate(date);
  const isoDate = days.formatIsoDate(date);
  const lookups = days.buildCalendarLookups({
    workouts: workouts.map((workout, index) => ({ workout_id: index + 1, date: dateLabel, ...workout })),
    programDays: program ? [{ date: dateLabel, program_id: 1 }] : [],
    sicknessPeriods: sick ? [{ start_date: dateLabel, end_date: dateLabel }] : [],
    startIsoDate: isoDate,
    endIsoDate: isoDate,
  });

  return days.enrichCalendarDay(
    { date, dateLabel, isoDate, inMonth: true, label: days.WEEKDAY_LABELS[days.getMondayWeekdayIndex(date)] },
    lookups,
    { todayLabel: days.formatLocalDate(today), iconFor }
  );
}

const lift = (done, extra) => ({ workout_type: "Resistance", label: "Resistance", done, ...extra });
const run = (done, extra) => ({ workout_type: "Run", label: "Run", done, ...extra });

{
  const show = (workouts) => {
    const { state, cards, count } = scrollUtil.describeCalendarDay(dayWith(workouts));
    return [state, cards.map((card) => (card ? card.icon : null)), count];
  };

  assert.deepEqual(show([]), ["rest", [], null]);
  assert.deepEqual(show([lift(1)]), ["done", [DUMBBELL], null]);
  assert.deepEqual(show([run(0)]), ["open", [RUNNER], null]);
  // Two kinds: both icons. Green only when both are done.
  assert.deepEqual(show([lift(1), run(1)]), ["done", [DUMBBELL, RUNNER], null]);
  assert.deepEqual(show([lift(1), run(0)]), ["open", [DUMBBELL, RUNNER], null]);
  // The same kind twice: its icon and the number.
  assert.deepEqual(show([lift(1), lift(1)]), ["done", [DUMBBELL], "2"]);
  assert.deepEqual(show([lift(1), lift(0)]), ["open", [DUMBBELL], "1/2"]);
  assert.deepEqual(show([lift(0), lift(0)]), ["open", [DUMBBELL], "2"]);
  // Three of mixed kinds share no icon.
  assert.deepEqual(show([lift(1), lift(1), run(0)]), ["open", [null], "2/3"]);
}

/* ------------------------------------------------------- the spoken label -- */

{
  const label = (day, language = "en") => {
    i18n.setLanguage(language);
    return scrollUtil.getCalendarDayLabel(day, {
      t: i18n.t,
      todayIsoDate: days.formatIsoDate(today),
      nameFor: (workout) => workout.label,
    });
  };

  assert.equal(label(dayWith([])), "Tuesday 8 December 2026, No workout");
  assert.equal(label(dayWith([lift(1)])), "Tuesday 8 December 2026, Resistance: Completed");
  assert.equal(label(dayWith([lift(0)])), "Tuesday 8 December 2026, Resistance: Overdue");
  assert.equal(
    label(dayWith([lift(1), run(0)], { program: true, date: today })),
    "Wednesday 9 December 2026, Today, Resistance: Completed, Run: Planned, Program day"
  );
  assert.equal(
    label(dayWith([run(0)], { sick: true })),
    "Tuesday 8 December 2026, Sick day, Run: Missed - sick day"
  );
  assert.equal(
    label(dayWith([lift(1, { has_personal_record: 1 })])),
    "Tuesday 8 December 2026, Resistance: Completed - personal record"
  );

  for (const language of ["da", "de", "en", "es", "fr", "nb", "sv"]) {
    const text = label(dayWith([lift(0)], { program: true, date: today }), language);
    assert.ok(!/calendar\.|[{}]/.test(text), `${language}: ${text}`);
  }
}

console.log("calendar-scroll: the rows, the header's month, the way back to today, the cells and the labels passed.");
