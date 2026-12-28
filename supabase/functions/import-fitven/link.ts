// Opens the page a person gave the address of. Pure as far as Deno goes: fetch
// and the DNS lookup are handed in, so scripts/test-ai-import-sources.js runs
// it in Node against fakes.
//
// This is a server opening an address a stranger chose, so:
//   - https only, on its own port, with no name or password in the address.
//   - A public name only: no IP address, no local name. Every address the name
//     has must be a public one - and when they cannot be looked up, the page
//     is not opened.
//   - Every redirect is checked the same way, and there are few of them.
//   - One short time for all of it, and a limit on the bytes, counted after
//     they are unpacked.
//   - Nothing about the person is sent: no cookie, no token, no language.
//   - A page that says no, or asks for a login, is left at that.
//
// What is left: fetch looks the name up again itself, and a name could change
// in between. The certificate check of https is what stands there - a machine
// on the inside has none for the stranger's name.

import { MAX_LINK_LENGTH } from "./request.ts";
import { SourceError } from "./source.ts";

export const MAX_REDIRECTS = 4;
export const LINK_TIMEOUT_MS = 15_000;
// A page. A file behind a link may be as big as one that is sent (request.ts).
export const MAX_PAGE_BYTES = 3 * 1024 * 1024;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;

export type LinkFetch = (
  url: string,
  init: { method: "GET"; headers: Record<string, string>; redirect: "manual"; signal: AbortSignal }
) => Promise<Response>;
export type LinkDeps = {
  fetchFn: LinkFetch;
  // Every IPv4 and IPv6 address of a name. Throws when it cannot look.
  resolve: (host: string) => Promise<string[]>;
  timeoutMs?: number;
};
export type Fetched = { bytes: Uint8Array; mediaType: string; charset: string | null; path: string; source: string };

const refused = (kind: string) => new SourceError("link_refused", kind);
const failed = (kind: string) => new SourceError("link_failed", kind);

/* ---------------------------------------------------------- the address -- */

function publicIpv4(address: string): boolean {
  const parts = address.split(".").map(Number);

  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }

  const [a, b, c] = parts;

  return !(
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 198 && (b === 18 || b === 19)) ||
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113)
  );
}

// Only 2000::/3 is the public internet; ::1, fc00::/7, fe80::/10 and an IPv4
// address inside an IPv6 one are all outside it. Out of it again go the blocks
// that are for documents, or that carry an IPv4 address (6to4, Teredo).
function publicIpv6(address: string): boolean {
  const [first, second] = address.toLowerCase().split(":");
  const a = parseInt(first || "0", 16);
  const b = parseInt(second || "0", 16);

  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0x2000 || a > 0x3fff) {
    return false;
  }

  return !(a === 0x2002 || (a === 0x2001 && (b < 0x200 || b === 0xdb8)) || (a === 0x3fff && b < 0x1000));
}

export function isPublicAddress(address: string): boolean {
  return address.includes(":") ? publicIpv6(address) : publicIpv4(address);
}

const LOCAL_NAMES = /(^|\.)(localhost|local|localdomain|internal|intranet|lan|home|corp|private|arpa|test|invalid|example|onion)$/;

/** The address, checked as far as it can be without looking it up. */
export function checkUrl(raw: string): URL {
  let url: URL;

  if (raw.length > MAX_LINK_LENGTH) {
    throw refused("link_length");
  }

  try {
    url = new URL(raw);
  } catch {
    throw refused("link_malformed");
  }

  if (url.protocol !== "https:") throw refused("link_scheme");
  if (url.username || url.password) throw refused("link_credentials");
  if (url.port) throw refused("link_port");

  // URL has made one form of them all: 0x7f.1 and 2130706433 are 127.0.0.1.
  const host = url.hostname.replace(/\.$/, "");

  if (host.startsWith("[") || /^[\d.]+$/.test(host)) throw refused("link_ip");
  if (!host.includes(".") || LOCAL_NAMES.test(host)) throw refused("link_local_name");

  return url;
}

// A Google document or sheet that is open to all, as the file Google makes of
// it: the page itself shows nothing without its scripts.
export function exportUrl(url: URL): URL {
  if (url.hostname !== "docs.google.com") {
    return url;
  }

  const match = /^\/(document|spreadsheets)\/(?:u\/\d+\/)?d\/([\w-]{20,})(?:\/|$)/.exec(url.pathname);

  return match
    ? new URL(`https://docs.google.com/${match[1]}/d/${match[2]}/export?format=${match[1] === "document" ? "docx" : "xlsx"}`)
    : url;
}

