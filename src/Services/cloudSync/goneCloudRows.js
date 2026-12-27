// Cloud rows that are gone although this phone has not been told of a delete.
//
// An older build let a new workout share the cloud row of an old one. When the
// old one was deleted the row went with it, and the new one was left on the
// phone alone, marked as uploaded. Such a row goes up again as a new one.
//
// A row that is there but marked as deleted is not gone: that is a delete from
// another phone. One that a phone removed outright, as very old builds could,
// looks the same as the fault and comes back. A double is better than a loss.
import { supabase } from "@database/supaBaseClient";
import { normalizeOptionalInteger } from "./cloudSyncFields";
import { getAuthenticatedUserId } from "./syncUser";

// Ids asked for in one request: well under what one answer may carry.
const IDS_PER_REQUEST = 100;

// Rows found to be there, so that an account with more rows than one download
// carries does not ask for the same ones at every sync. Until the app closes.
const knownToExist = new Map();

/** Whether the cloud shows this user's rows now: it has one in some table. */
async function seesUsersRows({ userId, tables }) {
  for (const tableName of tables) {
    const { data, error } = await supabase
      .from(tableName)
      .select("id")
      .eq("user_id", userId)
      .limit(1);

    if (error) {
      return false;
    }

    if (data?.length) {
      return true;
    }
  }

  return false;
}

/**
 * The ones of `cloudIds` that are there, or null when the answer proves nothing.
 *
 * With an expired session, or as another user, the cloud answers with no rows
 * and no error. So a row that is known to be there, one the download did return
 * (`witnessId`), is asked for along with them. Without one, a row from some
 * table must show both before and after the question.
 */
async function askForCloudIds(db, { tableName, userId, cloudIds, witnessId, tables }) {
  if (witnessId === null && !(await seesUsersRows({ userId, tables }))) {
    return null;
  }

  const { data, error } = await supabase
    .from(tableName)
    .select("id")
    .eq("user_id", userId)
    .in("id", witnessId === null ? cloudIds : [witnessId, ...cloudIds]);

  if (error) {
    return null;
  }

  const found = new Set((data ?? []).map((row) => normalizeOptionalInteger(row.id, null)));
  const isAnswered =
    witnessId === null
      ? await seesUsersRows({ userId, tables })
      : found.has(witnessId);

  return isAnswered && (await getAuthenticatedUserId(db)) === userId ? found : null;
}

/**
 * Which of `cloudIds` are no longer in the cloud. Asks for exactly those: a
 * download is cut off at a number of rows, so not being in it says nothing. One
 * that does not come back is asked for once more, all alone, so that no answer
 * can have been cut off. If a request fails, nothing counts as gone.
 *
 * Nor does anything when the cloud has no row at all for this user: that is
 * what a wrong session looks like. The next thing the person logs goes up, and
 * from then on there is a row to tell by.
 */
export async function findGoneCloudIds(db, { cloudIds, ...where }) {
  const key = `${where.userId}|${where.tableName}`;
  const existing = knownToExist.get(key) ?? new Set();
  const unknown = [...new Set(cloudIds)].filter((id) => !existing.has(id));
  const gone = new Set();

  knownToExist.set(key, existing);

  for (let start = 0; start < unknown.length; start += IDS_PER_REQUEST) {
    const asked = unknown.slice(start, start + IDS_PER_REQUEST);
    const found = await askForCloudIds(db, { ...where, cloudIds: asked });

    if (!found) {
      return new Set();
    }

    for (const id of asked) {
      const again = found.has(id)
        ? found
        : await askForCloudIds(db, { ...where, cloudIds: [id], witnessId: null });

      if (!again) {
        return new Set();
      }

      (again.has(id) ? existing : gone).add(id);
    }
  }

  return gone;
}
