/**
 * One ask per line (57a, Roger's 56 b01). The person says where the parts
 * of an ask are: each non-empty line is its own part, with a list marker
 * (`1.`, `1)`, `-`, `*`, `•`) stripped. A single line runs as one ask,
 * exactly as before. `compound.ts` reads each line as a part; the intent
 * row counts them the same way (`lineAsks` in `guess.ts`).
 *
 * Da10 (a): a line ending in ":" heads a list — it and the lines under it,
 * up to a blank line or the next such heading, are one ask, read as the
 * heading and its items joined ("Import these: https://a, https://b").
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

/** A line that heads a list (Da10 a): it ends in a colon. */
const HEADING = /:$/;

/** One ask of an ask's lines. */
export interface AskLine {
  text: string;
  /**
   * Da10 (a): a heading and the list under it, joined — its "these" or
   * "them" is that list, never another line.
   */
  list?: true;
}

/**
 * An ask's lines: each non-empty one, its list marker gone, trimmed — and a
 * line ending in ":" with the lines under it (up to a blank line or the
 * next heading) as one, its items joined with ", " (Da10 a).
 */
export function readAskLines(prompt: string): AskLine[] {
  const asks: AskLine[] = [];
  let list: { heading: string; items: string[] } | undefined;
  const close = () => {
    if (!list) return;
    asks.push(
      list.items.length > 0
        ? { text: `${list.heading} ${list.items.join(", ")}`, list: true }
        : { text: list.heading },
    );
    list = undefined;
  };
  for (const raw of prompt.split(/\r\n|[\r\n\u2028\u2029]/)) {
    const line = raw.replace(MARKER, "").trim();
    if (line === "") {
      /* A blank line ends a list; a bare marker ("-") is no line at all. */
      if (raw.trim() === "") close();
      continue;
    }
    if (HEADING.test(line)) {
      close();
      list = { heading: line, items: [] };
    } else if (list) {
      list.items.push(line.replace(/[\s,;]+$/, ""));
    } else {
      asks.push({ text: line });
    }
  }
  close();
  return asks;
}

/** An ask's lines as words (`readAskLines`'s texts). */
export const askLines = (prompt: string): string[] =>
  readAskLines(prompt).map((line) => line.text);

/** A line as an answer quotes it: one line, at most `max` characters. */
export function quoteLine(text: string, max = 80): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}
