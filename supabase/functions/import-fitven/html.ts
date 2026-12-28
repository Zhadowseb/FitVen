// The text of a web page, tables kept as rows of "a | b | c". Pure.
//
// Not a browser: nothing in the page runs and nothing it points to is opened.
// Scripts, styles, menus and the footer are left out. What a page hides until
// it is clicked is kept - the weeks of a program are often behind tabs. All of
// it is a stranger's text, and goes to the model as that.

import { MAX_EXTRACTED_LENGTH, SourceError, tidy } from "./source.ts";
import { codePoint, tagEnd } from "./xml.ts";

// What these hold is not text for people, or not tags: skipped to their end.
const RAW = new Set(["script", "style", "noscript", "template", "svg", "iframe", "textarea", "title", "object", "math"]);
// The page around the text.
const AROUND = new Set(["nav", "footer", "select"]);
const VOID = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"]);
const BLOCKS = new Set([
  "address", "article", "aside", "blockquote", "body", "button", "caption", "dd", "details", "dialog", "div", "dl", "dt",
  "fieldset", "figcaption", "figure", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header", "hr", "label", "li", "main",
  "ol", "p", "pre", "section", "summary", "ul",
]);

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ensp: " ", emsp: " ", thinsp: " ", shy: "",
  ndash: "-", mdash: "-", minus: "-", hellip: "...", bull: "-", middot: "-", times: "x", divide: "/", deg: "°", plusmn: "±",
  frac12: "½", frac14: "¼", frac34: "¾", lsquo: "'", rsquo: "'", sbquo: "'", ldquo: '"', rdquo: '"', bdquo: '"',
  laquo: '"', raquo: '"', aelig: "æ", AElig: "Æ", oslash: "ø", Oslash: "Ø", szlig: "ß", le: "≤", ge: "≥", euro: "€",
  copy: "©", reg: "®", trade: "™",
};
const ACCENTS: Record<string, string> = {
  grave: "\u0300", acute: "\u0301", circ: "\u0302", tilde: "\u0303", uml: "\u0308", ring: "\u030a", cedil: "\u0327",
};

export function decodeHtml(text: string): string {
  if (!text.includes("&")) {
    return text;
  }

  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([A-Za-z][A-Za-z0-9]{1,8}));/g, (whole, decimal, hex, name) => {
    if (decimal) return codePoint(Number(decimal));
    if (hex) return codePoint(parseInt(hex, 16));
    if (Object.hasOwn(NAMED, name)) return NAMED[name];

    // &eacute; is an e and an accent; &aring; an a and a ring.
    const accent = ACCENTS[name.slice(1)];

    return accent ? (name[0] + accent).normalize("NFC") : whole;
  });
}

type Cell = { rows: number; columns: number };
type Table = { row: string[] | null; cell: Cell | null; above: Map<number, { left: number; text: string }> };

function numberOf(attributes: string, name: string, max: number): number {
  const match = new RegExp(`\\s${name}\\s*=\\s*["']?(\\d{1,4})`, "i").exec(attributes);

  return match ? Math.min(Math.max(Number(match[1]), 1), max) : 1;
}

