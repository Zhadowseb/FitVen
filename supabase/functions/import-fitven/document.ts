// From what the person gave - a text, a file or an address - to the one
// document the model reads. Pure. Throws SourceError.

import { htmlText } from "./html.ts";
import { openLink } from "./link.ts";
import type { Fetched, LinkDeps } from "./link.ts";
import { officeText } from "./office.ts";
import { MAX_IMAGE_BYTES, OFFICE_TYPES } from "./request.ts";
import type { ImportInput } from "./request.ts";
import { fromBase64, MAX_EXTRACTED_LENGTH, sniff, SourceError, toBase64 } from "./source.ts";

type What = "text" | "word" | "sheet" | "page";

export type ImportDocument =
  | { kind: "text"; what: What; text: string; source?: string }
  | { kind: "file"; mediaType: string; data: string; source?: string };

function decode(bytes: Uint8Array, charset: string | null): string {
  // A page can say its charset in its first lines instead of its header.
  const said = charset ?? /<meta[^>]{0,200}charset\s*=\s*["']?([\w.:-]{1,40})/i.exec(new TextDecoder("latin1").decode(bytes.subarray(0, 2048)))?.[1];

  try {
    return new TextDecoder(said ?? "utf-8").decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

async function linkDocument(fetched: Fetched): Promise<ImportDocument> {
  const { bytes, mediaType, charset, path, source } = fetched;
  const kind = sniff(bytes);

  if (!bytes.length) {
    throw new SourceError("link_empty", "link_no_bytes");
  }

  if (kind === "pdf") {
    return { kind: "file", mediaType: "application/pdf", data: toBase64(bytes), source };
  }

  if (kind === "image/jpeg" || kind === "image/png" || kind === "image/webp") {
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new SourceError("link_too_long", "link_image_size");
    }

    return { kind: "file", mediaType: kind, data: toBase64(bytes), source };
  }

  if (kind) {
    const office = await officeText(bytes);

    return { kind: "text", ...office, source };
  }

  if (mediaType === "text/html" || mediaType === "application/xhtml+xml") {
    const text = htmlText(decode(bytes, charset));

    if (!text) {
      throw new SourceError("link_empty", "link_no_text");
    }

    return { kind: "text", what: "page", text, source };
  }

  if (mediaType.startsWith("text/") || /\.(csv|tsv|txt|md)$/.test(path)) {
    const text = decode(bytes, charset).replace(/^\uFEFF/, "").trim();

    if (!text) throw new SourceError("link_empty", "link_no_text");
    if (text.length > MAX_EXTRACTED_LENGTH) throw new SourceError("link_too_long", "text_length");

    return { kind: "text", what: "text", text, source };
  }

  throw new SourceError("file_type", "link_type");
}

export async function documentOf(input: ImportInput, link: LinkDeps): Promise<ImportDocument> {
  if (input.kind === "text") {
    return { kind: "text", what: "text", text: input.text };
  }

  if (input.kind === "link") {
    const fetched = await openLink(input.url, link);

    try {
      return await linkDocument(fetched);
    } catch (error) {
      // The same, said about a page.
      throw error instanceof SourceError && error.code === "too_long" ? new SourceError("link_too_long", error.kind) : error;
    }
  }

  if ((OFFICE_TYPES as readonly string[]).includes(input.mediaType)) {
    return { kind: "text", ...(await officeText(fromBase64(input.data))) };
  }

  return { kind: "file", mediaType: input.mediaType, data: input.data };
}

const NAMES: Record<What, string> = {
  text: "The document above is the text the person gave.",
  word: "The document above is the text of a Word file. Table cells are separated by |.",
  sheet: "The document above is the text of a spreadsheet, sheet by sheet. Cells are separated by |.",
  page: "The document above is the text of a web page. Table cells are separated by |.",
};

// The user turn: the document first, then which kind it is - a fixed sentence,
// with nothing of the document or its address in it.
export function documentBlocks(document: ImportDocument): Record<string, unknown>[] {
  const task = "Write down the strength training in it.";

  if (document.kind === "text") {
    return [
      { type: "document", source: { type: "text", media_type: "text/plain", data: document.text } },
      { type: "text", text: `${NAMES[document.what]} ${task}` },
    ];
  }

  return [
    {
      type: document.mediaType === "application/pdf" ? "document" : "image",
      source: { type: "base64", media_type: document.mediaType, data: document.data },
    },
    { type: "text", text: `The document is above. ${task}` },
  ];
}
