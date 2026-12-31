import { normalizeLineEndings } from "../Markdown/normalize";

/**
 * Citations in an article: `[^harbour]` after a claim, and the source once,
 * anywhere in the text, up to a blank line:
 *
 *     [^harbour]: Harbour timetable review
 *     by: Port Office
 *     url: https://example.org/review
 *     published: 2024-03-02
 *
 * and, once, who to credit, as `Name: what they did`, a line each:
 *
 *     [^credits]:
 *     Ada Reed: found the 1902 plans
 *
 * These are Markdown's own footnote marks, so the text still reads as Markdown
 * wherever else it is opened. `packages/pages-collection/docs/citations.md` says what each line holds.
 *
 * Everything in a source is plain text: nothing here is read as Markdown or
 * HTML, and only an http or https address becomes a link.
 */
export interface Source {
  key: string;
  title: string;
  /** Who wrote it and who published it, in the order given. */
  by: string[];
  url?: string;
  archive?: string;
  /** As written: `readableDate` turns 2024-03-02 into words. */
  published?: string;
  read?: string;
  quote?: string;
}

/** Somebody the page credits, by the name they go by. */
export interface Credit {
  name: string;
  did: string;
}

export interface ReadSources {
  /** The text without its sources and credits. */
  body: string;
  sources: Map<string, Source>;
  credits: Credit[];
  /** What the writer has to put right, in plain sentences. */
  problems: string[];
}

type Field = "by" | "url" | "archive" | "published" | "read" | "quote";

const FIELDS: Record<string, Field> = {
  by: "by",
  author: "by",
  publisher: "by",
  url: "url",
  archive: "archive",
  published: "published",
  read: "read",
  quote: "quote",
};

/** A source's first line. Four spaces in front would make it code. */
const FIRST_LINE = /^ {0,3}\[\^([^\]\n]+)\]:[ \t]*(.*)$/;
/** `url: …`, with or without the dash and indent of a list. */
const FIELD_LINE = /^\s*(?:[-*][ \t]+)?([a-z]+)[ \t]*:(?!\/\/)[ \t]*(.*)$/i;
/**
 * The credits' first line. Forgiving, because names that aren't read as credits
 * are shown to everybody: any indent, "credit" too, and the colon can be missing.
 */
const CREDITS_LINE = /^\s*\[\^\s*credits?\s*\][ \t]*:?(.*)$/i;
/** The heading over them, if one was typed: the box has its own. */
const CREDITS_HEADING = /^\s*#{1,6}[ \t]+credits?[ \t#:]*$/i;
/** What starts something else, so it can't carry on a source's last line. */
const OTHER_BLOCK = /^\s*(?:$|`{3}|~{3}|#{1,6}\s|<|>|\|)/;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** A citation in running text; its key is `keyOf` what is inside. */
export const MARK = /\[\^([^\]\n]+)\]/;

/** `[^Harbour Review]` and `[^harbour-review]` are one source. */
export const keyOf = (written: string) =>
  written.trim().toLowerCase().replace(/\s+/g, "-");

/** The address as a link may carry it, or undefined for one it may not. */
export function webAddress(written: string): string | undefined {
  if (!/^https?:\/\//i.test(written) || !URL.canParse(written)) return;
  return new URL(written).href;
}

/** "example.org" for https://www.example.org/a. */
export const siteOf = (url: string) =>
  new URL(url).hostname.replace(/^www\./, "");

const MONTH = { month: "long", year: "numeric" } as const;

/** 2024-03-02 as "March 2, 2024", 2024-03 as "March 2024", else as written. */
export function readableDate(written: string): string {
  const found = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(written);
  if (!found) return written;
  const [, year, month, day = "01"] = found;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  /* No such day: JavaScript would call February 30 the first of March. */
  if (
    Number.isNaN(date.getTime()) ||
    !date.toISOString().startsWith(`${year}-${month}-${day}`)
  ) {
    return written;
  }
  return date.toLocaleDateString("en-US", {
    ...MONTH,
    ...(found[3] && { day: "numeric" }),
    timeZone: "UTC",
  });
}

/** Without the quotation marks around it, straight or curly. */
const unquoted = (text: string) =>
  text.replace(/^["“”]\s*([\s\S]*?)\s*["“”]$/, "$1");

/** `- Ada Reed: found the plans`. A name can hold a colon with no space after. */
function readCredit(line: string): Credit | undefined {
  const text = line.trim().replace(/^(?:[-*+•]|\d+[.)])\s+/, "");
  if (!text) return;
  const [, name, did] = /^(.+?):(?:\s+(.*))?$/.exec(text) ?? [, text, ""];
  return { name: name!.trim(), did: did?.trim() ?? "" };
}

function readSource(
  key: string,
  written: string,
  lines: string[],
  problems: string[],
): Source {
  const values: Partial<Record<Field, string[]>> = {};
  const title: string[] = [];
  let last = title;
  for (const [index, line] of lines.entries()) {
    const [, name, value = ""] = (index > 0 && FIELD_LINE.exec(line)) || [];
    const field = name && FIELDS[name.toLowerCase()];
    if (field) {
      last = [value];
      if (field === "by") (values.by ??= []).push(value);
      else if (values[field]) {
        problems.push(`[^${written}] has two “${field}:” lines.`);
      } else values[field] = last;
      continue;
    }
    if (name) {
      problems.push(
        `[^${written}] has a line starting “${name}:”. The names are by, url, published, read, archive and quote.`,
      );
    }
    last.push(line.trim());
  }
  const text = (field: Field) =>
    values[field]?.join(" ").trim().replace(/\s+/g, " ") || undefined;
  const address = (field: "url" | "archive", from = text(field)) => {
    if (!from) return;
    const url = webAddress(from);
    if (!url) {
      problems.push(
        `[^${written}] has an address that isn't one: “${from}”. An address starts with https:// or http://.`,
      );
    }
    return url;
  };

  let name = title.join(" ").trim().replace(/\s+/g, " ");
  let url = address("url");
  /* `[^a]: [Title](https://…)` and a bare address, as people do write them. */
  const link = /^\[([^\]]+)\]\((\S+)\)$/.exec(name);
  if (link) {
    name = link[1];
    url ??= address("url", link[2]);
  } else if (webAddress(name)) {
    url ??= webAddress(name);
    name = "";
  }
  if (!name) problems.push(`[^${written}] has no title.`);
  const quote = text("quote");
  return {
    key,
    title: name || (url ? siteOf(url) : written),
    by: (values.by ?? []).map((who) => who.trim()).filter(Boolean),
    url,
    archive: address("archive"),
    published: text("published"),
    read: text("read"),
    quote: quote && unquoted(quote),
  };
}

