// A number in a workbook as the sheet shows it: a date is stored as a count of
// days, 75% as 0.75, and "60 kg" can be the number 60 with a format. Pure.

export type Format =
  | { kind: "general" }
  | {
      kind: "date";
      year: boolean;
      month: boolean;
      day: boolean;
      weekday: boolean;
      time: boolean;
      seconds: boolean;
      elapsed: boolean;
      minutesOnly: boolean;
    }
  | { kind: "number"; min: number; max: number; percent: boolean; before: string; after: string };

const GENERAL: Format = { kind: "general" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// The formats a workbook uses by number, without writing them down.
export const BUILT_IN: Record<number, string> = {
  1: "0",
  2: "0.00",
  3: "#,##0",
  4: "#,##0.00",
  9: "0%",
  10: "0.00%",
  14: "yyyy-m-d",
  15: "d-mmm-yy",
  16: "d-mmm",
  17: "mmm-yy",
  18: "h:mm",
  19: "h:mm:ss",
  20: "h:mm",
  21: "h:mm:ss",
  22: "yyyy-m-d h:mm",
  37: "#,##0",
  38: "#,##0",
  39: "#,##0.00",
  40: "#,##0.00",
  45: "mm:ss",
  46: "[h]:mm:ss",
  47: "mm:ss",
};

export function compileFormat(code: string | undefined): Format {
  if (!code || /^general$/i.test(code) || code.length > 200) {
    return GENERAL;
  }

  // The format's own letters and digits in `core`; its quoted text apart.
  let core = "";
  let before = "";
  let after = "";
  let elapsed = false;
  const literal = (text: string) => {
    if (/[0#?]/.test(core)) after += text;
    else before += text;
  };

  // Only the first part, the one for positive numbers.
  for (let at = 0; at < code.length && code[at] !== ";"; at += 1) {
    const char = code[at];

    if (char === '"') {
      const end = code.indexOf('"', at + 1);

      if (end < 0) return GENERAL;
      literal(code.slice(at + 1, end));
      at = end;
    } else if (char === "\\") {
      literal(code[at + 1] ?? "");
      at += 1;
    } else if (char === "_" || char === "*") {
      at += 1;
    } else if (char === "[") {
      // A colour, a condition, a language - or [h], hours past 24.
      const end = code.indexOf("]", at);

      if (end < 0) return GENERAL;

      if (/^(h+|m+|s+)$/i.test(code.slice(at + 1, end))) {
        elapsed = true;
        core += code.slice(at + 1, end);
      }

      at = end;
    } else if (/[0#?.,%/@a-zA-Z]/.test(char)) {
      core += char;
    } else {
      core += " ";
      literal(char);
    }
  }

  const letters = core.toLowerCase().replace(/s\.0+/g, "s");

  if (/[ymdhs]/.test(letters) && !/[0#?]/.test(letters)) {
    const time = /[hs]/.test(letters);
    const day = /(^|[^d])d{1,2}([^d]|$)/.test(letters);
    const year = letters.includes("y");

    return {
      kind: "date",
      year,
      // An m beside hours or seconds is minutes, unless there is a date too.
      month: letters.includes("m") && (!time || day || year),
      day,
      weekday: letters.includes("ddd"),
      time,
      seconds: letters.includes("s"),
      elapsed,
      minutesOnly: time && !letters.includes("h"),
    };
  }

  const pattern = /[#0?][#0?,]*(?:\.([#0?]*))?/.exec(core);

  if (!pattern || /[/@a-zA-Z]/.test(core)) {
    return GENERAL;
  }

  const decimals = pattern[1] ?? "";

  return {
    kind: "number",
    min: (decimals.match(/0/g) ?? []).length,
    max: Math.min(decimals.length, 10),
    percent: core.includes("%"),
    before,
    after,
  };
}

const two = (value: number) => String(value).padStart(2, "0");

export function formatCell(value: number, format: Format, from1904 = false): string {
  if (!Number.isFinite(value)) {
    return "";
  }

  if (format.kind === "number") {
    const [whole, decimals = ""] = (format.percent ? value * 100 : value).toFixed(format.max).split(".");
    let kept = decimals;

    while (kept.length > format.min && kept.endsWith("0")) {
      kept = kept.slice(0, -1);
    }

    return `${format.before}${whole}${kept ? `.${kept}` : ""}${format.percent ? "%" : ""}${format.after}`.trim();
  }

  if (format.kind === "general" || value < 0 || value > 2_958_465) {
    return String(Number(value.toPrecision(12)));
  }

  const seconds = Math.round(value * 86_400);

  if (format.elapsed || format.minutesOnly) {
    const minutes = Math.floor(seconds / 60);

    return format.minutesOnly
      ? `${minutes}:${two(seconds % 60)}`
      : `${Math.floor(minutes / 60)}:${two(minutes % 60)}${format.seconds ? `:${two(seconds % 60)}` : ""}`;
  }

  // The 1900 calendar has a 29 February 1900 that never was: day 60.
  const epoch = from1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, value < 60 ? 31 : 30);
  const date = new Date(epoch + seconds * 1000);
  const parts: string[] = [];

  if (format.weekday) {
    parts.push(WEEKDAYS[date.getUTCDay()]);
  }

  if (format.year && format.month && format.day) {
    parts.push(date.toISOString().slice(0, 10));
  } else {
    // "8 Oct" is what Excel makes of a rep range typed as 8-10, so a date with
    // no year is written as it is shown, and the prompt knows about it.
    const shown = [
      format.day ? date.getUTCDate() : null,
      format.month ? MONTHS[date.getUTCMonth()] : null,
      format.year ? date.getUTCFullYear() : null,
    ].filter((part) => part !== null);

    if (shown.length) {
      parts.push(shown.join(" "));
    }
  }

  if (format.time) {
    parts.push(
      `${date.getUTCHours()}:${two(date.getUTCMinutes())}${format.seconds ? `:${two(date.getUTCSeconds())}` : ""}`
    );
  }

  return parts.join(" ");
}
