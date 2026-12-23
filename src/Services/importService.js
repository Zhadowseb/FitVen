// Import with AI: a program, workouts or history from a pasted text, a file or
// a photo. The cloud half is the edge function `import-fitven`; the contract
// between the parts is docs/AI-IMPORT.md. The consent is Ask FitVen's
// (askService.getAskConsent / setAskConsent).
//
// Nothing here throws at the screen. A call that fails answers { code } - the
// codes of Utils/aiImport.js IMPORT_ERROR_CODES - and the screen says it in
// words (importMessageFor).
//
// The AI writes nothing. parseImport only reads; saveImport writes, when the
// person presses Save, in one transaction - all of it or none of it - and the
// sync goes after, once, through the queue every other upload uses.
import * as DocumentPicker from "expo-document-picker";
import * as FileSystem from "expo-file-system/legacy";
import * as ImagePicker from "expo-image-picker";

import { supabase } from "@database/supaBaseClient";
import { programRepository, weightliftingRepository, workoutRepository } from "@repository";
import {
  IMPORT_FUNCTION,
  MAX_IMAGE_BYTES,
  MAX_TEXT_LENGTH,
  PARSE_TIMEOUT_MS,
  QUICK_TIMEOUT_MS,
  STRENGTH_WORKOUT_TYPE,
  base64Bytes,
  buildParseBody,
  buildProgramPayload,
  classifyImportFailure,
  classifyPickedFile,
  createCatalogMatcher,
  expandImportSets,
  isoToAppDate,
  normalizeImportResult,
  normalizeImportSource,
  normalizeImportUsage,
  visibleColumnsFor,
  weekdayOf,
} from "@utils/aiImport";
import { looksOffline } from "@utils/askResponse";
import { formatDate, parseCustomDate } from "@utils/dateUtils";
import { STARTED_FROM } from "@utils/startedFrom";
import * as programService from "./programService";
import { importProgramPayload } from "./programTransferService";
import { withTransaction } from "./shared";
import { enqueueSync } from "./syncScheduler";
import * as workoutService from "./workoutService";

/* ---------------------------------------------------------------- the call -- */

async function readFailureBody(response) {
  try {
    const text = await response.text();

    return text ? JSON.parse(text) : null;
  } catch {
    return null;
  }
}

async function failureFromInvokeError(error, timedOut) {
  if (error?.context && typeof error.context.text === "function") {
    return classifyImportFailure({
      status: error.context.status ?? null,
      body: await readFailureBody(error.context),
    });
  }

  if (timedOut) {
    return { code: "error" };
  }

  if (error?.name === "FunctionsRelayError") {
    return { code: "unavailable" };
  }

  return looksOffline(error) || error?.name === "AbortError" ? { code: "offline" } : { code: "error" };
}

async function callFunction(body, timeoutMs) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const { data, error } = await supabase.functions.invoke(IMPORT_FUNCTION, {
      body,
      signal: controller.signal,
    });

    return error ? await failureFromInvokeError(error, timedOut) : { data };
  } catch (error) {
    return await failureFromInvokeError(error, timedOut);
  } finally {
    clearTimeout(timer);
  }
}

/** This month's imports. -> { usage } | { code } */
export async function getImportUsage() {
  const result = await callFunction({ action: "usage" }, QUICK_TIMEOUT_MS);

  if (result.code) {
    return result;
  }

  const usage = normalizeImportUsage(result.data?.usage);

  return usage ? { usage } : { code: "error" };
}

/**
 * Reads `input` ({ kind: "text", text } or { kind: "file", mediaType, data })
 * with the AI. A text that is only an address is opened by the function, and
 * `source` is the page it read. Uses one of the month's imports, given back by
 * the function when it finds nothing it can use.
 * -> { result, usage, source } | { code, usage? }
 */
export async function parseImport(input, { language = "en", now = new Date() } = {}) {
  const body = buildParseBody({ input, now, language });

  if (!body) {
    return { code: "bad_request" };
  }

  const response = await callFunction(body, PARSE_TIMEOUT_MS);

  if (response.code) {
    return response;
  }

  const result = normalizeImportResult(response.data?.result);

  return result
    ? { result, usage: normalizeImportUsage(response.data?.usage), source: normalizeImportSource(response.data?.source) }
    : { code: "unreadable" };
}

/* ------------------------------------------------------------ the picking -- */

/**
 * A file from the phone. CSV and text files are read here and sent as text;
 * a PDF, a picture, a Word file or a workbook is sent as it is.
 * -> { input, name } | { canceled: true }
 *    | { error: "type" | "size" | "excel" | "word" | "tooLong" | "read" }
 */
export async function pickImportFile() {
  const picked = await DocumentPicker.getDocumentAsync({
    type: ["application/pdf", "image/*", "text/*", "*/*"],
    copyToCacheDirectory: true,
    multiple: false,
  });

  if (picked.canceled) {
    return { canceled: true };
  }

  const asset = picked.assets?.[0];
  const kind = classifyPickedFile({ name: asset?.name, mimeType: asset?.mimeType, size: asset?.size });

  if (kind.error) {
    return { error: kind.error };
  }

  try {
    if (kind.kind === "text") {
      const text = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.UTF8 });
      const trimmed = text.replace(/^\uFEFF/, "").trim();

      if (!trimmed) {
        return { error: "read" };
      }

      // Cut silently, it would import part of someone's history as if it
      // were all of it.
      if (trimmed.length > MAX_TEXT_LENGTH) {
        return { error: "tooLong" };
      }

      return { input: { kind: "text", text: trimmed }, name: asset.name ?? null };
    }

    const data = await FileSystem.readAsStringAsync(asset.uri, { encoding: FileSystem.EncodingType.Base64 });
    const checked = classifyPickedFile({ name: asset.name, mimeType: kind.mediaType, size: base64Bytes(data) });

    if (checked.error) {
      return { error: checked.error };
    }

    return { input: { kind: "file", mediaType: kind.mediaType, data }, name: asset.name ?? null };
  } catch (error) {
    console.warn("Could not read the file to import:", error?.name ?? "error");

    return { error: "read" };
  }
}

