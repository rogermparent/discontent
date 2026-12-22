import { builtinReplacements } from "./slugKeyReplacements";

/**
 * The frozen slug: what `@sindresorhus/slugify` 3.0.1 (with
 * `@sindresorhus/transliterate` 2.3.1) made of a string with its default
 * options, copied here so it can never change (dependency wave 2e).
 *
 * **Slugs are stored identities; the generator only proposes.** A recipe's,
 * group's or featured entry's slug is its directory name, written once and
 * read back — never re-derived. What *is* derived on every read is a lookup
 * key: a tag's `/tags/<slug>` page and index key, the term a tag belongs to
 * (term files are named by it), a `tag:` search, an alternative's option key
 * and a fill-in's key that meal plans store. Those go through this function,
 * so upgrading the npm `slugify` (which `proposeSlug` uses for new slugs)
 * moves none of them.
 *
 * Never "fix" this function: any change to its output moves tag pages,
 * orphans terms and breaks stored plan picks. A different key would need a
 * content migration and an `indexVersion` bump. `test/slugStability.test.ts`
 * pins it against real names.
 *
 * It does still read Unicode's tables through the JS engine (`normalize`,
 * `\p{Diacritic}`, `\p{Dash_Punctuation}`, `toLowerCase`); those change only
 * for characters new to Unicode, which no stored tag uses.
 *
 * Copyright (c) Sindre Sorhus <sindresorhus@gmail.com>
 * (https://sindresorhus.com), MIT License — the full notice is in
 * `slugKeyReplacements.ts`. Trimmed to the default options; the algorithm
 * and the order of its steps are unchanged.
 */
export function slugKey(input: string): string {
  if (typeof input !== "string") {
    throw new TypeError(`Expected a string, got \`${typeof input}\``);
  }
  let string = transliterate(input);
  string = decamelize(string);
  string = string.toLowerCase();
  /* `Conway's Law` → `conways-law`: a word-final 't or 's (straight or
   * curly apostrophe) drops its apostrophe. */
  string = string.replaceAll(/([a-z\d])['’]([ts])(?![a-z\d])/gi, "$1$2");
  string = string.replace(/[^a-z\d]+/g, "-");
  string = string.replaceAll("\\", "");
  string = string.replaceAll(/(?:-){2,}/g, "-");
  string = string.replaceAll(/^(?:-)|(?:-)$/g, "");
  return string;
}

export default slugKey;

/** slugify 3.0.1's built-in replacements, applied before transliteration. */
const OVERRIDABLE_REPLACEMENTS: [string, string][] = [
  ["&", " and "],
  ["🦄", " unicorn "],
  ["♥", " love "],
];

const escapeRegex = (string: string) =>
  string.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

/** Longer keys first, so a two-character key wins over its first character. */
const REPLACEMENT_PATTERN = new RegExp(
  [...builtinReplacements.keys()]
    .sort((a, b) => b.length - a.length)
    .map((key) => escapeRegex(key))
    .join("|"),
  "gu",
);

/** transliterate 2.3.1 with slugify's custom replacements and no locale. */
function transliterate(input: string): string {
  let string = input.normalize();
  const custom = [...OVERRIDABLE_REPLACEMENTS].sort(
    (a, b) => b[0].length - a[0].length,
  );
  for (const [key, value] of custom) {
    string = string.replaceAll(key, value);
  }
  string = string.replace(
    REPLACEMENT_PATTERN,
    (match) => builtinReplacements.get(match) ?? match,
  );
  string = string
    .normalize("NFD")
    .replaceAll(/\p{Diacritic}/gu, "")
    .normalize();
  return string.replaceAll(/\p{Dash_Punctuation}/gu, "-");
}

function decamelize(string: string): string {
  return (
    string
      // `FOO360` → `FOO 360`
      .replaceAll(/([A-Z]{2})(\d+)/g, "$1 $2")
      // `foo360BAR` → `foo360 BAR`, `fooBar` → `foo Bar`
      .replaceAll(/([a-z\d])([A-Z])/g, "$1 $2")
      // `APISection` → `API Section`, but `APIs` stays one word
      .replaceAll(/([A-Z])([A-Z](?!s(?![a-z]))[a-z\d]+)/g, "$1 $2")
  );
}
