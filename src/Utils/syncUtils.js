let lastIssuedSyncVersion = 0;
const MAX_POSTGRES_INTEGER = 2147483647;
const LIKELY_MILLISECONDS_THRESHOLD = 100000000000;

export const SQLITE_UUID_SQL = `
  lower(hex(randomblob(4))) || '-' ||
  lower(hex(randomblob(2))) || '-' ||
  '4' || substr(lower(hex(randomblob(2))), 2) || '-' ||
  substr('89ab', abs(random()) % 4 + 1, 1) || substr(lower(hex(randomblob(2))), 2) || '-' ||
  lower(hex(randomblob(6)))
`;

export function normalizeSyncId(value) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}

// Whether a row on the phone and a row in the cloud can be the same record,
// judged by their sync ids.
//
// A local id is unique only on the phone that made it. A phone whose
// database started over (a reinstall, the account on a new phone) numbers
// its rows 1, 2, 3 again, and the cloud already holds rows from the old
// database with those numbers in their local_*_id columns. Matching on the
// local id alone made a new exercise take over an old one in the cloud, and
// pulled the old one's sets into the new workout. So a match on a local id
// counts only when the sync ids do not say otherwise: they are equal, or one
// of them is unknown (a row from before rows had sync ids).
export function syncIdsAllowSameRecord(firstSyncId, secondSyncId) {
  const first = normalizeSyncId(firstSyncId);
  const second = normalizeSyncId(secondSyncId);

  return !first || !second || first === second;
}

/**
 * The row a local id matched, or null when its sync id says it is another
 * record. `row` is the matched row (local or cloud); `otherSyncId` is the
 * sync id of the row it is being matched to.
 */
export function acceptLocalIdMatch(row, otherSyncId) {
  if (!row) {
    return null;
  }

  return syncIdsAllowSameRecord(row.sync_id, otherSyncId) ? row : null;
}

// How far sync_version may lie before deleted_at and still be one delete: the
// two are stamped one after the other, and sync_version is in whole seconds.
const CONFIRMED_DELETE_SLACK_SECONDS = 2;

function deletedAtSeconds(row) {
  // Postgres sends microseconds, which not every engine's Date.parse takes.
  const text = String(row?.deleted_at ?? row?.delete_requested_at ?? "").replace(
    /(\.\d{3})\d+/,
    "$1"
  );
  const milliseconds = Date.parse(text);

  return Number.isFinite(milliseconds) ? Math.floor(milliseconds / 1000) : null;
}

/**
 * Whether a cloud row's delete mark says that this very row was deleted.
 *
 * Deleting a row raises its sync_version to the time of the delete. A row can
 * also be marked because of the row it lies under, and that sets deleted_at
 * alone. Such an inherited mark can sit on another record's row: a newer
 * workout may live in an older one's cloud row, with the older one's
 * exercises still under it. So an inherited mark never deletes anything; the
 * parent's own mark does, for the rows a phone knows to be under it.
 */
export function isConfirmedCloudDelete(row) {
  const deletedAt = deletedAtSeconds(row);

  return (
    deletedAt !== null &&
    normalizeSyncVersion(row?.sync_version, 0) >=
      deletedAt - CONFIRMED_DELETE_SLACK_SECONDS
  );
}

/** Marked as deleted, but only because of the row it lies under. */
export function isInheritedCloudDelete(row) {
  const isMarked =
    [true, 1, "1", "true"].includes(row?.is_deleting) ||
    normalizeDeletedAt(row?.deleted_at) !== null;

  return isMarked && !isConfirmedCloudDelete(row);
}

/** The sync_version that makes a delete made at `deletedAt` a confirmed one. */
export function confirmedDeleteVersion(deletedAt, ...syncVersions) {
  return Math.max(
    deletedAtSeconds({ deleted_at: deletedAt }) ?? 0,
    ...syncVersions.map((version) => normalizeSyncVersion(version, 0))
  );
}

export function normalizeSyncVersion(value, fallbackValue = 0) {
  if (value === null || value === undefined || value === "") {
    return fallbackValue;
  }

  const numericValue = Number(value);

  if (!Number.isFinite(numericValue)) {
    return fallbackValue;
  }

  const truncatedValue = Math.trunc(numericValue);

  if (truncatedValue <= 0) {
    return fallbackValue;
  }

  if (truncatedValue > MAX_POSTGRES_INTEGER) {
    if (truncatedValue >= LIKELY_MILLISECONDS_THRESHOLD) {
      const secondValue = Math.trunc(truncatedValue / 1000);

      return secondValue <= MAX_POSTGRES_INTEGER
        ? secondValue
        : fallbackValue;
    }

    return fallbackValue;
  }

  return truncatedValue;
}

export function createNextSyncVersion(previousVersion = null) {
  const previousNumericVersion = normalizeSyncVersion(previousVersion, 0);
  const currentVersion = Math.trunc(Date.now() / 1000);
  const nextVersion = Math.max(
    currentVersion,
    previousNumericVersion > 0 ? previousNumericVersion + 1 : 0,
    lastIssuedSyncVersion > 0 ? lastIssuedSyncVersion + 1 : 0
  );

  lastIssuedSyncVersion = nextVersion;
  return nextVersion;
}

export function normalizeDeletedAt(value) {
  if (typeof value !== "string") {
    return null;
  }

  const trimmedValue = value.trim();
  return trimmedValue.length > 0 ? trimmedValue : null;
}
