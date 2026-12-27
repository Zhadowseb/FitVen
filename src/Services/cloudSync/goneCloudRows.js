// Cloud rows that are gone although this phone has not been told of a delete.
//
// An older build let a new workout share the cloud row of an old one. When the
// old one was deleted the row went with it, and the new one was left on the
// phone alone, marked as uploaded. Such a row goes up again as a new one.
//
// A row that is there but marked as deleted is not gone: that is a delete from
// another phone. But a delete also takes the row outright when no other phone
// has told the cloud that it holds it, and a phone only tells for exercises and
// sets when it downloads them all. So with two phones a gone row is as a rule
// one that was deleted on the other, and it must not come back. It goes up again
// when that cannot be it: no other phone has been signed in, something is still
// there under it, or the row was in another's place. In doubt it is left as it
// was: here, and not in the cloud.
import { supabase } from "@database/supaBaseClient";
import { cloudRowRepository } from "@repository";
import { getStableSyncDeviceId } from "@utils/deviceIdentity";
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
async function findGoneCloudIds(db, { cloudIds, ...where }) {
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

// The ones left in doubt, so that they are asked for once. Until the app closes.
const leftAlone = new Map();

/** Whether another phone has told the cloud that it holds some of the user's rows, or null. */
async function hasOtherPhone(userId) {
  const { data, error } = await supabase
    .from("sync_local_watchers")
    .select("device_id")
    .eq("user_id", userId)
    .neq("device_id", await getStableSyncDeviceId())
    .limit(1);

  return error ? null : data.length > 0;
}

/** The ones of `cloudIds` that still have rows under them: a delete takes those first. */
async function findWithRowsUnder({ tableName, userId, cloudIds }) {
  const link = cloudRowRepository.getChildLink(tableName);

  if (!link || !cloudIds.length) {
    return new Set();
  }

  const { data, error } = await supabase
    .from(link.tableName)
    .select(`${link.foreignKey}, is_deleting, deleted_at`)
    .eq("user_id", userId)
    .in(link.foreignKey, cloudIds);

  return new Set(
    (error ? [] : data ?? [])
      .filter((row) => !row.is_deleting && !row.deleted_at)
      .map((row) => normalizeOptionalInteger(row[link.foreignKey], null))
  );
}

/**
 * The rows that go up again, of `candidates`: a Map from the id of a row here
 * to the id of its cloud row. -> ids of rows here.
 */
export async function findRowsToSendAgain(db, { candidates, ...where }) {
  const key = `${where.userId}|${where.tableName}`;
  const left = leftAlone.get(key) ?? new Set();
  const asked = [...candidates].filter(([, cloudId]) => !left.has(cloudId));
  const gone = await findGoneCloudIds(db, {
    ...where,
    cloudIds: asked.map(([, cloudId]) => cloudId),
  });
  const localIds = asked.filter(([, cloudId]) => gone.has(cloudId)).map(([localId]) => localId);

  if (!localIds.length) {
    return [];
  }

  const isOtherPhone = await hasOtherPhone(where.userId);

  if (!isOtherPhone) {
    return isOtherPhone === null ? [] : localIds;
  }

  const sendAgain = [];

  leftAlone.set(key, left);

  for (let start = 0; start < localIds.length; start += IDS_PER_REQUEST) {
    const some = localIds.slice(start, start + IDS_PER_REQUEST);
    const inOthersPlace = await cloudRowRepository.getRowsInOthersPlace(db, where.tableName, some);
    const withRowsUnder = await findWithRowsUnder({
      ...where,
      cloudIds: some.map((localId) => candidates.get(localId)),
    });

    for (const localId of some) {
      if (inOthersPlace.includes(localId) || withRowsUnder.has(candidates.get(localId))) {
        sendAgain.push(localId);
      } else {
        left.add(candidates.get(localId));
      }
    }
  }

  return sendAgain;
}
