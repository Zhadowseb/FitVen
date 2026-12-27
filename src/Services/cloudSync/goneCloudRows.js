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

/**
 * Which of `cloudIds` are no longer in the cloud. Asks for exactly those: a
 * download is cut off at a number of rows, so not being in it says nothing.
 *
 * `witnessId` is a row the download did return. It is asked for along with
 * them, and an answer without it proves nothing: with an expired session, or
 * as another user, the cloud answers with no rows and no error. Without a
 * witness, or if a request fails, nothing counts as gone.
 */
export async function findGoneCloudIds(db, { tableName, userId, cloudIds, witnessId }) {
  const key = `${userId}|${tableName}`;
  const existing = knownToExist.get(key) ?? new Set();
  const unknown = [...new Set(cloudIds)].filter((id) => !existing.has(id));
  const gone = new Set();

  if (!unknown.length || witnessId === null) {
    return gone;
  }

  knownToExist.set(key, existing);

  for (let start = 0; start < unknown.length; start += IDS_PER_REQUEST) {
    const asked = unknown.slice(start, start + IDS_PER_REQUEST);
    const { data, error } = await supabase
      .from(tableName)
      .select("id")
      .eq("user_id", userId)
      .in("id", [witnessId, ...asked]);
    const found = new Set((data ?? []).map((row) => normalizeOptionalInteger(row.id, null)));

    if (error || !found.has(witnessId) || (await getAuthenticatedUserId(db)) !== userId) {
      return new Set();
    }

    for (const id of asked) {
      (found.has(id) ? existing : gone).add(id);
    }
  }

  return gone;
}
