import { t } from "@localization";

export function parseCustomDate(dateString) {
  const [day, month, year] = dateString.split(".").map(Number);
  return new Date(year, month - 1, day);
}

export function formatDate(date) {
  const d = date.getDate().toString().padStart(2, "0");
  const m = (date.getMonth() + 1).toString().padStart(2, "0");
  const y = date.getFullYear();
  return `${d}.${m}.${y}`;
}

function isValidDateParts({ day, month, year }) {
  if (
    !Number.isInteger(day) ||
    !Number.isInteger(month) ||
    !Number.isInteger(year)
  ) {
    return false;
  }

  const date = new Date(year, month - 1, day);

  return (
    date.getFullYear() === year &&
    date.getMonth() === month - 1 &&
    date.getDate() === day
  );
}

export function normalizeLocalDateString(value) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  const localMatch = trimmedValue.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

  if (localMatch) {
    const [, day, month, year] = localMatch;
    const dateParts = {
      day: Number(day),
      month: Number(month),
      year: Number(year),
    };

    if (!isValidDateParts(dateParts)) {
      return null;
    }

    return `${day}.${month}.${year}`;
  }

  const isoMatch = trimmedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (!isoMatch) {
    return null;
  }

  const [, year, month, day] = isoMatch;
  const dateParts = {
    day: Number(day),
    month: Number(month),
    year: Number(year),
  };

  if (!isValidDateParts(dateParts)) {
    return null;
  }

  return `${day}.${month}.${year}`;
}

export function normalizeIsoDateString(value) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  const isoMatch = trimmedValue.match(/^(\d{4})-(\d{2})-(\d{2})$/);

  if (isoMatch) {
    const [, year, month, day] = isoMatch;
    const dateParts = {
      day: Number(day),
      month: Number(month),
      year: Number(year),
    };

    if (!isValidDateParts(dateParts)) {
      return null;
    }

    return `${year}-${month}-${day}`;
  }

  const localMatch = trimmedValue.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);

  if (!localMatch) {
    return null;
  }

  const [, day, month, year] = localMatch;
  const dateParts = {
    day: Number(day),
    month: Number(month),
    year: Number(year),
  };

  if (!isValidDateParts(dateParts)) {
    return null;
  }

  return `${year}-${month}-${day}`;
}

export function getTodaysDate() {
  const today = new Date();
  return formatDate(today);
}

export function isoDateToLocalDate(value) {
  const normalizedDate = normalizeIsoDateString(value);

  if (!normalizedDate) {
    return null;
  }

  const [year, month, day] = normalizedDate.split("-").map(Number);
  return new Date(year, month - 1, day);
}

export function dateToIsoDate(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
    return null;
  }

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

// A birth date as it is kept: the year, on the 1st of January. The same value
// socialService stores, so the profile form compares like with like - the
// year it shows against the year that was saved.
export function dateToBirthYearIsoDate(date) {
  const isoDate = dateToIsoDate(date);

  return isoDate ? `${isoDate.slice(0, 4)}-01-01` : null;
}

export function calculateAgeFromBirthDate(value, referenceDate = new Date()) {
  const birthDate = isoDateToLocalDate(value);

  if (
    !birthDate ||
    !(referenceDate instanceof Date) ||
    Number.isNaN(referenceDate.getTime()) ||
    birthDate > referenceDate
  ) {
    return null;
  }

  let age = referenceDate.getFullYear() - birthDate.getFullYear();
  const birthdayHasPassed =
    referenceDate.getMonth() > birthDate.getMonth() ||
    (referenceDate.getMonth() === birthDate.getMonth() &&
      referenceDate.getDate() >= birthDate.getDate());

  if (!birthdayHasPassed) {
    age -= 1;
  }

  return age;
}


// "Just now" under a minute, then minutes, hours and days, and a short local
// date once a week has passed. Shared by the feed card and the notification
// list, which each carried an identical copy.
export function addDays(date, days) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

// Monday..Sunday range containing `date`. Program weeks run Mon-Sun, so every
// screen that talks about "this week" has to agree on where it starts.
export function getCurrentWeekRange(date) {
  const dayOfWeek = date.getDay(); // 0 = Sunday
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = addDays(date, mondayOffset);

  return { monday, sunday: addDays(monday, 6) };
}

// Plural agreement in one place. "1 followers" and "1 uger siden" were both
// string concatenation that never asked how many there were.
export function pluralize(count, singular, plural = `${singular}s`) {
  return Math.abs(Number(count)) === 1 ? singular : plural;
}

export function formatCount(count, singular, plural) {
  return `${count} ${pluralize(count, singular, plural)}`;
}

// Whole days between two instants, counted as calendar days in local time.
//
// Elapsed milliseconds are the wrong unit for "yesterday": a record stored
// with a date and no time sits at midnight, so at nine in the evening it was
// 0.9 days old, which rounded to 1 and read as "Yesterday" on the day it was
// set. Midnight is the boundary people mean.
export function calendarDaysBetween(from, to) {
  // new Date(null) is the epoch, not an invalid date, so the NaN check below
  // does not catch it: without this, a missing date reads as 1970 and comes
  // back as "674 months ago" rather than nothing.
  if (from === null || from === undefined || to === null || to === undefined) {
    return null;
  }

  const start = new Date(from);
  const end = new Date(to);

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return null;
  }

  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);

  return Math.round((end.getTime() - start.getTime()) / 86400000);
}

const RELATIVE_WORDS = {
  days: "time.daysAgo",
  weeks: "time.weeksAgo",
  months: "time.monthsAgo",
};
const SHORT_RELATIVE_WORDS = {
  days: "workout.history.daysAgoShort",
  weeks: "workout.history.weeksAgoShort",
  months: "workout.history.monthsAgoShort",
};

// The app's one way of saying how long ago a day was. The words come from
// Localization/locales/*/time.js in the language the user chose.
export function formatRelativeDay(at, now = Date.now()) {
  return relativeDay(at, now, RELATIVE_WORDS);
}

/**
 * The same in short words, for the narrow date column of the exercise history:
 * "13 mdr. siden". A screen reader gets formatRelativeDay's.
 */
export function formatRelativeDayShort(at, now = Date.now()) {
  return relativeDay(at, now, SHORT_RELATIVE_WORDS);
}

function relativeDay(at, now, words) {
  const days = calendarDaysBetween(at, now);

  if (days === null) {
    return "";
  }

  if (days <= 0) {
    return t("time.today");
  }

  if (days === 1) {
    return t("time.yesterday");
  }

  if (days < 7) {
    return t(words.days, { count: days });
  }

  if (days < 31) {
    return t(words.weeks, { count: Math.floor(days / 7) });
  }

  return t(words.months, { count: Math.max(1, Math.floor(days / 30)) });
}

export function formatTimeAgo(value) {
  const timestamp = value ? new Date(value).getTime() : NaN;

  if (!Number.isFinite(timestamp)) {
    return t("time.justNow");
  }

  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));

  if (elapsedSeconds < 60) {
    return t("time.justNow");
  }

  const elapsedMinutes = Math.floor(elapsedSeconds / 60);

  if (elapsedMinutes < 60) {
    return t("time.minutesAgoShort", { count: elapsedMinutes });
  }

  const elapsedHours = Math.floor(elapsedMinutes / 60);

  if (elapsedHours < 24) {
    return t("time.hoursAgoShort", { count: elapsedHours });
  }

  // BUG-20: past a day this used to say "1d ago" while the records screen said
  // "Yesterday" about the same event. One vocabulary, and the day boundary is
  // the calendar's rather than a rolling 24 hours.
  return formatRelativeDay(timestamp);
}
