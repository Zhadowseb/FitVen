// Reads single files out of a zip (.docx and .xlsx are zips). Pure, and with
// no library: the unpacking is the platform's own DecompressionStream, which
// Deno and Node both have.
//
// The file is a stranger's. What it says about its own sizes is not believed:
// the bytes are counted as they are unpacked, in small steps, and it stops at
// the limit - for one file and for all of them together. A zip that is
// encrypted, in the 64-bit format or has two files of one name is refused.

import { SourceError } from "./source.ts";

export const MAX_ZIP_ENTRIES = 2000;
// All that is unpacked from one file. A workbook of a year's training is a few
// megabytes; the function has two seconds of processor time.
export const MAX_UNPACKED_BYTES = 12 * 1024 * 1024;
// Packed bytes handed over at a time: one step can grow about a thousandfold.
const STEP_BYTES = 8 * 1024;

type Entry = { method: number; packed: number; at: number };

export type Zip = { names: string[]; read: (name: string) => Promise<Uint8Array | null> };

const bad = (kind: string) => new SourceError("unreadable", kind);

function findEnd(view: DataView): number {
  const last = view.byteLength - 22;

  for (let at = last; at >= 0 && at >= last - 65_535; at -= 1) {
    if (view.getUint32(at, true) === 0x06054b50) {
      return at;
    }
  }

  throw bad("zip_end");
}

async function inflate(packed: Uint8Array, room: number): Promise<Uint8Array> {
  const stream = new DecompressionStream("deflate-raw");
  const writer = stream.writable.getWriter();
  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let stopped = false;

  // Fails together with the reading below, which is where it is told.
  writer.closed.catch(() => {});

  const feeding = (async () => {
    for (let at = 0; at < packed.length && !stopped; at += STEP_BYTES) {
      await writer.ready;
      await writer.write(packed.slice(at, at + STEP_BYTES));
    }

    if (!stopped) {
      await writer.close();
    }
  })().catch(() => {});

  try {
    for (;;) {
      const { done, value } = await reader.read();

      if (done) {
        break;
      }

      total += value.length;

      if (total > room) {
        throw new SourceError("too_long", "zip_unpacked_size");
      }

      chunks.push(value);
    }
  } catch (error) {
    stopped = true;
    reader.cancel().catch(() => {});
    writer.abort().catch(() => {});

    throw error instanceof SourceError ? error : bad("zip_data");
  }

  await feeding;

  const result = new Uint8Array(total);
  let at = 0;

  for (const chunk of chunks) {
    result.set(chunk, at);
    at += chunk.length;
  }

  return result;
}

export function openZip(bytes: Uint8Array): Zip {
  if (bytes.length < 22) {
    throw bad("zip_end");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEnd(view);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);

  if (count === 0xffff || at === 0xffffffff) {
    throw bad("zip64");
  }

  if (count > MAX_ZIP_ENTRIES) {
    throw bad("zip_entries");
  }

  const entries = new Map<string, Entry>();
  const names = new TextDecoder();

  for (let index = 0; index < count; index += 1) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50) {
      throw bad("zip_directory");
    }

    const flags = view.getUint16(at + 8, true);
    const nameLength = view.getUint16(at + 28, true);
    const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength));

    if (flags & 1) {
      throw new SourceError("file_type", "zip_encrypted");
    }

    if (entries.has(name)) {
      throw bad("zip_twice");
    }

    entries.set(name, {
      method: view.getUint16(at + 10, true),
      packed: view.getUint32(at + 20, true),
      at: view.getUint32(at + 42, true),
    });
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }

  let unpacked = 0;

  return {
    names: [...entries.keys()],
    read: async (name) => {
      const entry = entries.get(name);

      if (!entry) {
        return null;
      }

      if (entry.at + 30 > bytes.length || view.getUint32(entry.at, true) !== 0x04034b50) {
        throw bad("zip_entry");
      }

      const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true);

      if (start + entry.packed > bytes.length) {
        throw bad("zip_entry");
      }

      const packed = bytes.subarray(start, start + entry.packed);
      const room = MAX_UNPACKED_BYTES - unpacked;
      let data: Uint8Array;

      if (entry.method === 0) {
        if (packed.length > room) {
          throw new SourceError("too_long", "zip_unpacked_size");
        }

        data = packed;
      } else if (entry.method === 8) {
        data = await inflate(packed, room);
      } else {
        throw bad("zip_method");
      }

      unpacked += data.length;

      return data;
    },
  };
}
