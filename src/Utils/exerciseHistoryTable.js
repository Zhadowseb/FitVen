// The history of one exercise: the times it was done, newest first, each with
// its sets. The history sheet draws it and the suggested weight step reads it.
//
// Pure, over the rows `getExerciseHistoryPageSets` and
// `getCompletedExerciseHistorySets` return - newest session first, sets in
// order within each - so the arithmetic can be tested
// without a device. The screen only draws what this hands it.

import { resolveSetType } from "./setTypes";
import { toggleWeight, weightModeOf } from "./weightMode";

/**
 * Sessions newest first, each with its sets numbered after the warm-ups are
 * taken out.
 *
 * Warm-ups are left out entirely: they are preparation, and a table of bests
 * whose first two columns are always the lightest sets of the day buries the
 * work. `maxSets` is the widest session among the ones shown - the number of
 * columns - not the sum, because the columns are set numbers.
 *
 * A session left with nothing once its warm-ups are gone is dropped rather
 * than drawn as a row of empty cells.
 */
export function buildExerciseHistoryTable(rows = []) {
  const sessions = [];
  const byId = new Map();

  for (const row of rows) {
    const id = row?.exercise_instance_id;

    if (id === null || id === undefined) {
      continue;
    }

    let session = byId.get(id);

    if (!session) {
      session = {
        id,
        workoutId: row?.workout_id ?? null,
        performedDate: row?.performed_date ?? null,
        performedDateSort: row?.performed_date_sort ?? null,
        // How that session's weights were written (4d): shown as written,
        // with "pr. side" when they were per side.
        weightMode: weightModeOf(row?.weight_mode),
        sets: [],
      };
      byId.set(id, session);
      sessions.push(session);
    }

    const setType = resolveSetType(row);

    if (setType === "warmup") {
      continue;
    }

    const weight = Number(row?.weight);
    const reps = Number(row?.reps);

    if (!Number.isFinite(weight) || !Number.isFinite(reps)) {
      continue;
    }

    session.sets.push({
      setNumber: session.sets.length + 1,
      weight,
      reps,
      setType,
      amrapTarget: setType === "amrap" ? Number(row?.amrap_target) || null : null,
      personalRecord: Number(row?.personal_record) === 1,
    });
  }

  const shown = sessions.filter((session) => session.sets.length > 0);
  const maxSets = shown.reduce(
    (widest, session) => Math.max(widest, session.sets.length),
    0
  );

  return { sessions: shown, maxSets };
}

/**
 * How a cell is coloured. A record outranks the type: the gold is the thing
 * worth seeing, and an AMRAP set that set a record is first of all a record.
 */
export function historyCellTone(set) {
  if (set?.personalRecord) {
    return "record";
  }

  if (set?.setType === "amrap" || set?.setType === "drop") {
    return set.setType;
  }

  return "plain";
}

/**
 * A page added to the sessions already read. A session that is in both - a
 * sync can put a new one in front between two reads, which moves the rest one
 * place back - is kept once.
 */
export function appendHistorySessions(sessions = [], page = []) {
  const known = new Set(sessions.map((session) => session.id));

  return [...sessions, ...page.filter((session) => !known.has(session.id))];
}

/**
 * Last time's last weight, in `weightMode`, for + on an empty set with nothing
 * above it. Sessions are newest first; one done without any weight has nothing
 * to give, so the one before it does. Null when there is none.
 */
export function lastHistoryWeight(sessions, weightMode) {
  for (const session of sessions ?? []) {
    for (let index = session.sets.length - 1; index >= 0; index -= 1) {
      const { weight } = session.sets[index];

      if (weight > 0) {
        return toggleWeight(weight, session.weightMode, weightMode);
      }
    }
  }

  return null;
}

export const HISTORY_CELL_GAP = 6;
const DATE_WIDTH = 74;
const MIN_CELL_WIDTH = 64;
const STACK_FROM_FONT_SCALE = 1.3;

/**
 * How a session is laid out in `width` points with the text `fontScale` times
 * its normal size: the date beside the sets, three to a line - more on a wide
 * screen, fewer when the text no longer fits - and with large text the date on
 * a line of its own above them. Never depends on the weights, so nothing moves
 * when older sessions are read.
 */
export function historyLayout(width, fontScale = 1) {
  const scale = Math.max(1, Number(fontScale) || 1);
  const stacked = scale >= STACK_FROM_FONT_SCALE;
  const dateWidth = stacked ? null : Math.round(DATE_WIDTH * scale);
  const room = Math.max(MIN_CELL_WIDTH, stacked ? width : width - dateWidth - HISTORY_CELL_GAP);
  const fits = Math.floor((room + HISTORY_CELL_GAP) / (MIN_CELL_WIDTH * scale + HISTORY_CELL_GAP));
  const columns = Math.min(Math.max(fits, 1), width >= 520 ? 6 : 3);

  return {
    stacked,
    dateWidth,
    columns,
    cellWidth: Math.floor((room - HISTORY_CELL_GAP * (columns - 1)) / columns),
  };
}