/**
 * A photo or screenshot from the library, as a JPEG small enough to send.
 * -> { input, name } | { canceled: true } | { error: "permission" | "size" | "read" }
 */
export async function pickImportPhoto() {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();

  if (!permission.granted) {
    return { error: "permission" };
  }

  const picked = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    quality: 0.5,
    base64: true,
  });

  if (picked.canceled) {
    return { canceled: true };
  }

  const asset = picked.assets?.[0];

  if (!asset?.base64) {
    return { error: "read" };
  }

  if (base64Bytes(asset.base64) > MAX_IMAGE_BYTES) {
    return { error: "size" };
  }

  const mediaType = asset.mimeType === "image/png" || asset.mimeType === "image/webp" ? asset.mimeType : "image/jpeg";

  return { input: { kind: "file", mediaType, data: asset.base64 }, name: asset.fileName ?? null };
}

/* ------------------------------------------------------------- the saving -- */

/** The catalog names, for the preview to mark the exercises the app has. */
export async function loadCatalogMatcher(db) {
  try {
    return createCatalogMatcher(await weightliftingRepository.getExerciseStorage(db));
  } catch {
    return createCatalogMatcher([]);
  }
}

function syncAfterSaving(db) {
  enqueueSync(() => programService.pushDirtyStrengthHierarchyWithCloud(db)).catch((error) => {
    console.warn("Sync after an import failed:", error);
  });
}

async function findOrCreateStandaloneDay(db, date) {
  const appDate = formatDate(date);
  const existing = await programRepository.getStandaloneDayByDate(db, { date: appDate });

  if (existing?.day_id) {
    return existing.day_id;
  }

  const created = await programRepository.insertDay(db, {
    microcycleId: null,
    programId: null,
    weekday: weekdayOf(date),
    date: appDate,
  });

  return created.lastInsertRowId;
}

// One workout, its exercises and its sets, on a day of its own (no program).
// History is saved done, set by set; a workout to do later is not.
async function insertStandaloneWorkout(db, { date, workout, unit, done, matchName }) {
  const dayId = await findOrCreateStandaloneDay(db, date);
  const created = await programRepository.createWorkout(db, {
    date: formatDate(date),
    dayId,
    workoutType: STRENGTH_WORKOUT_TYPE,
    label: workout.label,
    startedFrom: STARTED_FROM.OTHER,
  });
  const workoutId = created.lastInsertRowId;

  for (const [index, exercise] of workout.exercises.entries()) {
    const setRows = expandImportSets(exercise.sets, unit);
    const createdExercise = await weightliftingRepository.createExercise(db, {
      workoutId,
      exerciseName: matchName(exercise.name).name,
      sets: setRows.length,
      visibleColumns: visibleColumnsFor(setRows),
      note: exercise.note,
      done: done ? 1 : 0,
      exerciseOrder: index + 1,
      weightMode: exercise.weight_mode,
    });

    for (const row of setRows) {
      await weightliftingRepository.createSet(db, {
        setNumber: row.set_number,
        exerciseId: createdExercise.lastInsertRowId,
        rpe: row.rpe,
        weight: row.weight,
        rmPercentage: row.rm_percentage,
        reps: row.reps,
        done: done ? 1 : 0,
        setType: row.set_type,
        amrap: row.amrap,
      });
    }
  }

  if (done) {
    await workoutRepository.updateWorkoutDone(db, { workoutId, done: true });
  }

  return dayId;
}

/**
 * Saves what the import found.
 *   program  -> a draft program starting on `startDate` (next Monday when not
 *               given), on the Programs page
 *   workouts -> workouts to do, on today
 *   history  -> done workouts, each on its own day
 * -> { kind, programId?, programName?, count }
 */
export async function saveImport(db, result, { now = new Date(), startDate = null } = {}) {
  const matchName = await loadCatalogMatcher(db);

  if (result.kind === "program") {
    const saved = await importProgramPayload(
      db,
      buildProgramPayload(result, { matchName, ...(startDate ? { startDate } : {}) })
    );

    syncAfterSaving(db);

    return { kind: "program", programId: saved.programId, programName: saved.programName, count: 1 };
  }

  const entries =
    result.kind === "history"
      ? result.history.map((entry) => ({ date: parseCustomDate(isoToAppDate(entry.date)), workout: entry.workout, done: true }))
      : result.workouts.map((workout) => ({ date: now, workout, done: false }));

  if (!entries.length) {
    return { kind: result.kind, count: 0 };
  }

  await withTransaction(db, async () => {
    const dayIds = new Set();

    for (const entry of entries) {
      dayIds.add(
        await insertStandaloneWorkout(db, {
          date: entry.date,
          workout: entry.workout,
          unit: result.unit,
          done: entry.done,
          matchName,
        })
      );
    }

    for (const dayId of dayIds) {
      await workoutService.refreshWorkoutHierarchyCompletionByIds(db, { dayId });
    }
  });

  syncAfterSaving(db);

  return { kind: result.kind, count: entries.length };
}