const LOGIN_HOSTS = new Set(["accounts.google.com", "login.microsoftonline.com", "login.live.com"]);
const LOGIN_PATH = /\/(log-?in|sign-?in|sso|auth)(\/|\.|$)/i;

/* ------------------------------------------------------------- the page -- */

async function readBytes(response: Response, limit: number): Promise<Uint8Array> {
  const tooBig = () => new SourceError("link_too_long", "link_size");

  if (Number(response.headers.get("content-length") ?? 0) > limit) {
    response.body?.cancel().catch(() => {});
    throw tooBig();
  }

  if (!response.body) {
    return new Uint8Array(0);
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  for (;;) {
    const { done, value } = await reader.read();

    if (done) break;

    total += value.length;

    if (total > limit) {
      reader.cancel().catch(() => {});
      throw tooBig();
    }

    chunks.push(value);
  }

  const bytes = new Uint8Array(total);
  let at = 0;

  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }

  return bytes;
}

async function checkAddresses(host: string, deps: LinkDeps): Promise<void> {
  let addresses: string[];

  try {
    addresses = await deps.resolve(host);
  } catch {
    throw failed("link_dns");
  }

  if (!addresses.length) throw failed("link_no_address");
  if (!addresses.every(isPublicAddress)) throw refused("link_private_address");
}

// "example.com/programs/12-weeks": which page was read, for the person who
// gave the address. Without the query, which can hold a key.
function nameOf(url: URL): string {
  const path = url.pathname.replace(/\/+$/, "");

  return `${url.hostname.replace(/^www\./, "")}${path}`.slice(0, 120);
}

async function follow(first: URL, deps: LinkDeps, signal: AbortSignal): Promise<Fetched> {
  let url = exportUrl(first);
  const exported = url !== first;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await checkAddresses(url.hostname, deps);

    if (signal.aborted) throw failed("link_timeout");

    const response = await deps.fetchFn(url.href, {
      method: "GET",
      headers: { "user-agent": "FitVenImport/1.0", accept: "text/html,application/pdf,text/plain,*/*;q=0.5" },
      redirect: "manual",
      signal,
    });

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");

      response.body?.cancel().catch(() => {});

      if (!location) throw failed("link_redirect");

      let next: string;

      try {
        next = new URL(location, url).href;
      } catch {
        throw failed("link_redirect");
      }

      const target = checkUrl(next);

      if (LOGIN_HOSTS.has(target.hostname) || (LOGIN_PATH.test(target.pathname) && !LOGIN_PATH.test(url.pathname))) {
        throw new SourceError("link_login", "link_login_redirect");
      }

      url = target;
      continue;
    }

    if (!response.ok) {
      response.body?.cancel().catch(() => {});

      throw [401, 402, 403, 407, 429, 451].includes(response.status)
        ? new SourceError("link_login", `link_http_${response.status}`)
        : failed(`link_http_${response.status}`);
    }

    const contentType = response.headers.get("content-type") ?? "";
    const mediaType = contentType.split(";")[0].trim().toLowerCase();
    const isPage = mediaType === "text/html" || mediaType === "application/xhtml+xml";

    return {
      bytes: await readBytes(response, isPage ? MAX_PAGE_BYTES : MAX_FILE_BYTES),
      mediaType,
      charset: /charset\s*=\s*["']?([\w.:-]{1,40})/i.exec(contentType)?.[1] ?? null,
      path: url.pathname.toLowerCase(),
      source: nameOf(exported ? first : url),
    };
  }

  throw failed("link_redirects");
}

/** What is behind the address. Throws SourceError, and nothing else. */
export async function openLink(raw: string, deps: LinkDeps): Promise<Fetched> {
  const url = checkUrl(raw);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Raced as well as aborted: a DNS lookup does not listen to the signal.
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(failed("link_timeout"));
      controller.abort();
    }, deps.timeoutMs ?? LINK_TIMEOUT_MS);
  });
  const work = follow(url, deps, controller.signal);

  work.catch(() => {});

  try {
    return await Promise.race([work, timeout]);
  } catch (error) {
    // Anything else is the network's; its message can hold the address.
    throw error instanceof SourceError ? error : failed("link_network");
  } finally {
    clearTimeout(timer);
  }
}
