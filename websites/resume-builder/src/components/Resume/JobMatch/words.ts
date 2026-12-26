/** One word of a text, with where it stands and the form it is compared by. */
export interface Word {
  text: string;
  key: string;
  start: number;
  end: number;
}

/*
 * "C++", "C#", ".NET", "Node.js" and "R&D" are one word each. A slash or a
 * hyphen parts two, so "CI/CD" and "front-end" read like "CI CD" and
 * "front end".
 */
const WORD =
  /(?:(?<![\p{L}\p{N}])\.(?=\p{Lu}))?[\p{L}\p{N}]+(?:['’&.+#][\p{L}\p{N}]+)*[+#]*/gu;

/** Words whose shorter form is another trade: "account" isn't "accounting". */
const WHOLE = new Set([
  "accounting",
  "catering",
  "consulting",
  "engineering",
  "marketing",
  "nursing",
]);

/**
 * A word cut down to what its forms share: "managed", "managing" and
 * "management" are one. The result is for comparing, never for showing.
 */
export function wordKey(word: string): string {
  let key = word
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[’']s?$/, "");
  if (!/^[a-z]{4,40}$/.test(key) || WHOLE.has(key)) return key;

  if (/ies$/.test(key) && key.length > 4) key = key.slice(0, -3) + "y";
  else if (/(ss|sh|ch|x|zz)es$/.test(key)) key = key.slice(0, -2);
  else if (/s$/.test(key) && !/(ss|us|[^p]is)$/.test(key))
    key = key.slice(0, -1);
  if (WHOLE.has(key)) return key;

  const cut =
    /^(.*[aeiouy].*)ing$/.exec(key) ??
    /^(.*[aeiouy].*[^e])ed$/.exec(key) ??
    /^(.{4,}[st])ion$/.exec(key);
  if (cut && cut[1].length >= 3) {
    key = cut[1].endsWith("i") ? cut[1].slice(0, -1) + "y" : cut[1];
  }
  key = key.replace(/e$/, "");
  key = key.replace(/^(.{5,})at$/, "$1");
  key = key.replace(/^(.{5,})ment$/, "$1").replace(/e$/, "");
  return key.replace(/(.)\1$/, "$1");
}

export function readWords(text: string): Word[] {
  return Array.from(text.matchAll(WORD), (match) => ({
    text: match[0],
    key: wordKey(match[0]),
    start: match.index,
    end: match.index + match[0].length,
  }));
}

/** One way of writing a term, as the words it is made of. */
export interface Way {
  keys: string[];
  /**
   * Set for a name that is also an ordinary word (Excel, Go, R): it has to be
   * written just like this, and not be the start of "Excel in this role".
   */
  name?: string[];
}

const wayOf = (text: string): Way => ({
  keys: readWords(text).map(({ key }) => key),
});

/** "JavaScript", or "!Excel" for a name that is also an ordinary word. */
export function readWay(written: string): Way {
  if (!written.startsWith("!")) return wayOf(written);
  const text = written.slice(1);
  return { ...wayOf(text), name: readWords(text).map(({ text }) => text) };
}

const AFTER_A_VERB =
  /^\s+(?:in|at|the|a|an|to|as|above|beyond|with|by|up|into|through|out|your|our|all|quickly)\b/i;
const NOT_A_NAME_AFTER = /(?:series|vitamin|class|grade|type|hepatitis)\s+$/i;

function isTheName(text: string, words: Word[], at: number, name: string[]) {
  if (!name.every((part, i) => words[at + i].text === part)) return false;
  const after = text.slice(words[at + name.length - 1].end);
  if (/^\s*[-&’']/.test(after)) return false;
  if (NOT_A_NAME_AFTER.test(text.slice(0, words[at].start))) return false;
  return at > 0 || !AFTER_A_VERB.test(after);
}

/** Where a term starts in a text's words, from `from` on, or -1. */
export function findWay(
  text: string,
  words: Word[],
  { keys, name }: Way,
  from = 0,
): number {
  if (keys.length === 0) return -1;
  for (let at = from; at + keys.length <= words.length; at++) {
    if (
      keys.every((key, i) => words[at + i].key === key) &&
      (!name || isTheName(text, words, at, name))
    ) {
      return at;
    }
  }
  return -1;
}
