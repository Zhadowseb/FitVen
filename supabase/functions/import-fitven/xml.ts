// A small XML reader for Office files: it walks the tags and texts in order
// and knows nothing of documents that point elsewhere. There is no code here
// that could open an external entity, and a file with a DOCTYPE - where
// entities are declared - is refused; Office writes none. Pure.

import { SourceError } from "./source.ts";

export type XmlHandler = {
  // `name` is without its prefix: w:p and p are both "p". A self-closing tag
  // is opened and closed.
  open: (name: string, attributes: string, selfClosing: boolean) => void;
  close: (name: string) => void;
  text: (text: string) => void;
};

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };

export function codePoint(value: number): string {
  return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : "";
}

export function decodeXml(text: string): string {
  if (!text.includes("&")) {
    return text;
  }

  return text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-z]{2,4}));/g, (whole, decimal, hex, name) =>
    decimal ? codePoint(Number(decimal)) : hex ? codePoint(parseInt(hex, 16)) : (ENTITIES[name] ?? whole)
  );
}

export function decodeXmlBytes(bytes: Uint8Array): string {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8";

  return new TextDecoder(encoding).decode(bytes);
}

// Where the tag that starts at `from` ends: the first > outside quotes, or -1.
export function tagEnd(text: string, from: number): number {
  let quote = 0;

  for (let at = from; at < text.length; at += 1) {
    const code = text.charCodeAt(at);

    if (quote) {
      if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) {
      quote = code;
    } else if (code === 62) {
      return at;
    }
  }

  return -1;
}

const patterns = new Map<string, RegExp>();

/** The value of an attribute by its name without a prefix, or null. */
export function attribute(attributes: string, name: string): string | null {
  let pattern = patterns.get(name);

  if (!pattern) {
    pattern = new RegExp(`\\s(?:[\\w.-]+:)?${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`);
    patterns.set(name, pattern);
  }

  const match = pattern.exec(attributes);

  return match ? decodeXml(match[1] ?? match[2] ?? "") : null;
}

function localName(name: string): string {
  const colon = name.indexOf(":");

  return colon < 0 ? name : name.slice(colon + 1);
}

export function walkXml(xml: string, handler: XmlHandler): void {
  let at = 0;

  while (at < xml.length) {
    const open = xml.indexOf("<", at);

    if (open < 0) {
      handler.text(decodeXml(xml.slice(at)));

      return;
    }

    if (open > at) {
      handler.text(decodeXml(xml.slice(at, open)));
    }

    const next = xml.charCodeAt(open + 1);

    // <? ... ?>
    if (next === 63) {
      const end = xml.indexOf("?>", open);

      if (end < 0) throw new SourceError("unreadable", "xml");
      at = end + 2;
      continue;
    }

    // <!-- -->, <![CDATA[ ]]>, and anything else with <! (a DOCTYPE)
    if (next === 33) {
      const comment = xml.startsWith("<!--", open);
      const cdata = !comment && xml.startsWith("<![CDATA[", open);

      if (!comment && !cdata) {
        throw new SourceError("unreadable", "xml_doctype");
      }

      const end = xml.indexOf(comment ? "-->" : "]]>", open);

      if (end < 0) throw new SourceError("unreadable", "xml");
      if (cdata) handler.text(xml.slice(open + 9, end));
      at = end + 3;
      continue;
    }

    const end = tagEnd(xml, open + 1);

    if (end < 0) throw new SourceError("unreadable", "xml");

    if (next === 47) {
      handler.close(localName(xml.slice(open + 2, end).trim()));
    } else {
      const selfClosing = xml.charCodeAt(end - 1) === 47;
      const tag = xml.slice(open + 1, selfClosing ? end - 1 : end);
      const space = tag.search(/\s/);
      const name = localName(space < 0 ? tag : tag.slice(0, space));

      handler.open(name, space < 0 ? "" : tag.slice(space), selfClosing);
      if (selfClosing) handler.close(name);
    }

    at = end + 1;
  }
}
