import type { Key } from "./types";

/**
 * A key as bytes whose plain byte order is the key order: `null`, `false`,
 * `true`, numbers, strings (by UTF-8), and a shorter tuple before a longer one
 * that starts with it. It is the order LMDB gives the same keys
 * (`test/indexStores.test.ts` checks the two against each other), so an
 * adapter that can only sort bytes lists things exactly as LMDB does.
 */
const NULL = 1;
const FALSE = 2;
const TRUE = 3;
const NUMBER = 4;
const STRING = 5;
const END = 0;

function encodePart(part: unknown, out: number[]): void {
  /* LMDB stores `undefined` as `null`: an item with no date still has a key. */
  if (part === null || part === undefined) out.push(NULL);
  else if (part === false) out.push(FALSE);
  else if (part === true) out.push(TRUE);
  else if (typeof part === "number") {
    if (Number.isNaN(part)) throw new TypeError("NaN is not an index key");
    out.push(NUMBER);
    const bytes = new Uint8Array(8);
    /* `+ 0` makes -0 the same key as 0. */
    new DataView(bytes.buffer).setFloat64(0, part + 0);
    /* Sign bit flipped, and every bit of a negative, sorts IEEE 754 as bytes. */
    const negative = bytes[0] >= 0x80;
    for (let i = 0; i < 8; i++) {
      out.push(
        negative ? bytes[i] ^ 0xff : i === 0 ? bytes[i] ^ 0x80 : bytes[i],
      );
    }
  } else if (typeof part === "string") {
    out.push(STRING);
    /* 0 ends a string, so 0 and 1 inside one are escaped, in order. */
    for (const byte of new TextEncoder().encode(part)) {
      if (byte <= 1) out.push(1, byte + 1);
      else out.push(byte);
    }
    out.push(END);
  } else {
    throw new TypeError(`Not an index key: ${JSON.stringify(part)}`);
  }
}

export function encodeKey(key: Key): Uint8Array {
  const out: number[] = [];
  for (const part of Array.isArray(key) ? key : [key]) encodePart(part, out);
  return Uint8Array.from(out);
}

export function compareKeys(a: Key, b: Key): number {
  return Buffer.compare(encodeKey(a), encodeKey(b));
}

/**
 * `["a"]` and `"a"` are one key: they encode the same, and LMDB hands either
 * back as `"a"`. Every adapter does, so nothing can depend on which it wrote.
 */
export function plainKey(key: Key): Key {
  if (!Array.isArray(key)) return key ?? null;
  const parts = key.map((part) => part ?? null);
  return parts.length === 1 ? parts[0] : parts;
}
