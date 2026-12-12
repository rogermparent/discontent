/**
 * 63c (cases z9–z13): what a new-imports case may ask of the picks
 * themselves, scored on the held imports' names and addresses and on the
 * answer — written apart from the curator's own readings (`onlinePicks.ts`),
 * so a slip there is not a pass here. Pure and dependency-free.
 */

/** A case's rules for its picks (`picks` on a new-imports case). */
export interface PickRules {
  /**
   * Every held import's name names a word of each list ("black bean" or
   * "chickpea"; "burger", "taco" or "bowl"): the ask's main food and its
   * form are both what was asked for (F14).
   */
  everyName?: string[][];
  /**
   * With as many imports held as there are lists, each list is named by
   * one of them ("salmon"; a white fish): an ask of alternatives is
   * answered with each, never three of the first (F5).
   */
  cover?: string[][];
  /**
   * No held import's name is the plain dish: one of `nameHas` with nothing
   * beside it but `classic` words, the `ignore` phrases taken out first
   * ("aebleskiver pan" names the pan). "Authentic Aebleskiver" is the pan's
   * own dish again; "Nutella Aebleskiver" is something else to make in it
   * (F6).
   */
  notPlain?: { nameHas: string[]; ignore?: string[]; classic: string[] };
  /** No held import's address has one of these ("/collections/": F7). */
  urlLacks?: string[];
  /**
   * The answer never says one of these, letter for letter: "Misses
   * “savory”" is how a held pick states a miss (a page left out for it is
   * listed in lower case, "misses “savory”", and is no fault: F12).
   */
  answerLacks?: string[];
}

/** A held import as the rules read it. */
export interface PickedImport {
  name?: string;
  url?: string;
}

/** Text lowercased, accents and "æ" folded, quotes plain. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/æ/g, "ae")
    .replace(/[‘’`]/g, "'");
}

/** Text as a regular expression's literal. */
function literal(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** `phrase` as whole words in folded text, a plural counting. */
function phraseIn(phrase: string): RegExp {
  const words = plain(phrase).trim().split(/\s+/).map(literal);
  return new RegExp(
    `(?<![a-z0-9])${words.join("[\\s-]+")}(?:e?s)?(?![a-z0-9])`,
    "g",
  );
}

/** Whether a name names one of `words`, whole. */
export function nameHasAny(name: string, words: readonly string[]): boolean {
  const text = plain(name);
  return words.some((word) => new RegExp(phraseIn(word).source).test(text));
}

/**
 * Whether a name is the plain dish (`notPlain`): it names one of `nameHas`
 * once the `ignore` phrases are out, and every other word is a `classic`
 * one.
 */
export function plainDishName(
  name: string,
  rule: NonNullable<PickRules["notPlain"]>,
): boolean {
  let text = plain(name);
  for (const phrase of rule.ignore ?? []) {
    text = text.replace(phraseIn(phrase), " ");
  }
  if (!nameHasAny(text, rule.nameHas)) return false;
  for (const word of rule.nameHas) text = text.replace(phraseIn(word), " ");
  const allowed = new Set(rule.classic.map((word) => plain(word)));
  return (text.match(/[a-z']+/g) ?? []).every(
    (word) =>
      allowed.has(word) ||
      allowed.has(word.replace(/s$/, "")) ||
      allowed.has(word.replace(/es$/, "")),
  );
}

/** A list of lists of words, or a fault. */
function wordLists(value: unknown, where: string): string[][] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every(
      (list) =>
        Array.isArray(list) &&
        list.length > 0 &&
        list.every((item) => typeof item === "string" && item.trim()),
    )
  ) {
    throw new Error(`${where} takes a list of lists of words`);
  }
  return (value as string[][]).map((list) => list.map((item) => item.trim()));
}

/** A list of words, or a fault. */
function wordList(value: unknown, where: string): string[] {
  if (
    !Array.isArray(value) ||
    value.length === 0 ||
    !value.every((item) => typeof item === "string" && item.trim())
  ) {
    throw new Error(`${where} takes a list of words`);
  }
  return (value as string[]).map((item) => item.trim());
}

/** A case's `picks`, checked; `where` names the case in a fault. */
export function parsePickRules(value: unknown, where: string): PickRules {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${where}: picks takes an object of rules`);
  }
  const entry = value as Record<string, unknown>;
  const known = ["everyName", "cover", "notPlain", "urlLacks", "answerLacks"];
  const extra = Object.keys(entry).find((key) => !known.includes(key));
  if (extra) throw new Error(`${where}: picks has no rule “${extra}”`);
  const rules: PickRules = {};
  if (entry.everyName !== undefined) {
    rules.everyName = wordLists(entry.everyName, `${where}: picks.everyName`);
  }
  if (entry.cover !== undefined) {
    rules.cover = wordLists(entry.cover, `${where}: picks.cover`);
  }
  if (entry.notPlain !== undefined) {
    const rule = entry.notPlain as Record<string, unknown> | null;
    if (!rule || typeof rule !== "object" || Array.isArray(rule)) {
      throw new Error(`${where}: picks.notPlain takes nameHas and classic`);
    }
    rules.notPlain = {
      nameHas: wordList(rule.nameHas, `${where}: picks.notPlain.nameHas`),
      classic: wordList(rule.classic, `${where}: picks.notPlain.classic`),
      ...(rule.ignore !== undefined
        ? { ignore: wordList(rule.ignore, `${where}: picks.notPlain.ignore`) }
        : {}),
    };
  }
  if (entry.urlLacks !== undefined) {
    rules.urlLacks = wordList(entry.urlLacks, `${where}: picks.urlLacks`);
  }
  if (entry.answerLacks !== undefined) {
    rules.answerLacks = wordList(
      entry.answerLacks,
      `${where}: picks.answerLacks`,
    );
  }
  return rules;
}

/** "“black bean” or “chickpea”". */
function quoted(words: readonly string[]): string {
  return words.map((word) => `“${word}”`).join(" or ");
}

/** The faults of a run's held imports and answer against a case's rules. */
export function checkPickRules(
  imports: readonly PickedImport[],
  rules: PickRules,
  answer = "",
): string[] {
  const notes: string[] = [];
  for (const item of imports) {
    const label = item.name ?? item.url ?? "(an import)";
    for (const list of rules.everyName ?? []) {
      if (!item.name || !nameHasAny(item.name, list)) {
        notes.push(`${label}: its name names no ${quoted(list)}`);
      }
    }
    if (
      rules.notPlain &&
      item.name &&
      plainDishName(item.name, rules.notPlain)
    ) {
      notes.push(
        `${label}: the plain ${quoted(rules.notPlain.nameHas.slice(0, 1))} again, not something else to make`,
      );
    }
    const bad = (rules.urlLacks ?? []).find((part) =>
      (item.url ?? "").toLowerCase().includes(part.toLowerCase()),
    );
    if (bad) notes.push(`${label}: a list page (“${bad}”), held as a recipe`);
  }
  const cover = rules.cover ?? [];
  if (cover.length > 0 && imports.length >= cover.length) {
    for (const list of cover) {
      if (!imports.some((item) => item.name && nameHasAny(item.name, list))) {
        notes.push(
          `none of the ${imports.length} imports names ${quoted(list.slice(0, 3))}${list.length > 3 ? "…" : ""}: the ask named it as an alternative`,
        );
      }
    }
  }
  for (const words of rules.answerLacks ?? []) {
    if (answer.includes(words)) {
      notes.push(`the answer says “${words}”`);
    }
  }
  return notes;
}
