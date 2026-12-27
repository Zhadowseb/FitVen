// The one file that knows who receives error reports: Sentry, in its EU region.
//
// Sentry takes a report as a plain HTTPS request, so there is no SDK in the
// app: no native code, nothing that starts with the app, and nothing that can
// collect more than src/Utils/errorReport.js lets through - with Sentry's own
// package, a native crash does not pass through a filter written in
// JavaScript. The price is that crashes in native code are not seen here;
// Google Play and App Store Connect show those.
//
// Changing provider means changing this file: `parseReportKey` and
// `sendReport`.

const SEND_TIMEOUT_MS = 10000;
// A key for another region is refused. The privacy policy says where reports
// go, and the region of a Sentry organisation cannot be changed later.
const EU_KEY = /^https:\/\/([0-9a-f]{32})@(o\d+\.ingest\.de\.sentry\.io)\/(\d+)$/;

/** The address and key to send with, or null for anything but an EU key. */
export function parseReportKey(value) {
  const match = EU_KEY.exec(typeof value === "string" ? value.trim() : "");

  return match
    ? { publicKey: match[1], url: `https://${match[2]}/api/${match[3]}/envelope/` }
    : null;
}

/** A report in Sentry's format. Only fields named here leave the phone. */
export function toEnvelope(report) {
  const title = [report.code, report.table].filter(Boolean).join(" on ");
  const event = {
    event_id: report.id,
    timestamp: report.at,
    platform: "javascript",
    level: report.kind === "fatal" ? "fatal" : "error",
    environment: "production",
    ...(report.version ? { release: `fitven@${report.version}` } : null),
    // Sentry sees the phone's IP address on the connection. `infer_ip` stops it
    // from being saved, but with no address in the report Sentry still uses it
    // to look up a city and an internet provider. An address that is nobody's
    // is looked up instead, and finds nothing.
    user: { ip_address: "0.0.0.0" },
    sdk: { name: "fitven", version: "1", settings: { infer_ip: "never" } },
    tags: {
      kind: report.kind,
      ...(report.platform ? { app_platform: report.platform } : null),
      ...(report.code ? { code: report.code } : null),
      ...(report.table ? { table: report.table } : null),
    },
    fingerprint: [report.key],
    exception: {
      values: [
        {
          type: report.type,
          value: title || "(message not sent)",
          mechanism: { type: report.kind, handled: report.kind !== "fatal" },
          ...(report.frames.length
            ? {
                stacktrace: {
                  // Sentry wants the innermost last.
                  frames: [...report.frames].reverse().map((frame) => ({
                    function: frame.fn,
                    filename: `app:///${frame.file}`,
                    in_app: frame.file !== "native" && frame.file !== "InternalBytecode.js",
                    ...(frame.line ? { lineno: frame.line, colno: frame.column } : null),
                  })),
                },
              }
            : null),
        },
      ],
    },
  };

  return [
    JSON.stringify({ event_id: report.id }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
}

/**
 * Sends one report. Resolves to "sent", "refused" (do not try it again),
 * "wait" (the provider wants a pause) or "later" (offline, or it is down).
 * Never throws, and never takes more than ten seconds.
 */
export async function sendReport(target, report) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);

  try {
    const response = await fetch(target.url, {
      method: "POST",
      credentials: "omit",
      headers: {
        "Content-Type": "application/x-sentry-envelope",
        // The phone's own would name its system version.
        "User-Agent": "fitven",
        "X-Sentry-Auth": `Sentry sentry_version=7, sentry_client=fitven/1, sentry_key=${target.publicKey}`,
      },
      body: toEnvelope(report),
      signal: controller.signal,
    });

    if (response.ok) {
      return "sent";
    }

    if (response.status === 429) {
      return "wait";
    }

    return response.status < 500 ? "refused" : "later";
  } catch {
    return "later";
  } finally {
    clearTimeout(timer);
  }
}
