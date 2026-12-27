// Runs when index.js imports it, before App.js and everything under it, so an
// error while the app is loading is seen too. Does nothing while error reports
// are off; see errorReportService.js.
import { PRIVACY_POLICY_VERSION } from "../Resources/Legal/privacyPolicy";
import { startErrorReports } from "./errorReportService";

startErrorReports({ policyVersion: PRIVACY_POLICY_VERSION });
