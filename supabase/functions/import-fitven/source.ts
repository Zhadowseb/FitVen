// What reading a file or a page has in common: how it fails, how much text one
// import may hold, and what a file is by its first bytes. Pure.

// Text taken out of a Word file, a workbook or a web page. More than a pasted
// text may be (request.ts): a sheet or a page is part empty cells and menus.
export const MAX_EXTRACTED_LENGTH = 60_000;

export type SourceCode =
  | "too_long"
  | "unreadable"
  | "file_type"
  | "link_refused"
  | "link_login"
  | "link_empty"
  | "link_failed"
  | "link_too_long";

// `code` is what the app is told, `kind` a fixed word for the log.
export class SourceError extends Error {
  code: SourceCode;
  kind: string;

  constructor(code: SourceCode, kind: string) {
    super(kind);
    this.name = "SourceError";
    this.code = code;
    this.kind = kind;
  }
}

export type Sniffed = "pdf" | "zip" | "ole" | "rtf" | "image/jpeg" | "image/png" | "image/webp" | null;

function startsWith(bytes: Uint8Array, signature: number[], at = 0): boolean {
  return bytes.length >= at + signature.length && signature.every((byte, index) => bytes[at + index] === byte);
}

export function sniff(bytes: Uint8Array): Sniffed {
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return "pdf";
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return "zip";
  // An old .doc or .xls - or a new one with a password.
  if (startsWith(bytes, [0xd0, 0xcf, 0x11, 0xe0])) return "ole";
  if (startsWith(bytes, [0x7b, 0x5c, 0x72, 0x74, 0x66])) return "rtf";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";

  return null;
}

export function fromBase64(data: string): Uint8Array {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);

  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }

  return bytes;
}

export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];

  // A multiple of three, so the parts join without padding between them.
  for (let at = 0; at < bytes.length; at += 24_573) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(at, at + 24_573))));
  }

  return parts.join("");
}

// Lines as they are, without trailing space and runs of empty lines.
export function tidy(text: string): string {
  return text
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
