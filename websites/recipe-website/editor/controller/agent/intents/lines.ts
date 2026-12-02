/**
 * One ask per line (57a, Roger's 56 b01). The person says where the parts
 * of an ask are: each non-empty line is its own part, always, with a list
 * marker (`1.`, `1)`, `-`, `*`, `•`) stripped. A single line runs as one
 * ask, exactly as before. `compound.ts` reads each line as a part; the
 * intent row counts them the same way.
 *
 * Pure and browser-safe (no server imports): `/curator`'s intent row reads
 * it as the person types.
 */

/**
 * The most lines one ask runs as parts (57a, Da1): more is said, never run.
 * An ask the curator splits by itself keeps 56b's `PARTS_MAX`.
 */
export const ASK_LINES_MAX = 8;

/** A list marker at a line's start: "1.", "2)", "-", "*", "•". */
const MARKER = /^\s*(?:\d{1,2}[.)]|[-*•])(?:\s+|$)/;

/** An ask's lines: each non-empty one, its list marker gone, trimmed. */
export function askLines(prompt: string): string[] {
  return prompt
    .split(/\r\n|[\r\n\u2028\u2029]/)
    .map((line) => line.replace(MARKER, "").trim())
    .filter((line) => line !== "");
}

/** A line as an answer quotes it: one line, at most `max` characters. */
export function quoteLine(text: string, max = 80): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
