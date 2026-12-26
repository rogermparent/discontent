import { readAd, type AdReading, type AdTerm } from "./readAd";
import type { ResumeLine } from "./resumeLines";
import { findWay, readWords, type Word } from "./words";

export interface ResumeToMatch {
  slug: string;
  /** What to call it: the job and the company it was written for. */
  name: string;
  lines: ResumeLine[];
}

/** A line of another resume that says what this one doesn't. */
export interface LineElsewhere extends ResumeLine {
  slug: string;
  name: string;
}

export interface AdMatch extends Pick<AdReading, "checks" | "skipped"> {
  /** On this resume, with its own words for it when they differ. */
  has: (AdTerm & { as?: string; where: string })[];
  /** Not on this resume, and where another one has it. */
  elsewhere: (AdTerm & { lines: LineElsewhere[] })[];
  /** Not on any resume. */
  nowhere: AdTerm[];
  /** Ordinary words of the ad that this resume doesn't use. */
  otherWords: string[];
}

const LINES_SHOWN = 3;
const WORDS_SHOWN = 24;

interface ReadLine extends ResumeLine {
  words: Word[];
}

const read = (lines: ResumeLine[]): ReadLine[] =>
  lines.map((line) => ({ ...line, words: readWords(line.text) }));

/** The line's own words for a term, or nothing when it doesn't say it. */
function saidIn({ text, words }: ReadLine, { ways }: AdTerm) {
  for (const way of ways) {
    const at = findWay(text, words, way);
    if (at >= 0) {
      return text.slice(words[at].start, words[at + way.keys.length - 1].end);
    }
  }
  /* "Controlled the inventory" says "inventory control". */
  for (const { keys, name } of ways) {
    if (name || keys.length < 2) continue;
    for (let at = 0; at < words.length; at++) {
      const near = words.slice(at, at + keys.length + 1);
      const places = keys.map((key) => near.findIndex((w) => w.key === key));
      if (places.includes(-1)) continue;
      const [first, last] = [Math.min(...places), Math.max(...places)];
      return text.slice(near[first].start, near[last].end);
    }
  }
  return undefined;
}

/**
 * An ad against a resume, by the words alone. It says what is there and what
 * isn't, and points at lines the person already wrote; it writes nothing.
 */
export function matchAd(
  ad: string,
  resume: ResumeToMatch,
  others: ResumeToMatch[],
  { ignore, readAll }: { ignore?: string[]; readAll?: boolean } = {},
): AdMatch {
  const { terms, words, checks, skipped } = readAd(ad, {
    ignore,
    readAll,
    ownSkills: [resume, ...others].flatMap(({ lines }) =>
      lines.filter(({ where }) => where === "Skills").map(({ text }) => text),
    ),
  });
  const here = read(resume.lines);
  const there = others.flatMap(({ slug, name, lines }) =>
    read(lines).map((line) => ({ ...line, slug, name })),
  );

  const match: AdMatch = {
    has: [],
    elsewhere: [],
    nowhere: [],
    otherWords: [],
    checks,
    skipped,
  };
  for (const term of terms) {
    const line = here.find((line) => saidIn(line, term) !== undefined);
    if (line) {
      const as = saidIn(line, term);
      const same = as?.toLowerCase() === term.label.toLowerCase();
      match.has.push({ ...term, where: line.where, as: same ? undefined : as });
      continue;
    }
    /* A copied resume repeats its lines; each is worth showing once. */
    const lines = new Map<string, LineElsewhere>();
    for (const line of there) {
      if (lines.size === LINES_SHOWN) break;
      if (lines.has(line.text) || saidIn(line, term) === undefined) continue;
      const { text, where, slug, name } = line;
      lines.set(text, { text, where, slug, name });
    }
    if (lines.size > 0) {
      match.elsewhere.push({ ...term, lines: [...lines.values()] });
    } else {
      match.nowhere.push(term);
    }
  }

  const used = new Set(
    here.flatMap(({ words }) => words.map(({ key }) => key)),
  );
  match.otherWords = words
    .filter(({ key }) => !used.has(key))
    .slice(0, WORDS_SHOWN)
    .map(({ label }) => label);
  return match;
}
