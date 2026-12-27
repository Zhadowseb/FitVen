// Test builds only: holds back everything FitVen would ask or tell the cloud,
// until the person has saved the phone's own database and says go
// (Services/databaseExportService.js). Every request goes through the one fetch
// in Database/supaBaseClient.js, so a held request fails there the way it does
// without network, which the whole app already lives with.
//
// Signing in still works: a login that has run out would otherwise leave the
// person on the login page.

import { isDatabaseExportEnabled } from "./databaseExport";

let isHeld = isDatabaseExportEnabled();

export function setCloudHeld(held) {
  isHeld = isDatabaseExportEnabled() && Boolean(held);
}

export function isCloudHeld() {
  return isHeld;
}

export function isRequestHeld(input) {
  return isHeld && !/\/auth\/v1\//.test(String(input?.url ?? input));
}
