// Who a sync is for. Each account has a database file of its own on the phone,
// and a sync holds on to the one it was started with. One that was still queued
// or running when somebody else signed in would send the first account's
// workouts to the second one's cloud, so the two are compared at every step.
import { getDatabaseNameForUserId } from "@database/databaseNames";
import { supabase } from "@database/supaBaseClient";

// The files App.js opens: one per user, and one for nobody.
const ACCOUNT_DATABASE = /(?:^|[\\/])(datab-(?:user-.+|anon)\.db)$/;

/** Whether a database is another account's than this user's. */
function isSomebodyElses(db, userId) {
  const [, name] = ACCOUNT_DATABASE.exec(String(db?.databasePath ?? "")) ?? [];
  return name !== undefined && name !== getDatabaseNameForUserId(userId);
}

/**
 * The signed-in user this database can be synced for, or null: nobody is
 * signed in, or it is another account's.
 */
export async function getAuthenticatedUserId(db) {
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw error;
  }

  const userId = data.session?.user?.id ?? null;
  return userId && !isSomebodyElses(db, userId) ? userId : null;
}
