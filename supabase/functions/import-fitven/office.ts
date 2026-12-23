// The text of a Word file (.docx) or a workbook (.xlsx), tables kept as rows of
// "a | b | c". Pure. Macros in a .docm or .xlsm are never looked at.
//
// Read: a Word file's body with its tables and text boxes; a workbook's
// visible sheets by name, each cell as the sheet shows it, a formula as its
// last calculated value. Not read: pictures, comments, headers and footers,
// charts.

import { BUILT_IN, compileFormat, formatCell } from "./cellformat.ts";
import type { Format } from "./cellformat.ts";
import { MAX_EXTRACTED_LENGTH, SourceError, sniff, tidy } from "./source.ts";
import { attribute, decodeXmlBytes, walkXml } from "./xml.ts";
import type { XmlHandler } from "./xml.ts";
import { openZip } from "./zip.ts";
import type { Zip } from "./zip.ts";

export type OfficeText = { what: "word" | "sheet"; text: string };

const bad = (kind: string) => new SourceError("unreadable", kind);
const nothing = () => {};

function walk(xml: string, handler: Partial<XmlHandler>): void {
  walkXml(xml, { open: handler.open ?? nothing, close: handler.close ?? nothing, text: handler.text ?? nothing });
}

// Text as it is collected; more than `limit` ends it there.
function collector(limit: number) {
  let length = 0;

  return (text: string): string => {
    length += text.length;

    if (length > limit) {
      throw new SourceError("too_long", "text_length");
    }

    return text;
  };
}

async function part(zip: Zip, name: string): Promise<string | null> {
  const bytes = await zip.read(name);

  return bytes ? decodeXmlBytes(bytes) : null;
}

type Relation = { id: string; type: string; target: string };

// The parts of the zip another part points to. An address outside it is left.
async function relations(zip: Zip, name: string): Promise<Relation[]> {
  const slash = name.lastIndexOf("/") + 1;
  const xml = await part(zip, `${name.slice(0, slash)}_rels/${name.slice(slash)}.rels`);
  const found: Relation[] = [];

  walk(xml ?? "", {
    open: (tag, attributes) => {
      if (tag !== "Relationship" || attribute(attributes, "TargetMode") === "External") return;

      const target = attribute(attributes, "Target") ?? "";
      const steps: string[] = [];

      for (const step of (target.startsWith("/") ? target : name.slice(0, slash) + target).split("/")) {
        if (step === "..") steps.pop();
        else if (step && step !== ".") steps.push(step);
      }

      found.push({
        id: attribute(attributes, "Id") ?? "",
        type: (attribute(attributes, "Type") ?? "").split("/").pop() ?? "",
        target: steps.join("/"),
      });
    },
  });

  return found;
}

const cellText = (text: string) => text.trim().replace(/\s*\n\s*/g, " / ");

/* --------------------------------------------------------------- Word -- */

// Left out with all that is in them: text deleted or moved away with tracked
// changes, and the second copy Office keeps of a text box for older programs.
const WORD_SKIPPED = new Set(["Fallback", "del", "moveFrom"]);

