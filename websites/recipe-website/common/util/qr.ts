/**
 * A QR code of some text (ISO/IEC 18004, byte mode), as a grid of modules.
 *
 * Our own rather than a package: this is the one place the app draws a code,
 * the standard doesn't move, and it is small. Byte mode, UTF-8, versions 1 to
 * 40, all eight masks scored; the strongest error correction that doesn't
 * make the code any finer. Checked against a decoder in `test/qr.test.ts`.
 */

export type QrLevel = "L" | "M" | "Q" | "H";

export interface QrCode {
  /** Modules a side, without the quiet zone. */
  size: number;
  version: number;
  level: QrLevel;
  /** Rows of modules; true is dark. */
  modules: boolean[][];
}

/** The quiet zone a scanner needs around a code, in modules. */
export const QR_QUIET = 4;

const LEVELS: QrLevel[] = ["L", "M", "Q", "H"];
/** The two bits a format string says a level with. */
const LEVEL_BITS: Record<QrLevel, number> = { L: 1, M: 0, Q: 3, H: 2 };

/* Per level, for versions 1 to 40: error-correction bytes a block, and
 * how many blocks (tables 9 of the standard). */
const ECC_BYTES: Record<QrLevel, number[]> = {
  L: [
    7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28,
    28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    30, 30,
  ],
  M: [
    10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26,
    26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28,
    28, 28,
  ],
  Q: [
    13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26,
    30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    30, 30,
  ],
  H: [
    17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26,
    28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30,
    30, 30,
  ],
};
const BLOCKS: Record<QrLevel, number[]> = {
  L: [
    1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12,
    12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
  ],
  M: [
    1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17,
    18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49,
  ],
  Q: [
    1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23,
    25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68,
  ],
  H: [
    1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25,
    34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81,
  ],
};

/** Modules left for data and error correction in a version, in bits. */
function rawBits(version: number): number {
  let bits = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    bits -= (25 * align - 10) * align - 55;
    if (version >= 7) bits -= 36;
  }
  return bits;
}

function dataBytes(version: number, level: QrLevel): number {
  return (
    Math.floor(rawBits(version) / 8) -
    ECC_BYTES[level][version - 1] * BLOCKS[level][version - 1]
  );
}

/** Bits of the byte-mode header: the mode, then the length. */
const headerBits = (version: number) => 4 + (version < 10 ? 8 : 16);

const fits = (length: number, version: number, level: QrLevel) =>
  headerBits(version) + length * 8 <= dataBytes(version, level) * 8;

/* GF(256) over x^8 + x^4 + x^3 + x^2 + 1. */
function multiply(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    z ^= ((y >>> i) & 1) * x;
  }
  return z & 0xff;
}

/** The generator polynomial for `degree` bytes, its leading 1 left off. */
function generator(degree: number): number[] {
  const poly = new Array<number>(degree).fill(0);
  poly[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      poly[j] = multiply(poly[j], root) ^ (poly[j + 1] ?? 0);
    }
    root = multiply(root, 2);
  }
  return poly;
}

function remainder(data: number[], divisor: number[]): number[] {
  const rest = divisor.map(() => 0);
  for (const byte of data) {
    const factor = byte ^ rest.shift()!;
    rest.push(0);
    divisor.forEach((coefficient, i) => {
      rest[i] ^= multiply(coefficient, factor);
    });
  }
  return rest;
}

/** The text as a version's codewords: data blocks, then their correction. */
function codewords(
  bytes: Uint8Array,
  version: number,
  level: QrLevel,
): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, headerBits(version) - 4);
  for (const byte of bytes) push(byte, 8);
  const capacity = dataBytes(version, level) * 8;
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8);
  const data: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    data.push(parseInt(bits.slice(i, i + 8).join(""), 2));
  }

  const blockCount = BLOCKS[level][version - 1];
  const eccLength = ECC_BYTES[level][version - 1];
  const total = Math.floor(rawBits(version) / 8);
  const shortBlocks = blockCount - (total % blockCount);
  const shortLength = Math.floor(total / blockCount) - eccLength;
  const divisor = generator(eccLength);
  const blocks: number[][] = [];
  const corrections: number[][] = [];
  for (let i = 0, at = 0; i < blockCount; i++) {
    const length = shortLength + (i < shortBlocks ? 0 : 1);
    const block = data.slice(at, at + length);
    at += length;
    blocks.push(block);
    corrections.push(remainder(block, divisor));
  }
  const out: number[] = [];
  for (let i = 0; i <= shortLength; i++) {
    for (const block of blocks) if (i < block.length) out.push(block[i]);
  }
  for (let i = 0; i < eccLength; i++) {
    for (const block of corrections) out.push(block[i]);
  }
  return out;
}

