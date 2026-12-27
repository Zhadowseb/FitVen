// The name of each account's database file on this phone.
export const ANONYMOUS_DATABASE_NAME = "datab-anon.db";
const USER_DATABASE_PREFIX = "datab-user";

function sanitizeUserIdForDatabaseName(userId) {
  return String(userId)
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, "_");
}

export function getDatabaseNameForUserId(userId) {
  if (!userId) {
    return ANONYMOUS_DATABASE_NAME;
  }

  return `${USER_DATABASE_PREFIX}-${sanitizeUserIdForDatabaseName(userId)}.db`;
}