function read(html: string, skipAround: boolean): string {
  // Only A-Z: the length must stay the same, and İ in lower case is longer.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const buffers = [""];
  const tables: Table[] = [];
  let length = 0;
  let pre = 0;
  // The element that is being left out, and how many of its name are open.
  let skipped: { name: string; depth: number } | null = null;
  let at = 0;

  // The last character of the text being written, "" at its start.
  let last = "";

  const write = (text: string) => {
    if (!text) return;

    length += text.length;

    // Four times the limit: a cell is written once itself and once in its row.
    if (length > MAX_EXTRACTED_LENGTH * 4) {
      throw new SourceError("too_long", "text_length");
    }

    buffers[buffers.length - 1] += text;
    last = text[text.length - 1];
  };
  const line = () => {
    if (last && last !== "\n") write("\n");
  };
  const words = (raw: string) => {
    const text = decodeHtml(raw);

    if (pre) {
      write(text);
      return;
    }

    const flat = text.replace(/\s+/g, " ");

    write(!last || last === " " || last === "\n" ? flat.trimStart() : flat);
  };

  // A cell that goes on in the rows below is written in each of them: "Day 1"
  // beside five exercises belongs to all five.
  const fill = (table: Table) => {
    const row = table.row as string[];

    for (let above = table.above.get(row.length); above; above = table.above.get(row.length)) {
      const column = row.length;

      row.push(above.text);
      length += above.text.length;
      above.left -= 1;
      if (above.left <= 0) table.above.delete(column);
    }
  };
  const closeCell = (table: Table) => {
    if (!table.cell || !table.row) return;

    const text = (buffers.pop() ?? "").trim().replace(/\s*\n\s*/g, " / ");
    const { rows, columns } = table.cell;

    for (let index = 0; index < columns; index += 1) {
      const shown = index ? "" : text;

      if (rows > 1) table.above.set(table.row.length, { left: rows - 1, text: shown });
      table.row.push(shown);
    }

    table.cell = null;
    last = buffers[buffers.length - 1].slice(-1);
  };
  const closeRow = (table: Table) => {
    closeCell(table);

    if (!table.row) return;

    fill(table);

    if (table.row.some(Boolean)) write(`${table.row.join(" | ")}\n`);
    table.row = null;
  };

  while (at < html.length) {
    const open = html.indexOf("<", at);
    const textEnd = open < 0 ? html.length : open;

    if (textEnd > at && !skipped) words(html.slice(at, textEnd));
    if (open < 0) break;

    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);

      at = end < 0 ? html.length : end + 3;
      continue;
    }

    const name = /^<\/?([a-z][a-z0-9]*)/.exec(lower.slice(open, open + 24))?.[1];

    if (!name) {
      // "<3", "<!DOCTYPE html>" or "<?xml ...>".
      const markup = html[open + 1] === "!" || html[open + 1] === "?" || html[open + 1] === "/";
      const end = markup ? html.indexOf(">", open) : open;

      if (!markup && !skipped) words("<");
      at = end < 0 ? html.length : end + 1;
      continue;
    }

    // A quote that is never closed must not take the rest of the page with it.
    const near = tagEnd(html.slice(open, open + 10_000), 1);
    const end = near < 0 ? html.indexOf(">", open) : open + near;

    if (end < 0) break;

    const closing = html[open + 1] === "/";
    const attributes = closing ? "" : html.slice(open + 1 + name.length, end);

    at = end + 1;

    if (!closing && RAW.has(name) && !attributes.endsWith("/")) {
      const close = lower.indexOf(`</${name}`, at);

      at = close < 0 ? html.length : close;
      continue;
    }

    if (skipped) {
      if (name === skipped.name) {
        skipped.depth += closing ? -1 : 1;
        if (skipped.depth <= 0) skipped = null;
      }

      continue;
    }

    if (skipAround && !closing && !VOID.has(name) && (AROUND.has(name) || /\srole\s*=\s*["']?navigation/i.test(attributes))) {
      skipped = { name, depth: 1 };
      continue;
    }

    const table = tables[tables.length - 1];

    if (name === "br") {
      write("\n");
    } else if (name === "table") {
      if (closing) {
        if (table) {
          closeRow(table);
          tables.pop();
          line();
        }
      } else {
        line();
        tables.push({ row: null, cell: null, above: new Map() });
      }
    } else if (name === "tr" && table) {
      closeRow(table);
      if (!closing) table.row = [];
    } else if ((name === "td" || name === "th") && table) {
      closeCell(table);

      if (!closing) {
        table.row ??= [];
        fill(table);
        table.cell = {
          rows: numberOf(attributes, "rowspan", 200),
          columns: numberOf(attributes, "colspan", 60),
        };
        buffers.push("");
        last = "";
      }
    } else if (BLOCKS.has(name)) {
      if (name === "pre") pre = Math.max(0, pre + (closing ? -1 : 1));
      line();
      if (name === "li" && !closing) write("- ");
    }
  }

  while (tables.length) closeRow(tables.pop() as Table);

  const text = tidy(buffers.join("\n"));

  if (text.length > MAX_EXTRACTED_LENGTH) {
    throw new SourceError("too_long", "text_length");
  }

  return text;
}

// Less than this is a page that shows nothing without its scripts, or a login.
export const MIN_PAGE_LENGTH = 80;

/** The page's text. "" when there is next to nothing in it. */
export function htmlText(html: string): string {
  const text = read(html, true);

  if (text.length >= MIN_PAGE_LENGTH) {
    return text;
  }

  // A menu that was never closed swallows the page after it: read once more
  // with the menus in.
  const whole = read(html, false);

  return whole.length >= MIN_PAGE_LENGTH ? whole : "";
}
