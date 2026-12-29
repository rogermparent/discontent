/**
 * A paper cookbook's index, read into lines a search can use: the dish and
 * the page it is on. Pure and browser-safe.
 *
 * The text comes from a photo a model transcribed or from words a person
 * pasted. Only lines that end in a page number are kept, so a page that is
 * not an index (a recipe, a chapter's opening) leaves nothing behind.
 *
 * What an index page looks like, and what this reads:
 *
 *     Beans                                heading: no page of its own
 *       black, soup, 112                   "black, soup" under "Beans"
 *       white, stew, 98, 101               two pages
 *     Braised short ribs, 214
 *     Chicken, 40. See also Turkey         the cross-reference is dropped
 *     Lemon tart ........ 301–3            dot leaders, a range
 *     Beans: black, 112; white, 98         sub-entries run on in one line
 *
 * Sub-entries are told by their indent. Where the text has lost its indents,
 * a line that starts in lower case goes under the capitalised one above it.
 */
import { fold } from "./fold";

/** One line of a book's index. */
export interface BookLine {
  /** The entry as the book prints it: "black, soup". */
  text: string;
  /** The entry it stands under: "Beans". */
  under?: string;
  /** Its pages as printed: "214", "98, 101", "301–3". */
  pages: string;
  /** It may have been misread: shown first, until a person has looked. */
  check?: true;
}

/** A book on the shelf. */
export interface CookBook {
  id: string;
  title: string;
  author?: string;
  lines: BookLine[];
}

export const BOOK_TITLE_MAX = 200;
export const BOOK_LINE_MAX = 160;
export const BOOK_PAGES_MAX = 80;
/** The longest index a book may have; the largest printed ones are near 6,000. */
export const BOOK_LINES_MAX = 10_000;
/** No cookbook has more pages: a bigger number is a year or a misreading. */
export const LAST_PAGE = 1999;

const PAGE = String.raw`(?:pp?\.?\s*)?\d{1,4}(?:\s*[–—-]\s*\d{1,4})?(?:ff?|n)?`;
const PAGE_LIST = String.raw`${PAGE}(?:\s*,\s*${PAGE})*`;
/** "Short ribs, 214": a comma or colon before the first page. */
const AFTER_COMMA = new RegExp(
  String.raw`^(.*?)\s*[,:]\s*(${PAGE_LIST})[.,;]?$`,
);
/** "Short ribs  214", "Short ribs 214": only space before it. */
const AFTER_SPACE = new RegExp(String.raw`^(.*?)\s+(${PAGE_LIST})[.,;]?$`);
const ONLY_PAGES = new RegExp(String.raw`^${PAGE_LIST}[.,;]?$`);

/** A page list as it may be stored: "214", "98, 101", "301–3". */
export function isPageList(pages: string): boolean {
  return (
    ONLY_PAGES.test(pages) &&
    (pages.match(/\d+/g) ?? []).every(
      (number) => Number(number) >= 1 && Number(number) <= LAST_PAGE,
    )
  );
}

/** Page numbers written one way: "98,101 , 300 - 302." is "98, 101, 300–302". */
export function tidyPages(pages: string): string {
  return pages
    .trim()
    .replace(/[.,;\s]+$/, "")
    .replace(/pp?\.?\s*(?=\d)/gi, "")
    .replace(/\s*[–—-]\s*/g, "–")
    .replace(/\s*[,;]\s*/g, ", ");
}

/** The first page a line names, to open the book at. */
export function firstPage(pages: string): number {
  return Number(/\d+/.exec(pages)?.[0] ?? 0);
}

interface RawLine {
  indent: number;
  body: string;
}

/** Letters down the side ("B", "A–C"), the running head, a bare page number. */
const FURNITURE = [
  /^\p{Lu}$/u,
  /^\p{Lu}\s*[–—-]\s*\p{Lu}$/u,
  /^\d*\s*(?:the\s+)?(?:recipe\s+|general\s+|subject\s+)?index\s*\d*$/i,
];

/** A tab, or two spaces, is one step in. */
const TAB = "    ";

