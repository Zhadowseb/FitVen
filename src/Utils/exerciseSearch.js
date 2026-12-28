// A search in a list of exercises: which ones have the words in them, and the likeliest
// first. "squat" is Squat before it is Banded Squat.

const fold = (text) => String(text ?? "").trim().toLocaleLowerCase();
const nameAndNickname = (exercise) => [exercise?.exercise_name, exercise?.nickname];

const EXACT = 0;
const STARTS = 1;
const CONTAINS = 2;
const NO_MATCH = 3;

function matchOf(name, wanted) {
  if (name === wanted) return EXACT;
  if (name.startsWith(wanted)) return STARTS;

  return name.includes(wanted) ? CONTAINS : NO_MATCH;
}

/**
 * The rows that match `query`: the exact name first, then the names that start with it,
 * then the ones that have it somewhere. Inside each they keep the order they came in, so
 * a list sorts them its own way - favourites first, say - before it asks here.
 *
 * `namesOf` is every name a row can be found by, and the best of them decides. A list that
 * shows a name in the person's language gives both that and the stored one.
 * Without a query it is `rows` itself.
 */
export function rankExerciseSearch(rows, query, namesOf = nameAndNickname) {
  const wanted = fold(query);

  if (!wanted) return rows;

  const found = [[], [], []];

  for (const row of rows) {
    found[Math.min(...namesOf(row).map((name) => matchOf(fold(name), wanted)))]?.push(row);
  }

  return found.flat();
}