export function wordText(xml: string): string {
  // Four times the limit: a cell is written once itself and once in its row.
  const keep = collector(MAX_EXTRACTED_LENGTH * 4);
  // The text being written: the page's, or that of the innermost table cell.
  const buffers = [""];
  const spans: number[] = [];
  const rows: string[][] = [];
  let skipping = 0;
  let inText = false;
  const write = (text: string) => {
    buffers[buffers.length - 1] += keep(text);
  };

  walk(xml, {
    open: (tag, attributes, selfClosing) => {
      if (skipping || WORD_SKIPPED.has(tag)) {
        skipping += 1;
      } else if (tag === "t") {
        inText = !selfClosing;
      } else if (tag === "tab" && !attributes.trim()) {
        write(" ");
      } else if (tag === "br" || tag === "cr") {
        write("\n");
      } else if (tag === "noBreakHyphen") {
        write("-");
      } else if (tag === "numPr") {
        write("- ");
      } else if (tag === "tr") {
        rows.push([]);
      } else if (tag === "tc") {
        buffers.push("");
        spans.push(1);
      } else if (tag === "gridSpan" && spans.length) {
        spans[spans.length - 1] = Math.min(Math.max(Number(attribute(attributes, "val")) || 1, 1), 63);
      }
    },
    close: (tag) => {
      if (skipping) {
        skipping -= 1;
      } else if (tag === "t") {
        inText = false;
      } else if (tag === "p" || tag === "tbl") {
        write("\n");
      } else if (tag === "tc" && spans.length) {
        const cell = cellText(buffers.pop() ?? "");

        // A cell over three columns is itself and two empty ones.
        rows[rows.length - 1]?.push(cell, ...Array((spans.pop() ?? 1) - 1).fill(""));
      } else if (tag === "tr") {
        write(`${(rows.pop() ?? []).join(" | ")}\n`);
      }
    },
    text: (text) => {
      if (inText && !skipping) write(text);
    },
  });

  return tidy(buffers.join("\n"));
}

/* ----------------------------------------------------------- workbooks -- */

// <si> or <is>: plain text or several runs. Not the reading aid (rPh) of a
// Japanese one, which would be the text twice.
function sharedStrings(xml: string): string[] {
  const strings: string[] = [];
  let current = "";
  let inText = false;
  let reading = 0;

  walk(xml, {
    open: (tag, _attributes, selfClosing) => {
      if (tag === "si") current = "";
      else if (tag === "rPh") reading += 1;
      else if (tag === "t") inText = !selfClosing && !reading;
    },
    close: (tag) => {
      if (tag === "si") strings.push(current);
      else if (tag === "rPh") reading -= 1;
      else if (tag === "t") inText = false;
    },
    text: (text) => {
      if (inText) current += text;
    },
  });

  return strings;
}

// The number format of each cell style, in the order cells point to them.
function cellFormats(xml: string): Format[] {
  const codes = new Map<number, string>();
  const formats: Format[] = [];
  let inCells = false;

  walk(xml, {
    open: (tag, attributes) => {
      if (tag === "numFmt") {
        codes.set(Number(attribute(attributes, "numFmtId")), attribute(attributes, "formatCode") ?? "");
      } else if (tag === "cellXfs") {
        inCells = true;
      } else if (tag === "xf" && inCells) {
        const id = Number(attribute(attributes, "numFmtId") ?? 0);

        formats.push(compileFormat(codes.get(id) ?? BUILT_IN[id]));
      }
    },
    close: (tag) => {
      if (tag === "cellXfs") inCells = false;
    },
  });

  return formats;
}

// "BC12" -> 54 (A is 0), or -1.
function columnOf(reference: string | null): number {
  const letters = /^[A-Z]{1,3}/.exec(reference ?? "")?.[0];

  if (!letters) return -1;

  let column = 0;

  for (const letter of letters) column = column * 26 + letter.charCodeAt(0) - 64;

  return column - 1;
}

type Book = { strings: string[]; formats: Format[]; from1904: boolean };

function sheetRows(xml: string, book: Book, write: (line: string) => void): void {
  let row: string[] = [];
  let type = "n";
  let style = 0;
  let column = 0;
  let value = "";
  let formula = false;
  let collecting = false;
  let reading = 0;

  const shown = (): string => {
    if (type === "s") return book.strings[Number(value)] ?? "";
    if (type === "b") return value === "1" ? "TRUE" : value === "0" ? "FALSE" : "";
    if (type === "n" && value.trim()) return formatCell(Number(value), book.formats[style] ?? { kind: "general" }, book.from1904);
    // Written by a program that did not calculate it. Said, not left out.
    if (formula && !value) return "[formula without a value]";

    return value;
  };

  walk(xml, {
    open: (tag, attributes, selfClosing) => {
      if (tag === "row") {
        row = [];
        column = 0;
      } else if (tag === "c") {
        const at = columnOf(attribute(attributes, "r"));

        column = at >= 0 ? at : column;
        type = attribute(attributes, "t") ?? "n";
        style = Number(attribute(attributes, "s") ?? 0);
        value = "";
        formula = false;
      } else if (tag === "f") {
        formula = true;
      } else if (tag === "rPh") {
        reading += 1;
      } else if (tag === "v" || tag === "t") {
        collecting = !selfClosing && !reading;
      }
    },
    close: (tag) => {
      if (tag === "v" || tag === "t") {
        collecting = false;
      } else if (tag === "rPh") {
        reading -= 1;
      } else if (tag === "c") {
        const text = cellText(shown().replace(/_x000D_/g, ""));

        if (text) {
          while (row.length < column) row.push("");
          row[column] = text;
        }

        column += 1;
      } else if (tag === "row") {
        write(row.join(" | "));
      }
    },
    text: (text) => {
      if (collecting) value += text;
    },
  });
}