/**
 * Takes the sources and the credits out of a text. One inside a code block
 * stays there. The credits run on past blank lines, up to a heading, a source
 * or the end, so that no name is left behind in the open.
 */
export function readSources(markdown: string): ReadSources {
  const lines = normalizeLineEndings(markdown).split("\n");
  const sources = new Map<string, Source>();
  const credits: Credit[] = [];
  const problems: string[] = [];
  const body: string[] = [];
  let fence: string | undefined;
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at];
    const mark = FENCE.exec(line)?.[1];
    if (mark && !fence) fence = mark;
    else if (mark && fence && mark.startsWith(fence)) fence = undefined;
    const credited = fence ? null : CREDITS_LINE.exec(line);
    if (credited) {
      const own = [credited[1]];
      while (
        at + 1 < lines.length &&
        !/^\s*#{1,6}\s/.test(lines[at + 1]) &&
        (CREDITS_LINE.test(lines[at + 1]) || !FIRST_LINE.test(lines[at + 1]))
      ) {
        own.push(lines[++at].replace(CREDITS_LINE, "$1"));
      }
      credits.push(...own.flatMap((text) => readCredit(text) ?? []));
      while (body.at(-1)?.trim() === "") body.pop();
      if (CREDITS_HEADING.test(body.at(-1) ?? "")) body.pop();
      body.push("");
      continue;
    }
    const first = fence ? null : FIRST_LINE.exec(line);
    if (!first) {
      body.push(line);
      continue;
    }
    const [, name, title] = first;
    const own = [title];
    while (
      at + 1 < lines.length &&
      !OTHER_BLOCK.test(lines[at + 1]) &&
      !FIRST_LINE.test(lines[at + 1])
    ) {
      own.push(lines[++at]);
    }
    const written = name.trim();
    const key = keyOf(name);
    if (sources.has(key)) {
      problems.push(`[^${written}] is described twice. The first one is used.`);
      continue;
    }
    sources.set(key, readSource(key, written, own, problems));
  }
  return { body: body.join("\n"), sources, credits, problems };
}

/** The known key a misspelt one most likely meant: at most two letters out. */
export function closestKey(
  key: string,
  known: Iterable<string>,
): string | undefined {
  let best: string | undefined;
  let least = Math.min(3, Math.ceil(key.length / 2));
  for (const other of known) {
    const apart = lettersApart(key, other);
    if (apart < least) [best, least] = [other, apart];
  }
  return best;
}

function lettersApart(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        next[j - 1] + 1,
        row[j] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}
