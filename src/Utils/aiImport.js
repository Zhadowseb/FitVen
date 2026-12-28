// Import with AI: the rules with no phone in them, so Node can test them
// (scripts/test-ai-import.js). The contract with the edge function
// `import-fitven` is docs/AI-IMPORT.md; Services/importService.js does the
// picking, the call and the saving with what is here.
//
// What comes back from the function has already been checked there (sizes,
// numbers, dates). It is checked again here only as far as drawing and saving
// it must not crash on a field of the wrong type.
import { formatDate } from "./dateUtils";
import { normalizeSetDecimal } from "./setDecimals";
import { amrapFlagFor } from "./setTypes";
import { STARTED_FROM } from "./startedFrom";

export const IMPORT_FUNCTION = "import-fitven";

// The function's own limits (supabase/functions/import-fitven/request.ts),
// kept here so a file that is too big is refused before it is sent.
export const MAX_TEXT_LENGTH = 30000;
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_OFFICE_BYTES = 5 * 1024 * 1024;
export const MAX_LINK_LENGTH = 2000;
export const MAX_IMAGE_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);

// The function may take up to 140 s (a long program, read with thinking); the
// app waits longer than that, so it never gives up on an import the function
// then finishes and counts.
export const PARSE_TIMEOUT_MS = 160000;
export const QUICK_TIMEOUT_MS = 15000;

export const STRENGTH_WORKOUT_TYPE = "Resistance";
export const LB_TO_KG = 0.45359237;

