// What a request to import-fitven may contain, checked. Pure - no Deno, no
// network - so scripts/test-ai-import-edge.js runs this file in Node.
//
// The text or file is the person's own and goes to the model as data in the
// user turn. `context` ends up in the system prompt, so it is accepted only in
// strict formats and anything else is replaced by a default.

export const LANGUAGES = ["en", "da", "sv", "nb", "de", "fr", "es"] as const;
export type Language = (typeof LANGUAGES)[number];

// The limits the app also keeps (src/Utils/aiImport.js), so a person hears
// about a file that is too big before it is sent.
export const MAX_TEXT_LENGTH = 30_000;
// A PDF: the API takes far more, the edge function's request body does not.
export const MAX_PDF_BYTES = 5 * 1024 * 1024;
// An image: the API refuses one over 5 MB as base64.
export const MAX_IMAGE_BYTES = Math.floor((5 * 1024 * 1024 * 3) / 4);

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const FILE_TYPES = ["application/pdf", ...IMAGE_TYPES] as const;
export type FileType = (typeof FILE_TYPES)[number];

export type ImportInput =
  | { kind: "text"; text: string }
  | { kind: "file"; mediaType: FileType; data: string };

export type ImportContext = { localDate: string; language: Language };

export type ParsedImport =
  | { ok: true; input: ImportInput; context: ImportContext }
  | { ok: false; reason: string };

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) {
    return false;
  }

  const ms = Date.parse(`${value}T00:00:00Z`);

  // 2026-02-31 parses in some engines as March 3rd; it is not a day.
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

function readLanguage(value: unknown): Language {
  return typeof value === "string" && (LANGUAGES as readonly string[]).includes(value)
    ? (value as Language)
    : "en";
}

export function normalizeContext(raw: unknown, now: Date): ImportContext {
  const value = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};

  return {
    localDate: isDay(value.localDate) ? value.localDate : now.toISOString().slice(0, 10),
    language: readLanguage(value.language),
  };
}

// How many bytes a base64 string decodes to, without decoding it.
export function base64Bytes(data: string): number {
  const padding = data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0;

  return Math.floor((data.length * 3) / 4) - padding;
}

const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export function parseImport(body: Record<string, unknown>, now: Date): ParsedImport {
  const input = body.input && typeof body.input === "object" ? (body.input as Record<string, unknown>) : null;

  if (!input) {
    return { ok: false, reason: "no_input" };
  }

  const context = normalizeContext(body.context, now);

  if (input.kind === "text") {
    const text = typeof input.text === "string" ? input.text.trim() : "";

    if (!text || text.length > MAX_TEXT_LENGTH) {
      return { ok: false, reason: "text_length" };
    }

    return { ok: true, input: { kind: "text", text }, context };
  }

  if (input.kind === "file") {
    const mediaType = input.mediaType;
    const data = typeof input.data === "string" ? input.data.replace(/\s+/g, "") : "";

    if (typeof mediaType !== "string" || !(FILE_TYPES as readonly string[]).includes(mediaType)) {
      return { ok: false, reason: "media_type" };
    }

    if (!data || !BASE64_PATTERN.test(data)) {
      return { ok: false, reason: "data" };
    }

    const limit = mediaType === "application/pdf" ? MAX_PDF_BYTES : MAX_IMAGE_BYTES;

    if (base64Bytes(data) > limit) {
      return { ok: false, reason: "file_size" };
    }

    return { ok: true, input: { kind: "file", mediaType: mediaType as FileType, data }, context };
  }

  return { ok: false, reason: "input_kind" };
}
