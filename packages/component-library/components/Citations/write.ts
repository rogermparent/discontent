import { slugKey } from "@discontent/cms/util/slugKey";
import { keyOf } from "./sources";

/** A source as the "Cite" panel holds it: what was typed, field by field. */
export interface SourceDraft {
  title: string;
  by: string;
  url: string;
  published: string;
  read: string;
  archive: string;
  quote: string;
}

export const EMPTY_SOURCE: SourceDraft = {
  title: "",
  by: "",
  url: "",
  published: "",
  read: "",
  archive: "",
  quote: "",
};

/** The order the lines are written in. */
const LINES = ["by", "url", "published", "read", "archive", "quote"] as const;

const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

/** A short key from the title's first words, free in this text. */
export function newKey(title: string, taken: Iterable<string>): string {
  const words = slugKey(title).split("-").filter(Boolean);
  const base = keyOf(words.slice(0, 3).join("-")) || "source";
  /* Those two names are the credits box's. */
  const used = new Set([...taken, "credit", "credits"]);
  let key = base;
  for (let n = 2; used.has(key); n++) key = `${base}-${n}`;
  return key;
}

/** The source as lines of the text. */
export function sourceText(key: string, draft: SourceDraft): string {
  return [
    `[^${key}]: ${oneLine(draft.title)}`,
    ...LINES.map((field) => [field, oneLine(draft[field])])
      .filter(([, value]) => value)
      .map(([field, value]) => `${field}: ${value}`),
  ].join("\n");
}

/**
 * Where a mark goes: the cursor, before any space a phone's keyboard left
 * there. With no cursor placed yet, after the last words of the article.
 */
export function markPlace(text: string, cursor: number): number {
  let at = cursor;
  if (at === 0) {
    const sources = text.search(/^ {0,3}\[\^[^\]\n]+\]:/m);
    at = sources === -1 ? text.length : sources;
    return text.slice(0, at).trimEnd().length;
  }
  while (at > 0 && /[ \t]/.test(text[at - 1])) at--;
  return at;
}

/** What to put after the text so a source starts on a line of its own. */
export function gapBefore(text: string): string {
  if (!text || text.endsWith("\n\n")) return "";
  return text.endsWith("\n") ? "\n" : "\n\n";
}
