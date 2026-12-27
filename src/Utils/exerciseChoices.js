// The list somebody picks a card's exercise from, on Home. Pure: the numbers are
// smallCardsService's and the catalog weightliftingService's.
import { exerciseKey } from "./smallCardNumbers";

const same = (left, right) => exerciseKey(left) === exerciseKey(right);

/**
 * -> { withRecord, withoutRecord }, each in order of the name shown. Only an
 * exercise with a record can be picked, and for "My record" only one that is
 * not on Home already. `status` is "chosen", "onHome", "free" or "noRecord".
 */
export function buildExerciseChoices({
  kind,
  exercises,
  catalog = [],
  onHome = [],
  chosen = null,
  query = "",
  nameOf = (name) => name,
}) {
  const rows = new Map();
  const wanted = query.trim().toLocaleLowerCase();

  for (const entry of catalog) {
    const key = exerciseKey(entry?.exercise_name);

    if (key) rows.set(key, { name: entry.exercise_name.trim(), figure: entry, best: null });
  }

  for (const [key, best] of exercises ?? []) {
    const known = rows.get(key);

    rows.set(key, { name: known?.name ?? best.name, figure: known?.figure ?? null, best });
  }

  const statusOf = ({ name, best }) => {
    if (chosen && same(name, chosen)) return "chosen";
    if (!best) return "noRecord";

    return kind === "pr" && onHome.some((item) => item?.kind === "pr" && same(item.exercise, name))
      ? "onHome"
      : "free";
  };
  const shown = [...rows.entries()]
    .map(([key, row]) => ({ key, ...row, label: nameOf(row.name), status: statusOf(row) }))
    .filter(
      ({ label, name }) =>
        !wanted ||
        label.toLocaleLowerCase().includes(wanted) ||
        name.toLocaleLowerCase().includes(wanted)
    )
    .sort((left, right) => left.label.localeCompare(right.label));

  return {
    withRecord: shown.filter((row) => row.best),
    withoutRecord: shown.filter((row) => !row.best),
  };
}