function rawLines(text: string): RawLine[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .flatMap((line) => {
      const spaced = line.replace(/\u00a0/g, " ").replace(/\t/g, TAB);
      const indent = /^ */.exec(spaced)![0].length;
      const body = spaced
        .trim()
        /* A model's own marks: bullets and bold. */
        .replace(/^[-–—*•·]\s+/, "")
        .replace(/\*+|__+/g, "")
        /* Dot leaders. */
        .replace(/\s*(?:[.·…_]\s*){3,}/g, ", ")
        .replace(/\s*\((?:illus|photo|pictured)[^)]*\)/gi, "")
        .replace(/\s+/g, " ")
        .trim();
      return body && !FURNITURE.some((rule) => rule.test(body))
        ? [{ indent, body }]
        : [];
    });
}

/** A line that breaks off: a comma, an open bracket, a joining word. */
const ENDS_OPEN =
  /(?:,|\([^)]*|\s(?:and|with|in|on|or|of|for|from|the|a|an|to|de|du|des|la|le|al|alla|au|aux|con|&))$/i;

function hasPages(body: string): boolean {
  return AFTER_COMMA.test(body) || AFTER_SPACE.test(body);
}

/**
 * Entries printed over two lines, made one again: only where the break shows
 * (a comma, a joining word, a hyphen, the pages alone on the next line). A
 * break it can't tell from a heading ("Almonds" / "and orange cake, 210" is
 * one) leaves the start of the entry in `under`, where a search finds it.
 */
function joinWrapped(lines: readonly RawLine[]): RawLine[] {
  const joined: RawLine[] = [];
  for (const line of lines) {
    const last = joined.at(-1);
    const onlyPages = ONLY_PAGES.test(line.body);
    if (last) {
      const paged = hasPages(last.body);
      if (onlyPages && (!paged || last.body.endsWith(","))) {
        last.body = `${last.body.replace(/,$/, "")}, ${line.body}`;
        continue;
      }
      if (!paged && !onlyPages) {
        if (/\p{L}-$/u.test(last.body) && /^\p{Ll}/u.test(line.body)) {
          last.body = `${last.body.slice(0, -1)}${line.body}`;
          continue;
        }
        if (ENDS_OPEN.test(last.body)) {
          last.body = `${last.body} ${line.body}`;
          continue;
        }
      }
    }
    /* The page's own number, at its foot. */
    if (onlyPages) continue;
    joined.push({ ...line });
  }
  return joined;
}