async function workbookText(zip: Zip, name: string, xml: string): Promise<string> {
  const parts = await relations(zip, name);
  const partOf = async (type: string) => {
    const target = parts.find((entry) => entry.type === type)?.target;

    return target ? await part(zip, target) : null;
  };
  const sheets: { name: string; id: string; hidden: boolean }[] = [];
  const book: Book = { strings: [], formats: [], from1904: false };

  walk(xml, {
    open: (tag, attributes) => {
      if (tag === "workbookPr") {
        book.from1904 = /^(1|true|on)$/.test(attribute(attributes, "date1904") ?? "");
      } else if (tag === "sheet") {
        sheets.push({
          name: attribute(attributes, "name") ?? "",
          id: attribute(attributes, "id") ?? "",
          hidden: (attribute(attributes, "state") ?? "visible") !== "visible",
        });
      }
    },
  });

  book.strings = sharedStrings((await partOf("sharedStrings")) ?? "");
  book.formats = cellFormats((await partOf("styles")) ?? "");

  const keep = collector(MAX_EXTRACTED_LENGTH);
  const lines: string[] = [];
  let found = false;

  for (const sheet of sheets) {
    const target = parts.find((entry) => entry.id === sheet.id && entry.type === "worksheet")?.target;

    // A sheet that is only a chart has no cells.
    if (!target) continue;

    if (sheet.hidden) {
      lines.push(keep(`(A hidden sheet, "${sheet.name}", is not here.)`), "");
      continue;
    }

    lines.push(keep(`Sheet: ${sheet.name}`));
    sheetRows((await part(zip, target)) ?? "", book, (line) => {
      if (line) {
        found = true;
        lines.push(keep(line));
      } else if (lines[lines.length - 1]) {
        lines.push("");
      }
    });
    lines.push("");
  }

  return found ? tidy(lines.join("\n")) : "";
}

/* ---------------------------------------------------------------- both -- */

/** The text of a .docx or .xlsx. Throws SourceError. */
export async function officeText(bytes: Uint8Array): Promise<OfficeText> {
  const kind = sniff(bytes);

  if (kind !== "zip") {
    // An old .doc or .xls, or one with a password: the same first bytes.
    throw kind === "ole" ? new SourceError("file_type", "old_or_locked") : new SourceError("file_type", "not_office");
  }

  const zip = openZip(bytes);
  const main = (await relations(zip, "")).find((entry) => entry.type === "officeDocument")?.target;
  const xml = main ? await part(zip, main) : null;

  if (!main || xml === null) {
    throw new SourceError("file_type", "not_office");
  }

  const root = /<(?:[\w.-]+:)?(document|workbook)[\s>]/.exec(xml.slice(0, 4000))?.[1];

  if (!root) {
    throw new SourceError("file_type", "not_office");
  }

  const text = root === "document" ? wordText(xml) : await workbookText(zip, main, xml);

  if (!text) {
    throw bad("office_empty");
  }

  if (text.length > MAX_EXTRACTED_LENGTH) {
    throw new SourceError("too_long", "text_length");
  }

  return { what: root === "document" ? "word" : "sheet", text };
}