/** Centres of the alignment patterns, along either side. */
function alignment(version: number): number[] {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step =
    version === 32 ? 26 : Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const out = [6];
  for (let at = version * 4 + 10; out.length < count; at -= step) {
    out.splice(1, 0, at);
  }
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

type Grid = boolean[][];

const grid = (size: number): Grid =>
  Array.from({ length: size }, () => new Array<boolean>(size).fill(false));

/** Format bits for a level and mask, both copies. */
function drawFormat(modules: Grid, level: QrLevel, mask: number): void {
  const size = modules.length;
  const data = (LEVEL_BITS[level] << 3) | mask;
  let rest = data;
  for (let i = 0; i < 10; i++) rest = (rest << 1) ^ ((rest >>> 9) * 0x537);
  const bits = ((data << 10) | rest) ^ 0x5412;
  const bit = (i: number) => ((bits >>> i) & 1) === 1;
  for (let i = 0; i <= 5; i++) modules[i][8] = bit(i);
  modules[7][8] = bit(6);
  modules[8][8] = bit(7);
  modules[8][7] = bit(8);
  for (let i = 9; i < 15; i++) modules[8][14 - i] = bit(i);
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = bit(i);
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = bit(i);
  modules[size - 8][8] = true;
}

/** How hard a grid is to scan, by the standard's four rules. */
function penalty(modules: Grid): number {
  const size = modules.length;
  let score = 0;
  let dark = 0;
  /* A finder's 1:1:3:1:1, with its light run on either side. */
  const finder = [true, false, true, true, true, false, true];
  const lines: boolean[][] = [
    ...modules,
    ...modules.map((_, x) => modules.map((row) => row[x])),
  ];
  for (const line of lines) {
    for (let start = 0; start < size;) {
      let end = start + 1;
      while (end < size && line[end] === line[start]) end++;
      if (end - start >= 5) score += end - start - 2;
      start = end;
    }
    for (let at = 0; at + 7 <= size; at++) {
      if (!finder.every((value, i) => line[at + i] === value)) continue;
      const light = (from: number) => {
        for (let i = from; i < from + 4; i++) {
          if (i >= 0 && i < size && line[i]) return false;
        }
        return true;
      };
      if (light(at - 4)) score += 40;
      if (light(at + 7)) score += 40;
    }
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++;
      if (
        x + 1 < size &&
        y + 1 < size &&
        modules[y][x] === modules[y][x + 1] &&
        modules[y][x] === modules[y + 1][x] &&
        modules[y][x] === modules[y + 1][x + 1]
      ) {
        score += 3;
      }
    }
  }
  return (
    score +
    Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size)) * 10
  );
}

/** The code for `text`, or null when it is longer than any code holds. */
export function qrCode(text: string): QrCode | null {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= 40 && !fits(bytes.length, version, "L")) version++;
  if (version > 40) return null;
  const level = [...LEVELS]
    .reverse()
    .find((each) => fits(bytes.length, version, each))!;

  const size = version * 4 + 17;
  const modules = grid(size);
  const fixed = grid(size);
  const set = (x: number, y: number, value: boolean) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    modules[y][x] = value;
    fixed[y][x] = true;
  };

  for (let i = 0; i < size; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  for (const [cx, cy] of [
    [3, 3],
    [size - 4, 3],
    [3, size - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        set(cx + dx, cy + dy, ring !== 2 && ring !== 4);
      }
    }
  }
  const centres = alignment(version);
  const last = centres.length - 1;
  centres.forEach((cy, row) => {
    centres.forEach((cx, column) => {
      const corner =
        (row === 0 && column === 0) ||
        (row === 0 && column === last) ||
        (row === last && column === 0);
      if (corner) return;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    });
  });
  if (version >= 7) {
    let rest = version;
    for (let i = 0; i < 12; i++) rest = (rest << 1) ^ ((rest >>> 11) * 0x1f25);
    const bits = (version << 12) | rest;
    for (let i = 0; i < 18; i++) {
      const value = ((bits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(a, b, value);
      set(b, a, value);
    }
  }
  /* The format's places, so no data lands there; its bits come with the mask. */
  for (let i = 0; i < 9; i++) {
    fixed[i][8] = true;
    fixed[8][i] = true;
  }
  for (let i = 0; i < 8; i++) {
    fixed[8][size - 1 - i] = true;
    fixed[size - 1 - i][8] = true;
  }

  const data = codewords(bytes, version, level);
  let next = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const upward = ((right + 1) & 2) === 0;
      const y = upward ? size - 1 - step : step;
      for (let x = right; x > right - 2; x--) {
        if (fixed[y][x] || next >= data.length * 8) continue;
        modules[y][x] = ((data[next >>> 3] >>> (7 - (next & 7))) & 1) === 1;
        next++;
      }
    }
  }

  let best: { modules: Grid; score: number } | undefined;
  MASKS.forEach((masked, mask) => {
    const candidate = modules.map((row, y) =>
      row.map((value, x) => value !== (!fixed[y][x] && masked(x, y))),
    );
    drawFormat(candidate, level, mask);
    const score = penalty(candidate);
    if (!best || score < best.score) best = { modules: candidate, score };
  });
  return { size, version, level, modules: best!.modules };
}

/** The dark modules as one SVG path, in modules, quiet zone included. */
export function qrPath({ modules }: QrCode): string {
  return modules
    .flatMap((row, y) => {
      const runs: string[] = [];
      for (let x = 0; x < row.length; x++) {
        if (!row[x]) continue;
        const start = x;
        while (row[x + 1]) x++;
        const length = x - start + 1;
        runs.push(
          `M${start + QR_QUIET} ${y + QR_QUIET}h${length}v1h-${length}z`,
        );
      }
      return runs;
    })
    .join("");
}