function tidyText(text: string): string {
  return text
    .replace(/\s*[,(]?\s*\bcont(?:inued|['’]d|\.|d\.?)\)?$/i, "")
    .replace(/^[\s,.:;–—-]+|[\s,.:;–—-]+$/g, "");
}

/** One entry of a line: its words, and its pages when it has them. */
interface Entry {
  text: string;
  pages?: string;
  check?: true;
}

function readEntry(body: string, commas: boolean): Entry {
  const strict = AFTER_COMMA.exec(body);
  const match = commas && strict ? strict : (AFTER_SPACE.exec(body) ?? strict);
  if (!match) return { text: tidyText(body) };
  const text = tidyText(match[1]);
  const pages = tidyPages(match[2]);
  if (!isPageList(pages)) return { text: tidyText(body) };
  const unsure = text.includes("[?]") || (commas && !strict);
  return { text, pages, ...(unsure ? { check: true as const } : {}) };
}

/**
 * Whether this book puts a comma before the first page. "Lime pie 302, 304"
 * is a vote against: read with commas its name would end in a page.
 */
function usesCommas(lines: readonly RawLine[]): boolean {
  let votes = 0;
  for (const { body } of lines) {
    if (!hasPages(body)) continue;
    const strict = AFTER_COMMA.exec(body);
    votes += strict && !/\d$/.test(strict[1]) ? 1 : -1;
  }
  return votes >= 0;
}

/** What a text came to. */
export interface IndexReading {
  lines: BookLine[];
  /** Lines with words that gave no page and headed nothing. */
  unread: number;
  /**
   * Whether it reads as an index at all. A recipe or a chapter's opening has
   * more lines with no page than with one, and nothing of it should be kept.
   */
  isIndex: boolean;
}

/** Read an index page's text (see the module's note). */
export function parseIndexText(text: string): IndexReading {
  const raw = joinWrapped(rawLines(text));
  const commas = usesCommas(raw);
  const flat = new Set(raw.map(({ indent }) => indent)).size < 2;

  const lines: BookLine[] = [];
  const seen = new Set<string>();
  let unread = 0;
  const keep = (entry: Entry, under: string) => {
    if (
      !entry.pages ||
      !/\p{L}/u.test(entry.text) ||
      entry.text.length > BOOK_LINE_MAX
    ) {
      return false;
    }
    const line: BookLine = {
      text: entry.text,
      ...(under ? { under: under.slice(0, BOOK_LINE_MAX) } : {}),
      pages: entry.pages,
      ...(entry.check ? { check: true as const } : {}),
    };
    const key = bookLineKey(line);
    if (!seen.has(key)) lines.push(line);
    seen.add(key);
    return true;
  };

  /** The entries this line stands under, outermost first. */
  let above: { indent: number; text: string; used: boolean }[] = [];
  /** A heading that never got an entry is a line that was not read. */
  const drop = (from: number) => {
    unread += above.slice(from).filter(({ used }) => !used).length;
    above = above.slice(0, from);
  };

  for (const { indent, body } of raw) {
    /* "Aubergine. See Eggplant" is no entry; "Beans. See also Peas" heads one. */
    const cross = /[.,;(]?\s*\bsee(\s+also)?\b/i.exec(body);
    const own = cross ? body.slice(0, cross.index) : body;
    if (!own.trim() || (cross && !cross[1] && !hasPages(own))) continue;

    const lower = /^\p{Ll}/u.test(own);
    const nested = flat ? (lower ? 1 : 0) : indent;
    /* A space more or less is the photo's, not the book's. */
    const depth = above.findIndex((entry) => entry.indent + 2 > nested);
    if (flat) drop(lower ? Math.min(1, above.length) : 0);
    else if (depth >= 0) drop(depth);

    /* "98; 101" is a page list; "black, 112; white, 98" is two entries. */
    const parts = own.replace(/;\s*(?=\d)/g, ", ").split(/\s*;\s*/);
    const colon = /^([^:]*\p{L}[^:]*):\s*(.*\p{L}.*)$/u.exec(parts[0]);
    const runOn = parts.length > 1 && parts.slice(1).some(hasPages);
    const head = colon && hasPages(colon[2]) ? tidyText(colon[1]) : undefined;
    const first = readEntry(head ? colon![2] : parts[0], commas);

    const outer = above.map((entry) => entry.text);
    const under = (more: string[] = []) => [...outer, ...more].join(", ");
    let used = keep(first, under(head ? [head] : []));
    const heading = head ?? first.text;
    if (runOn) {
      for (const part of parts.slice(1)) {
        if (keep(readEntry(part, commas), under([heading]))) used = true;
      }
    }
    if (used) for (const entry of above) entry.used = true;
    /* Too long to be an entry: prose, which heads nothing. */
    if (!used && heading.length > BOOK_LINE_MAX) {
      unread += 1;
      continue;
    }
    if (heading) {
      above.push({
        indent: flat ? (lower ? 1 : 0) : indent,
        text: heading,
        used,
      });
    }
  }
  drop(0);
  return { lines, unread, isIndex: lines.length > 0 && lines.length >= unread };
}

/** What makes two lines the same one: accents, case and spacing aside. */
export function bookLineKey({
  text,
  under = "",
  pages,
}: Pick<BookLine, "text" | "under" | "pages">): string {
  return [under, text, tidyPages(pages)]
    .map((part) => fold(part).replace(/\s+/g, " ").trim())
    .join("|");
}

const COLLATOR = new Intl.Collator("en", {
  sensitivity: "base",
  numeric: true,
});

/** A book's own order: by heading, then the entries under it. */
export function sortBookLines(lines: readonly BookLine[]): BookLine[] {
  return [...lines].sort(
    (a, b) =>
      COLLATOR.compare(a.under ?? a.text, b.under ?? b.text) ||
      Number(!!a.under) - Number(!!b.under) ||
      COLLATOR.compare(a.text, b.text) ||
      firstPage(a.pages) - firstPage(b.pages),
  );
}

/** `lines` with those of `more` it does not have yet, in the book's order. */
export function mergeBookLines(
  lines: readonly BookLine[],
  more: readonly BookLine[],
): { lines: BookLine[]; added: number } {
  const have = new Set(lines.map(bookLineKey));
  const fresh = more.filter((line) => {
    const key = bookLineKey(line);
    if (have.has(key)) return false;
    have.add(key);
    return true;
  });
  return { lines: sortBookLines([...lines, ...fresh]), added: fresh.length };
}