const IMAGE_TYPES = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};
// Read by the edge function, which takes the text out of them. A workbook or a
// document with macros is the same file; the macros are never looked at.
export const WORD_TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const SHEET_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const OFFICE_EXTENSIONS = { docx: WORD_TYPE, docm: WORD_TYPE, xlsx: SHEET_TYPE, xlsm: SHEET_TYPE };
// Older or other formats, refused with what to save them as.
const OTHER_SHEETS = ["xls", "xlsb", "ods", "numbers"];
const OTHER_DOCUMENTS = ["doc", "odt", "rtf", "pages"];
const TEXT_EXTENSIONS = ["csv", "tsv", "txt", "text", "md"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const IMPORT_ERROR_CODES = [
  "offline",
  "unauthorized",
  "bad_request",
  "consent_required",
  "quota_exceeded",
  "too_long",
  "unreadable",
  "file_type",
  "link_refused",
  "link_login",
  "link_empty",
  "link_failed",
  "link_too_long",
  "provider_error",
  "unavailable",
  "error",
];

const CODE_BY_STATUS = {
  400: "bad_request",
  401: "unauthorized",
  403: "consent_required",
  422: "unreadable",
  429: "quota_exceeded",
  502: "provider_error",
  503: "unavailable",
};

/* -------------------------------------------------------------- the input -- */

function extensionOf(name) {
  const match = typeof name === "string" ? /\.([A-Za-z0-9]+)$/.exec(name.trim()) : null;

  return match ? match[1].toLowerCase() : "";
}

/**
 * What a picked file is to the import: read as text on the phone (CSV, plain
 * text), sent as a file (PDF, a picture, Word, Excel), or refused.
 * -> { kind: "text" } | { kind: "file", mediaType } | { error: "type" | "size" | "excel" | "word" }
 */
export function classifyPickedFile({ name = "", mimeType = "", size = null } = {}) {
  const extension = extensionOf(name);
  const type = typeof mimeType === "string" ? mimeType.toLowerCase() : "";
  const bytes = Number(size);

  // The name decides before the label: a CSV is often labelled
  // application/vnd.ms-excel, by Windows and some mail apps.
  const officeType =
    OFFICE_EXTENSIONS[extension] ?? (extension ? null : [WORD_TYPE, SHEET_TYPE].find((candidate) => candidate === type));

  if (officeType) {
    return Number.isFinite(bytes) && bytes > MAX_OFFICE_BYTES ? { error: "size" } : { kind: "file", mediaType: officeType };
  }

  if (extension !== "csv") {
    if (OTHER_SHEETS.includes(extension) || type.includes("spreadsheet") || type.includes("excel")) {
      return { error: "excel" };
    }

    if (OTHER_DOCUMENTS.includes(extension) || type.includes("msword") || type.includes("wordprocessing") || type.includes("rtf")) {
      return { error: "word" };
    }
  }

  if (extension === "pdf" || type === "application/pdf") {
    return Number.isFinite(bytes) && bytes > MAX_PDF_BYTES ? { error: "size" } : { kind: "file", mediaType: "application/pdf" };
  }

  const imageType = IMAGE_TYPES[extension] ?? Object.values(IMAGE_TYPES).find((candidate) => candidate === type);

  if (imageType) {
    return Number.isFinite(bytes) && bytes > MAX_IMAGE_BYTES ? { error: "size" } : { kind: "file", mediaType: imageType };
  }

  if (TEXT_EXTENSIONS.includes(extension) || type.startsWith("text/")) {
    // A text file is read and cut to the text limit; a huge one is not read at all.
    return Number.isFinite(bytes) && bytes > MAX_PDF_BYTES ? { error: "size" } : { kind: "text" };
  }

  return { error: "type" };
}

/**
 * The address when the pasted text is one and nothing else, else null. http is
 * made https - the function opens nothing else - and "www.x.dk" gets it.
 */
export function linkOf(text) {
  const value = typeof text === "string" ? text.trim().replace(/^<(.*)>$/, "$1") : "";

  if (!value || value.length > MAX_LINK_LENGTH || /\s/.test(value)) {
    return null;
  }

  const match = /^(?:https?:\/\/|(?=www\.))([^/?#]+\.[^/?#]+.*)$/i.exec(value);

  return match ? `https://${match[1]}` : null;
}

/** Base64 -> how many bytes it holds, without decoding it. */
export function base64Bytes(data) {
  if (typeof data !== "string") {
    return 0;
  }

  const clean = data.replace(/\s+/g, "");
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;

  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

/** -> the body of a `parse` request, or null when there is nothing to send. */
export function buildParseBody({ input, now = new Date(), language = "en" }) {
  const localDate = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");
  const context = { localDate, language: typeof language === "string" ? language.slice(0, 2) : "en" };

  if (input?.kind === "text") {
    const text = typeof input.text === "string" ? input.text.trim() : "";
    const url = linkOf(text);

    if (url) {
      return { action: "parse", input: { kind: "link", url }, context };
    }

    return text ? { action: "parse", input: { kind: "text", text: text.slice(0, MAX_TEXT_LENGTH) }, context } : null;
  }

  if (input?.kind === "file" && typeof input.data === "string" && input.data) {
    return { action: "parse", input: { kind: "file", mediaType: input.mediaType, data: input.data }, context };
  }

  return null;
}

/* ------------------------------------------------------------ the answer -- */

function count(value) {
  const number = Number(value);

  return Number.isFinite(number) && number >= 0 ? Math.floor(number) : null;
}

/**
 * { month, used, limit, left } or null. `available` false is a month with no
 * more imports in it though the count has some left - what they may cost is
 * used up. The person is told the same: none left, new ones on the 1st.
 */
export function normalizeImportUsage(raw) {
  const used = count(raw?.used);
  const limit = count(raw?.limit);

  if (typeof raw?.month !== "string" || used === null || limit === null) {
    return null;
  }

  return { month: raw.month, used, limit, left: raw.available === false ? 0 : Math.max(limit - used, 0) };
}

/** A failed call, as one of IMPORT_ERROR_CODES (+ usage for quota_exceeded). */
export function classifyImportFailure({ status = null, body = null, offline = false } = {}) {
  if (offline) {
    return { code: "offline" };
  }

  const named = typeof body?.error === "string" ? body.error : null;
  const code = IMPORT_ERROR_CODES.includes(named) ? named : CODE_BY_STATUS[Number(status)] ?? "error";

  return code === "quota_exceeded" ? { code, usage: normalizeImportUsage(body?.usage) } : { code };
}

/** What the screen says for a code, and whether trying again makes sense. */
export function importMessageFor(code) {
  switch (code) {
    case "offline":
      return { messageKey: "aiImport.error.offline", canRetry: true };
    case "unauthorized":
      return { messageKey: "aiImport.error.unauthorized", canRetry: false };
    case "consent_required":
      return { messageKey: "aiImport.error.consent", canRetry: false };
    case "quota_exceeded":
      return { messageKey: "aiImport.error.quota", canRetry: false };
    case "too_long":
      return { messageKey: "aiImport.error.tooLong", canRetry: false };
    case "unreadable":
    case "bad_request":
      return { messageKey: "aiImport.error.unreadable", canRetry: false };
    case "file_type":
      return { messageKey: "aiImport.error.fileType", canRetry: false };
    case "link_refused":
      return { messageKey: "aiImport.error.linkRefused", canRetry: false };
    case "link_login":
      return { messageKey: "aiImport.error.linkLogin", canRetry: false };
    case "link_empty":
      return { messageKey: "aiImport.error.linkEmpty", canRetry: false };
    case "link_failed":
      return { messageKey: "aiImport.error.linkFailed", canRetry: true };
    case "link_too_long":
      return { messageKey: "aiImport.error.linkTooLong", canRetry: false };
    case "unavailable":
      return { messageKey: "aiImport.error.unavailable", canRetry: true };
    default:
      return { messageKey: "aiImport.error.generic", canRetry: true };
  }
}

/** Which page was read ("example.com/program"), or null. */
export function normalizeImportSource(raw) {
  return typeof raw === "string" && raw.trim() ? raw.trim().slice(0, 120) : null;
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function cleanText(value, max) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function cleanNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function normalizeSet(raw) {
  return {
    count: Math.min(Math.max(Math.trunc(cleanNumber(raw?.count) ?? 1), 1), 20),
    reps: cleanNumber(raw?.reps),
    weight: cleanNumber(raw?.weight),
    percent_1rm: cleanNumber(raw?.percent_1rm),
    rpe: cleanNumber(raw?.rpe),
    warmup: raw?.warmup === true,
    amrap: raw?.amrap === true,
  };
}

function normalizeWorkout(raw) {
  const exercises = list(raw?.exercises)
    .map((exercise) => ({
      name: cleanText(exercise?.name, 80),
      weight_mode: exercise?.weight_mode === "per_side" ? "per_side" : "total",
      note: cleanText(exercise?.note, 300) || null,
      sets: list(exercise?.sets).map(normalizeSet),
    }))
    .filter((exercise) => exercise.name && exercise.sets.length > 0);

  return exercises.length ? { label: cleanText(raw?.label, 60) || "Workout", exercises } : null;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The function's `result`, safe to draw and save; null if it is not one. */
export function normalizeImportResult(raw) {
  const kind = ["program", "workouts", "history", "none"].includes(raw?.kind) ? raw.kind : null;

  if (!kind) {
    return null;
  }

  const result = {
    kind,
    title: cleanText(raw.title, 120),
    summary: cleanText(raw.summary, 400),
    unit: raw.unit === "lb" ? "lb" : "kg",
    warnings: list(raw.warnings).map((warning) => cleanText(warning, 300)).filter(Boolean).slice(0, 8),
    program: null,
    workouts: [],
    history: [],
  };

  if (kind === "program") {
    const blocks = list(raw.program?.blocks)
      .map((block) => ({
        focus: cleanText(block?.focus, 60) || null,
        weeks: list(block?.weeks)
          .map((week) => ({
            repeat: Math.min(Math.max(Math.trunc(cleanNumber(week?.repeat) ?? 1), 1), 12),
            days: list(week?.days)
              .filter((day) => WEEKDAYS.includes(day?.weekday))
              .map((day) => ({
                weekday: day.weekday,
                workouts: list(day.workouts).map(normalizeWorkout).filter(Boolean),
              }))
              .filter((day) => day.workouts.length > 0),
          })),
      }))
      .filter((block) => block.weeks.length > 0);

    if (!blocks.length) {
      return null;
    }

    result.program = { name: cleanText(raw.program?.name, 80) || result.title, blocks };
  } else if (kind === "workouts") {
    result.workouts = list(raw.workouts).map(normalizeWorkout).filter(Boolean);

    if (!result.workouts.length) {
      return null;
    }
  } else if (kind === "history") {
    result.history = list(raw.history)
      .map((entry) => {
        const workout = normalizeWorkout(entry?.workout);

        return workout && ISO_DAY.test(entry?.date ?? "") ? { date: entry.date, workout } : null;
      })
      .filter(Boolean);

    if (!result.history.length) {
      return null;
    }
  }

  return result;
}

/* ------------------------------------------------------------ the preview -- */

function countWorkout(workout) {
  return workout.exercises.reduce(
    (totals, exercise) => ({
      exercises: totals.exercises + 1,
      sets: totals.sets + exercise.sets.reduce((sum, set) => sum + set.count, 0),
    }),
    { exercises: 0, sets: 0 }
  );
}

/**
 * The numbers the preview shows: { weeks, workouts, exercises, sets,
 * firstDate, lastDate }. A program's repeated weeks are counted as weeks.
 */
export function describeImport(result) {
  const totals = { weeks: 0, workouts: 0, exercises: 0, sets: 0, firstDate: null, lastDate: null };
  const add = (workout, times = 1) => {
    const counted = countWorkout(workout);

    totals.workouts += times;
    totals.exercises += counted.exercises * times;
    totals.sets += counted.sets * times;
  };

  if (result?.kind === "program") {
    for (const block of result.program.blocks) {
      for (const week of block.weeks) {
        totals.weeks += week.repeat;

        for (const day of week.days) {
          day.workouts.forEach((workout) => add(workout, week.repeat));
        }
      }
    }
  } else if (result?.kind === "workouts") {
    result.workouts.forEach((workout) => add(workout));
  } else if (result?.kind === "history") {
    result.history.forEach((entry) => add(entry.workout));
    totals.firstDate = result.history.reduce((first, entry) => (!first || entry.date < first ? entry.date : first), null);
    totals.lastDate = result.history.reduce((last, entry) => (!last || entry.date > last ? entry.date : last), null);
  }

  return totals;
}

/** The workouts the preview lists: a program's first week, else all of them. */
export function previewWorkouts(result) {
  if (result?.kind === "program") {
    const week = result.program.blocks[0]?.weeks[0];

    return (week?.days ?? []).flatMap((day) => day.workouts.map((workout) => ({ weekday: day.weekday, workout })));
  }

  if (result?.kind === "workouts") {
    return result.workouts.map((workout) => ({ workout }));
  }

  if (result?.kind === "history") {
    return [...result.history].reverse().map((entry) => ({ date: entry.date, workout: entry.workout }));
  }

  return [];
}

/* ------------------------------------------------------- names and units -- */

// "Barbell Bench-Press" and "barbell bench press" are the same name.
function nameKey(name) {
  return String(name ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function singular(key) {
  return key
    .split(" ")
    .map((word) => (word.length >= 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word))
    .join(" ");
}

/**
 * A function from an imported exercise name to the name to save it under:
 * the catalog's own spelling when one of its names (or nicknames) is the
 * same, without regard to case, hyphens or a plural s; else the name as the
 * import has it. `rows` are { exercise_name, nickname }.
 * -> (name) => { name, known }
 */
export function createCatalogMatcher(rows) {
  const byKey = new Map();
  const remember = (key, name) => {
    if (key && !byKey.has(key)) {
      byKey.set(key, name);
    }
  };

  for (const row of list(rows)) {
    const name = typeof row?.exercise_name === "string" ? row.exercise_name : row?.name;

    if (typeof name !== "string" || !name.trim()) {
      continue;
    }

    remember(nameKey(name), name);
    remember(singular(nameKey(name)), name);

    if (typeof row?.nickname === "string" && row.nickname.trim()) {
      remember(nameKey(row.nickname), name);
    }
  }

  return (name) => {
    const key = nameKey(name);
    const found = byKey.get(key) ?? byKey.get(singular(key));

    return found ? { name: found, known: true } : { name: String(name ?? "").trim(), known: false };
  };
}

/** A weight in the import's unit, in kilograms with two decimals at most. */
export function toKilograms(weight, unit) {
  if (typeof weight !== "number" || !Number.isFinite(weight)) {
    return null;
  }

  // A pound weight lands on the nearest 0.25 kg: 225 lb is 102 kg, not 102.06.
  return unit === "lb" ? normalizeSetDecimal(Math.round(weight * LB_TO_KG * 4) / 4) : normalizeSetDecimal(weight);
}

/**
 * One row per set, as the app stores them: a set with count 4 becomes four.
 * -> [{ set_number, reps, weight, rm_percentage, rpe, set_type, amrap }]
 */
export function expandImportSets(sets, unit) {
  const rows = [];

  for (const set of list(sets)) {
    for (let index = 0; index < set.count; index += 1) {
      const setType = set.warmup ? "warmup" : set.amrap ? "amrap" : "working";

      rows.push({
        set_number: rows.length + 1,
        reps: set.reps === null ? null : Math.round(set.reps),
        weight: toKilograms(set.weight, unit),
        // The app keeps whole percentages.
        rm_percentage: set.percent_1rm === null ? null : Math.round(set.percent_1rm),
        rpe: set.rpe === null ? null : normalizeSetDecimal(set.rpe),
        set_type: setType,
        amrap: amrapFlagFor(setType),
      });
    }
  }

  return rows;
}

/** The exercise's columns: RPE and % of 1RM shown when the import has them. */
export function visibleColumnsFor(setRows) {
  return JSON.stringify({
    note: false,
    rest: true,
    set: true,
    reps: true,
    rpe: setRows.some((row) => row.rpe !== null),
    rm_percentage: setRows.some((row) => row.rm_percentage !== null),
    weight: true,
    done: true,
  });
}

/* ------------------------------------------------------------ the dates -- */

/** "2026-12-03" -> "03.12.2026", the app's own way of writing a day. */
export function isoToAppDate(iso) {
  const [year, month, day] = String(iso).split("-");

  return `${day}.${month}.${year}`;
}

/** The Monday a draft program starts on: today if it is one, else the next. */
export function nextMonday(now = new Date()) {
  const date = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const daysAhead = (8 - date.getDay()) % 7;

  date.setDate(date.getDate() + daysAhead);

  return date;
}

export function weekdayOf(date) {
  return WEEKDAYS[(date.getDay() + 6) % 7];
}

/* ---------------------------------------------------- a program to save -- */

/**
 * A program from the import as a `fitapp_program` file (the format
 * Services/programTransferService.js reads and writes), so it is saved the way
 * a shared program is: a draft that starts on `startDate` (a Monday), each
 * block a block, each week seven days, the repeats written out.
 */
export function buildProgramPayload(result, { startDate = nextMonday(), matchName = null } = {}) {
  const program = result.program;
  const match = matchName ?? ((name) => ({ name, known: false }));
  const tables = {
    Program: [{ id: 1, program_name: program.name, start_date: formatDate(startDate), status: "NOT_STARTED" }],
    Mesocycle: [],
    Microcycle: [],
    Day: [],
    workout_type_instance: [],
    exercise_instance: [],
    set: [],
  };
  let weekIndex = 0;

  program.blocks.forEach((block, blockIndex) => {
    const mesocycleId = blockIndex + 1;
    let microcycleNumber = 0;

    for (const week of block.weeks) {
      for (let copy = 0; copy < week.repeat; copy += 1) {
        microcycleNumber += 1;

        const microcycleId = tables.Microcycle.length + 1;

        tables.Microcycle.push({ id: microcycleId, mesocycle_id: mesocycleId, microcycle_number: microcycleNumber, done: 0 });

        WEEKDAYS.forEach((weekday, dayIndex) => {
          const date = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + weekIndex * 7 + dayIndex);
          const dayId = tables.Day.length + 1;
          const day = week.days.find((candidate) => candidate.weekday === weekday);

          tables.Day.push({ id: dayId, microcycle_id: microcycleId, weekday, date: formatDate(date), done: 0, is_sick: 0 });

          for (const workout of day?.workouts ?? []) {
            const workoutId = tables.workout_type_instance.length + 1;

            tables.workout_type_instance.push({
              id: workoutId,
              day_id: dayId,
              workout_type: STRENGTH_WORKOUT_TYPE,
              date: formatDate(date),
              label: workout.label,
              done: 0,
              started_from: STARTED_FROM.PROGRAM,
            });

            workout.exercises.forEach((exercise, exerciseIndex) => {
              const exerciseId = tables.exercise_instance.length + 1;
              const setRows = expandImportSets(exercise.sets, result.unit);

              tables.exercise_instance.push({
                id: exerciseId,
                workout_type_instance_id: workoutId,
                exercise_name: match(exercise.name).name,
                exercise_order: exerciseIndex + 1,
                sets: setRows.length,
                visible_columns: visibleColumnsFor(setRows),
                note: exercise.note,
                done: 0,
                weight_mode: exercise.weight_mode,
              });

              for (const row of setRows) {
                tables.set.push({ id: tables.set.length + 1, exercise_instance_id: exerciseId, done: 0, ...row });
              }
            });
          }
        });

        weekIndex += 1;
      }
    }

    tables.Mesocycle.push({
      id: mesocycleId,
      mesocycle_number: mesocycleId,
      weeks: microcycleNumber,
      focus: block.focus,
      done: 0,
    });
  });

  return { export_type: "fitapp_program", export_version: 1, tables };
}
