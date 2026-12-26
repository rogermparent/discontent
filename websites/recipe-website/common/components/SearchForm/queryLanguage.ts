/**
 * The search query language.
 *
 * One field is the whole filter UI. A query mixes **free text** — bare words,
 * handed to FlexSearch exactly as before, so PR 19's native field-priority
 * ranking survives — with **typed terms** that form a small boolean AST
 * evaluated in JS over whatever the engine returned:
 *
 *     tag:chinese (ingredient:beef OR ingredient:pork)
 *     chocolate cake tag:dessert -tag:baked time:<30 before:2026-01-01
 *
 * Two `ingredient:` values read a line's names rather than its text (46h,
 * `util/ingredientQuery.ts`): `ingredient:any-bean`, the traditional-bean
 * family, and `ingredient:~"black beans"`, black beans in any form (canned,
 * dried, cooked). Every other `ingredient:` value matches the text as typed.
 *
 * `tool:` finds recipes by what they are made with, and a tool's name in plain
 * words is read as one: "slow cooker chili", "cookies no mixer". Quotes keep
 * the words as words (`"slow cooker"`). The names are `util/kitchenTools.ts`'s.
 *
 * Two rules shape everything below:
 *
 *  1. **An unknown prefix is not an error.** `foo:bar` is free text, so a colon
 *     typed in an ordinary search never traps the user in a filter they didn't
 *     ask for.
 *  2. **Nothing here throws.** This runs on every keystroke against half-typed
 *     input — `tag:`, `(ingredient:beef OR`, `time:<` — and a parse failure that
 *     blanked the results would be worse than any misreading. Fragments that
 *     don't resolve are dropped, and the rest of the query still works.
 */

import { tagSlug } from "../../controller/tagSlug";
import { fold } from "../../util/fold";
import {
  ingredientMatchOf,
  lineMatchesIngredient,
  type IngredientMatchMode,
} from "../../util/ingredientQuery";
import {
  isToolName,
  kitchenTool,
  toolIds,
  toolPhraseAt,
  toolWords,
  usesTool,
} from "../../util/kitchenTools";
import type { TermResolver } from "../../controller/tagExpansion";

/** Fields an operator may bind. Anything else is free text (rule 1). */
export const FILTER_FIELDS = [
  "tag",
  "ingredient",
  "name",
  "description",
  "group",
  /* Where a recipe came from (27d): its site's label or its hostname. */
  "source",
  /* What it is made with: "slow cooker", "mixer" (`kitchenTools.ts`). */
  "tool",
  "time",
  "before",
  "after",
] as const;

export type FilterField = (typeof FILTER_FIELDS)[number];

/**
 * The pseudo-field a *negated bare word* binds to. `-chocolate` has to mean
 * something — free text can't express exclusion, and silently searching *for*
 * chocolate would be the opposite of what was typed — so it becomes "no field
 * mentions chocolate".
 */
export type MatchField = FilterField | "any";

export type ComparisonOperator = "<" | "<=" | ">" | ">=";

/** Fields whose operand is matched as text; `value` is always pre-folded. */
export type TextMatchField = Exclude<MatchField, "time" | "before" | "after">;

/**
 * Where a leaf came from in the raw query — `raw.slice(start, end)` is the atom
 * exactly as it was typed, leading `-` and quotes included.
 *
 * **Only the leaves carry it, and that is the point.** A chip has to render the
 * text the user typed and rewrite it in place, and neither is derivable from the
 * leaf's payload: `value` is pre-folded (`tag:Crème` is held as `creme`), and
 * matching by value cannot tell "this chip" from "a chip that looks like it"
 * when a query names the same term twice. The tokenizer has always recorded
 * these; until PR 21b `termNode` simply dropped them on the floor.
 *
 * The cost, stated plainly: two leaves for the same term are no longer `toEqual`
 * each other, so AST equality is position-sensitive. Nothing evaluates on it —
 * `matchesFilter` ignores these fields — but the unit tests compare parsed
 * filters as values and go through a `spanless()` helper because of it.
 */
export interface QuerySpan {
  start: number;
  end: number;
}

export type FilterNode =
  | ({
      type: "text";
      field: TextMatchField;
      value: string;
      /**
       * 46h: an `ingredient:` value that reads names, not text —
       * `any-bean` (the bean family) or `~X` (X in any form; `value` is X).
       * Absent for every other value (`ingredientQuery.ts`).
       */
      match?: IngredientMatchMode;
    } & QuerySpan)
  | ({ type: "time"; op: ComparisonOperator; minutes: number } & QuerySpan)
  | ({ type: "date"; field: "before" | "after"; timestamp: number } & QuerySpan)
  | { type: "not"; child: FilterNode }
  | { type: "and"; children: FilterNode[] }
  | { type: "or"; children: FilterNode[] };

export type TextFilterNode = Extract<FilterNode, { type: "text" }>;

/** The three variants that stand for something the user typed. */
export type FilterLeafNode = Extract<
  FilterNode,
  { type: "text" | "time" | "date" }
>;

export interface ParsedQuery {
  /** The free-text remainder, handed to FlexSearch. */
  text: string;
  /** The filter AST, or `undefined` when the query is plain text. */
  filter?: FilterNode;
  /**
   * True once the query uses anything beyond bare words — a typed term, a
   * negation, an explicit AND/OR, or a parenthesis. PR 21b's chip preview keys
   * off this so it stays out of the way of an ordinary search.
   */
  hasAdvancedSyntax: boolean;
}

/*
 * `fold` lives in `util/fold.ts` since 46h, so the ingredient-name pipeline
 * (which `ingredient:~…` and `ingredient:any-bean` read) can use it without a
 * cycle through this module. Re-exported: every caller keeps its import.
 */
export { fold };

// --- tokenizer -------------------------------------------------------------

type TokenKind = "lparen" | "rparen" | "and" | "or" | "not" | "term" | "text";

interface Token {
  kind: TokenKind;
  /** Offsets into the raw query, so the rewrite helpers can splice precisely. */
  start: number;
  end: number;
  /** Set on `term`/`text`: the atom carried a leading `-`. */
  negated: boolean;
  /** Set on `term`. */
  field?: FilterField;
  /** Set on `term` (the operand) and `text` (the word, unquoted). */
  value: string;
}

const FIELD_SET = new Set<string>(FILTER_FIELDS);

function isFilterField(name: string): name is FilterField {
  return FIELD_SET.has(name);
}

/**
 * A `+` right before a known filter (`cranberry+tag:dessert`,
 * `ingredient:cranberry+-tag:side`) joins two atoms, the way a URL's
 * `+` is a space: a local model wrote whole queries that way and every one
 * matched nothing (51, 2026-11-24). Any other `+` is part of the word.
 */
function plusJoinsFilter(raw: string, at: number): boolean {
  if (raw[at] !== "+") return false;
  const next = /^-?([A-Za-z]+):/.exec(raw.slice(at + 1));
  return next !== null && isFilterField(next[1].toLowerCase());
}

/**
 * Split a raw query into tokens. Quotes suspend the usual delimiters, so
 * `tag:"slow cooker"` is one term; an unterminated quote simply runs to the end
 * of the input rather than failing (rule 2 — this is what half-typed looks like).
 */
function tokenize(raw: string, plainTools = true): Token[] {
  const tokens = tokenizeAtoms(raw);
  return plainTools ? readPlainTools(raw, tokens) : tokens;
}

/** The longest tool phrase, "that do not need a hand held mixer or …". */
const MAX_TOOL_PHRASE_WORDS = 16;

/**
 * Tools named in plain words become `tool:` terms: "slow cooker" and "no
 * mixer or blender" are one term each, spanning the words as typed. Only
 * neighbouring, unquoted bare words count, so `"slow cooker"` in quotes is
 * still a search for the words.
 */
function readPlainTools(raw: string, tokens: Token[]): Token[] {
  const bare = (token: Token | undefined) =>
    token?.kind === "text" &&
    raw.slice(token.start, token.end) ===
      `${token.negated ? "-" : ""}${token.value}`;
  if (!tokens.some(bare)) return tokens;
  const read: Token[] = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!bare(token)) {
      read.push(token);
      continue;
    }
    if (token.negated) {
      /* `-blender`, as `-tool:blender`. */
      read.push(
        isToolName(token.value)
          ? { ...token, kind: "term", field: "tool" }
          : token,
      );
      continue;
    }
    /* The words from here on, and where each token ends among them. */
    let words = "";
    const ends: number[] = [];
    for (
      let j = i;
      j < tokens.length && ends.length < MAX_TOOL_PHRASE_WORDS;
      j += 1
    ) {
      /* "no mixer or blender": the "or" is the list's, not the query's. */
      const or = j > i && tokens[j].kind === "or";
      if (!or && (!bare(tokens[j]) || tokens[j].negated)) break;
      words = toolWords(`${words} ${tokens[j].value}`);
      ends.push(words.length);
    }
    const phrase = toolPhraseAt(words);
    const last = phrase ? ends.indexOf(phrase.length) : -1;
    if (!phrase || last === -1) {
      read.push(token);
      continue;
    }
    read.push({
      kind: "term",
      field: "tool",
      start: token.start,
      end: tokens[i + last].end,
      negated: phrase.negated,
      value: phrase.value,
    });
    i += last;
  }
  return read;
}

function tokenizeAtoms(raw: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < raw.length) {
    const char = raw[i];

    if (/\s/.test(char) || plusJoinsFilter(raw, i)) {
      i += 1;
      continue;
    }

    if (char === "(" || char === ")") {
      tokens.push({
        kind: char === "(" ? "lparen" : "rparen",
        start: i,
        end: i + 1,
        negated: false,
        value: char,
      });
      i += 1;
      continue;
    }

    const start = i;
    let negated = false;
    // A lone "-" is punctuation, not a negation; and an interior hyphen
    // ("slow-cooked") never reaches here because we only look at position 0.
    if (char === "-" && i + 1 < raw.length && !/[\s()]/.test(raw[i + 1])) {
      negated = true;
      i += 1;
    }

    // Read the atom, stripping quotes as we go. `firstColon` records the first
    // colon seen *outside* quotes — a quoted colon (`"name: the sequel"`) is
    // content, not an operator.
    let text = "";
    let firstColon = -1;
    while (i < raw.length) {
      const c = raw[i];
      if (c === '"') {
        i += 1;
        while (i < raw.length && raw[i] !== '"') text += raw[i++];
        if (i < raw.length) i += 1; // closing quote
        continue;
      }
      if (/[\s()]/.test(c) || plusJoinsFilter(raw, i)) break;
      if (c === ":" && firstColon === -1) firstColon = text.length;
      text += c;
      i += 1;
    }
    const end = i;

    if (!text) {
      // A bare "-" or a lone pair of quotes: nothing to bind.
      continue;
    }

    const upper = text.toUpperCase();
    if (!negated && (upper === "AND" || upper === "OR" || upper === "NOT")) {
      tokens.push({
        kind: upper === "AND" ? "and" : upper === "OR" ? "or" : "not",
        start,
        end,
        negated: false,
        value: upper,
      });
      continue;
    }

    if (firstColon > 0) {
      const field = text.slice(0, firstColon).toLowerCase();
      const value = text.slice(firstColon + 1);
      if (isFilterField(field)) {
        // A known field with no operand yet — `tag:` the instant before the
        // value is typed. Dropped outright rather than passed on as free text,
        // which would search the corpus for the literal word "tag" and blank a
        // page that was about to be filtered (rule 2).
        if (!value) continue;
        tokens.push({ kind: "term", start, end, negated, field, value });
        continue;
      }
      // An unknown prefix is not an error (rule 1): the whole atom, colon
      // included, is free text.
    }

    tokens.push({ kind: "text", start, end, negated, value: text });
  }

  return tokens;
}

// --- parser ----------------------------------------------------------------

function and(left: FilterNode | undefined, right: FilterNode | undefined) {
  if (!left) return right;
  if (!right) return left;
  const children =
    left.type === "and" ? [...left.children, right] : [left, right];
  return { type: "and" as const, children };
}

/**
 * OR, with unconstrained operands dropped rather than absorbing the expression.
 * `(tag:dessert OR chocolate)` mixes a filter with free text, and free text is
 * already applied upstream by the engine — so the only operand that can be
 * *evaluated* here is the tag. Reading it as "no constraint" (the strictly
 * logical alternative) would silently widen the query to the whole corpus,
 * which is never what the typist meant.
 */
function or(left: FilterNode | undefined, right: FilterNode | undefined) {
  if (!left) return right;
  if (!right) return left;
  const children =
    left.type === "or" ? [...left.children, right] : [left, right];
  return { type: "or" as const, children };
}

interface ParserState {
  tokens: Token[];
  pos: number;
}

/**
 * A `time:` operand: an optional comparison and a duration. Shared with
 * `cycleTermAt`, which has to read back the operator it is advancing — two copies
 * of this would be two places for "what counts as a duration" to drift.
 */
const TIME_OPERAND = /^(<=|>=|<|>)?\s*(\d+(?:\.\d+)?)$/;

function termNode(token: Token): FilterNode | undefined {
  // The only construction site for a leaf, which is why threading the span
  // through here is the whole of PR 21b's propagation work.
  const { field, value, start, end } = token;
  if (field === "time") {
    const match = TIME_OPERAND.exec(value);
    // `time:<` mid-keystroke, or `time:soon` — drop the fragment, keep the query.
    if (!match) return undefined;
    // A bare `time:30` reads as "thirty minutes or less"; an exact-equality
    // match on a duration would be true of almost nothing.
    const op = (match[1] ?? "<=") as ComparisonOperator;
    return { type: "time", op, minutes: Number(match[2]), start, end };
  }
  if (field === "before" || field === "after") {
    const timestamp = parseDateValue(value);
    if (timestamp === undefined) return undefined;
    return { type: "date", field, timestamp, start, end };
  }
  const folded = fold(value).trim();
  if (!folded) return undefined;
  if (field === "ingredient") {
    /* 46h: `ingredient:any-bean` and `ingredient:~"black beans"`. */
    const named = ingredientMatchOf(folded);
    if (named) {
      return {
        type: "text",
        field,
        value: named.value,
        match: named.mode,
        start,
        end,
      };
    }
    /* A lone `~`, mid-keystroke: nothing to match yet (rule 2). */
    if (folded === "~") return undefined;
  }
  return {
    type: "text",
    field: field as TextMatchField,
    value: folded,
    start,
    end,
  };
}

/** `YYYY-MM-DD` at local midnight, so a boundary means what the date column shows. */
function parseDateValue(value: string): number | undefined {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return undefined;
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const time = new Date(year, month - 1, day).getTime();
  return Number.isNaN(time) ? undefined : time;
}

function parsePrimary(state: ParserState): FilterNode | undefined {
  const token = state.tokens[state.pos];
  if (!token) return undefined;
  state.pos += 1;

  switch (token.kind) {
    case "not": {
      const child = parsePrimary(state);
      return child ? { type: "not", child } : undefined;
    }
    case "lparen": {
      const inner = parseOr(state);
      if (state.tokens[state.pos]?.kind === "rparen") state.pos += 1;
      return inner;
    }
    // A stray `)`, or an `AND`/`OR` with nothing on its left: consumed and
    // ignored, which is what a query being typed left-to-right looks like.
    case "rparen":
    case "and":
    case "or":
      return undefined;
    case "term": {
      const node = termNode(token);
      if (!node) return undefined;
      return token.negated ? { type: "not", child: node } : node;
    }
    case "text": {
      // Positive bare words are free text and never reach the AST; negated ones
      // must, because the engine has no way to express exclusion.
      if (!token.negated) return undefined;
      const folded = fold(token.value).trim();
      if (!folded) return undefined;
      const child: TextFilterNode = {
        type: "text",
        field: "any",
        value: folded,
        start: token.start,
        end: token.end,
      };
      return { type: "not", child };
    }
  }
}

function parseAnd(state: ParserState): FilterNode | undefined {
  let node = parsePrimary(state);
  while (state.pos < state.tokens.length) {
    const next = state.tokens[state.pos];
    if (next.kind === "rparen" || next.kind === "or") break;
    if (next.kind === "and") state.pos += 1; // explicit AND; otherwise implied
    if (state.pos >= state.tokens.length) break;
    if (state.tokens[state.pos].kind === "rparen") break;
    node = and(node, parsePrimary(state));
  }
  return node;
}

function parseOr(state: ParserState): FilterNode | undefined {
  let node = parseAnd(state);
  while (state.tokens[state.pos]?.kind === "or") {
    state.pos += 1;
    if (state.pos >= state.tokens.length) break; // trailing "OR" — still typing
    node = or(node, parseAnd(state));
  }
  return node;
}

/**
 * Split a raw query into the free text FlexSearch should run and the filter
 * evaluated over its results.
 *
 * `plainTools: false` leaves a tool's name in plain words as words: the
 * curator's search scores them over the steps themselves
 * (`controller/curation/search.ts`), and only a typed `tool:` narrows there.
 */
export function parseQuery(
  raw: string,
  { plainTools = true }: { plainTools?: boolean } = {},
): ParsedQuery {
  const tokens = tokenize(raw ?? "", plainTools);
  const state: ParserState = { tokens, pos: 0 };

  let filter = parseOr(state);
  // Anything left after the top-level expression (an unbalanced `)`, say) is
  // parsed as a further implicit-AND clause rather than discarded wholesale.
  while (state.pos < tokens.length) {
    const before = state.pos;
    filter = and(filter, parseOr(state));
    if (state.pos === before) state.pos += 1; // never spin on an unconsumable token
  }

  const text = tokens
    .filter((token) => token.kind === "text" && !token.negated)
    .map((token) => token.value)
    .join(" ");

  const hasAdvancedSyntax = tokens.some(
    (token) => token.kind !== "text" || token.negated,
  );

  return { text, filter, hasAdvancedSyntax };
}

// --- evaluation ------------------------------------------------------------

/** The recipe shape the filter reads. Structurally `MassagedRecipeEntry`. */
export interface FilterableRecipe {
  name: string;
  date?: number;
  description?: string;
  ingredients?: string[];
  tags?: string[];
  /**
   * The groups this recipe belongs to — each membership contributing both the
   * group's slug and its name, so `group:weeknight-favourites` and
   * `group:weeknight` both find it (22f).
   *
   * Never carried by the corpus the server serves: `SearchContext` decorates
   * the fetched corpus from `/search/groups` before anything filters over it,
   * because group membership lives in the *groups* index and moves without the
   * recipe index moving at all.
   */
  groups?: string[];
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  /** `source.name` (or the known-site label) and the bare hostname (27d). */
  sourceName?: string;
  sourceHost?: string;
  /** The tools it uses, for `tool:` (`util/recipeTools.ts`). */
  tools?: string[];
}

/**
 * Does `haystack` contain `needle` (already folded) at a word start? Prefix
 * matching, not equality, mirrors the engine's `tokenize: "forward"` — so
 * `ingredient:choc` narrows live while it's being typed, the same way a plain
 * search does. A multi-word needle (`tag:"slow cooker"`) is matched as a
 * substring instead, since it spans the word boundaries we'd otherwise split on.
 */
export function fieldMatches(haystack: string, needle: string): boolean {
  const hay = fold(haystack);
  if (/\s/.test(needle)) return hay.includes(needle);
  if (hay.startsWith(needle)) return true;
  for (const word of hay.split(/[^\p{L}\p{N}]+/u)) {
    if (word && word.startsWith(needle)) return true;
  }
  return false;
}

/**
 * `fieldMatches` over many haystacks at once: "would `needle` match any of
 * these?", answered without re-folding every haystack per call (32f).
 *
 * The ingredient completion asks this of each candidate it might offer, across
 * every line in the corpus, on a keystroke — so the lines are folded and split
 * into words once, here. The answer is `fieldMatches`'s exactly (the tests hold
 * the two side by side): a multi-word needle is a substring of some line; any
 * other needle starts some line or some word of one.
 */
export function anyLineMatcher(
  haystacks: Iterable<string>,
): (needle: string) => boolean {
  const lines: string[] = [];
  const words = new Set<string>();
  for (const haystack of haystacks) {
    const hay = fold(haystack);
    lines.push(hay);
    for (const word of hay.split(/[^\p{L}\p{N}]+/u)) {
      if (word) words.add(word);
    }
  }
  const memo = new Map<string, boolean>();
  return (needle) => {
    let found = memo.get(needle);
    if (found === undefined) {
      if (/\s/.test(needle)) {
        found = lines.some((hay) => hay.includes(needle));
      } else {
        found = false;
        for (const word of words) {
          if (word.startsWith(needle)) {
            found = true;
            break;
          }
        }
        if (!found) found = lines.some((hay) => hay.startsWith(needle));
      }
      memo.set(needle, found);
    }
    return found;
  };
}

function anyMatches(values: (string | undefined)[], needle: string): boolean {
  return values.some((value) => value && fieldMatches(value, needle));
}

/**
 * Total minutes for a recipe: `totalTime` when set, else prep + cook. Recipes
 * with no timing data at all match no `time:` query — "unknown" is not "fast".
 */
function recipeMinutes(recipe: FilterableRecipe): number | undefined {
  if (typeof recipe.totalTime === "number" && recipe.totalTime > 0) {
    return recipe.totalTime;
  }
  const sum = (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0);
  return sum > 0 ? sum : undefined;
}

/** One day later at local midnight — DST-safe, unlike adding 86_400_000. */
function nextDay(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + 1,
  ).getTime();
}

/**
 * Does `recipe` pass `filter`?
 *
 * `resolver` makes `tag:` hierarchy-aware (epic 31, 31b): a term with terms
 * under it also matches recipes that carry any of them, so `tag:dessert`
 * finds the linzer cookies.
 *
 * **A value that names a term matches that term's subtree and nothing else**
 * (43f, Df9): `tag:side` finds the sides, not the Sidecar, and `tag:gin` the
 * gin drinks, not every drink-name family starting "gin" — so a facet row's
 * count is what its click finds. A carried tag belongs to the subtree by its
 * folded spelling or its slug (`St Patricks Day` is `st-patricks-day`).
 * Without a resolver, or for a value that names no term (`tag:sid`, still
 * being typed), `tag:` is the word-start prefix match it has always been.
 *
 * `excluded` is true under an odd number of negations. Only `tool:` reads it:
 * "no mixer" leaves out what can't be made without one, so a recipe that says
 * "with a mixer or by hand" is found by `tool:mixer` and by `-tool:mixer`.
 */
export function matchesFilter(
  recipe: FilterableRecipe,
  filter?: FilterNode,
  resolver?: TermResolver,
  excluded = false,
): boolean {
  if (!filter) return true;

  switch (filter.type) {
    case "and":
      return filter.children.every((child) =>
        matchesFilter(recipe, child, resolver, excluded),
      );
    case "or":
      return filter.children.some((child) =>
        matchesFilter(recipe, child, resolver, excluded),
      );
    case "not":
      return !matchesFilter(recipe, filter.child, resolver, !excluded);
    case "time": {
      const minutes = recipeMinutes(recipe);
      if (minutes === undefined) return false;
      switch (filter.op) {
        case "<":
          return minutes < filter.minutes;
        case "<=":
          return minutes <= filter.minutes;
        case ">":
          return minutes > filter.minutes;
        case ">=":
          return minutes >= filter.minutes;
      }
    }
    case "date": {
      if (typeof recipe.date !== "number") return false;
      // Both bounds exclude the named day, so `before:X` and `after:X` can't
      // both be true of the same recipe.
      return filter.field === "before"
        ? recipe.date < filter.timestamp
        : recipe.date >= nextDay(filter.timestamp);
    }
    case "text": {
      const { field, value } = filter;
      switch (field) {
        case "tag": {
          const tags = recipe.tags ?? [];
          const subtree = resolver?.expandTerm("tag", value);
          if (!subtree) return tags.some((tag) => fieldMatches(tag, value));
          return tags.some((tag) => {
            const folded = fold(tag).trim();
            return subtree.has(folded) || subtree.has(tagSlug(folded));
          });
        }
        case "ingredient": {
          /* 46h: the bean family and "any form" read each line's names. */
          const mode = filter.match;
          return (recipe.ingredients ?? []).some((line) =>
            mode
              ? lineMatchesIngredient(line, mode, value)
              : fieldMatches(line, value),
          );
        }
        case "name":
          return fieldMatches(recipe.name, value);
        case "description":
          return anyMatches([recipe.description], value);
        case "group":
          return (recipe.groups ?? []).some((group) =>
            fieldMatches(group, value),
          );
        case "source":
          /*
           * Either half: `source:imbibe` by the label, `source:acouplecooks` by
           * the host (whose label is "A Couple Cooks", two words). Like groups,
           * absent from `"any"` — a bare `-imbibe` is about the recipe's own
           * words, not its provenance.
           */
          return anyMatches([recipe.sourceName, recipe.sourceHost], value);
        case "tool":
          return usesTool(recipe.tools, value, excluded);
        case "any":
          /*
           * Groups are deliberately absent here. `"any"` is what a *negated
           * bare word* binds to, and it reads the fields a plain search reads —
           * a recipe's own text. Membership is not that: `-weeknight` would
           * otherwise quietly drop every recipe in a collection called
           * "Weeknight Favourites", none of which mentions the word. Narrowing
           * by a group is something you type (`group:`), never something a bare
           * word does by itself.
           */
          return (
            anyMatches([recipe.name, recipe.description], value) ||
            (recipe.tags ?? []).some((tag) => fieldMatches(tag, value)) ||
            (recipe.ingredients ?? []).some((line) => fieldMatches(line, value))
          );
      }
    }
  }
}

// --- inspection ------------------------------------------------------------

/**
 * The tag values the query is *positively* filtering on, folded. Drives the
 * pressed state of every tag chip: `-tag:baked` is excluded deliberately —
 * an excluded tag isn't a selected one, so its chip must not read as pressed.
 */
export function positiveTagValues(filter?: FilterNode): string[] {
  const found: string[] = [];
  const walk = (node?: FilterNode) => {
    if (!node) return;
    switch (node.type) {
      case "and":
      case "or":
        node.children.forEach(walk);
        return;
      case "not":
        return; // do not descend: everything below is an exclusion
      case "text":
        if (node.field === "tag") found.push(node.value);
        return;
      default:
        return;
    }
  };
  walk(filter);
  return found;
}

/**
 * Does the filter read `field` anywhere — including under a negation?
 *
 * Drives the deferred `/search/ingredients` fetch (F4a): a filter-only query
 * like `ingredient:beef` needs the ingredients document even when the cached
 * FlexSearch index is current and nothing else would ask for it.
 *
 * **`"any"` counts as every field**, which is the whole reason this walks
 * rather than collecting typed terms. A negated bare word (`-chocolate`) binds
 * to `"any"`, and `matchesFilter` checks ingredients for it — so reporting
 * `false` for an `"any"` node would leave the ingredients unfetched and let
 * `-chocolate` quietly *keep* the recipes it is there to exclude.
 *
 * Unlike `positiveTagValues`, this descends into `not`: an exclusion still
 * reads the field it excludes on.
 */
export function filterUsesField(
  filter: FilterNode | undefined,
  field: MatchField,
): boolean {
  if (!filter) return false;
  switch (filter.type) {
    case "and":
    case "or":
      return filter.children.some((child) => filterUsesField(child, field));
    case "not":
      return filterUsesField(filter.child, field);
    case "text":
      return filter.field === field || filter.field === "any";
    case "time":
      return field === "time";
    case "date":
      return filter.field === field;
  }
}

/** The one tool a leaf names, or none for a list, a prefix or another field. */
function toolOfLeaf(node: FilterLeafNode): string | undefined {
  if (node.type !== "text" || node.field !== "tool") return undefined;
  const ids = toolIds(node.value);
  return ids.length === 1 ? ids[0] : undefined;
}

/** The tools the query asks for by name, typed as `tool:` or in words. */
export function positiveTools(filter?: FilterNode): Set<string> {
  const found = new Set<string>();
  for (const { node, negated } of filterTerms(filter)) {
    const id = negated ? undefined : toolOfLeaf(node);
    if (id) found.add(id);
  }
  return found;
}

/** How many leaf terms the filter carries — the ticker's "2 FILTERS" count. */
export function countFilterTerms(filter?: FilterNode): number {
  if (!filter) return 0;
  switch (filter.type) {
    case "and":
    case "or":
      return filter.children.reduce(
        (total, child) => total + countFilterTerms(child),
        0,
      );
    case "not":
      return countFilterTerms(filter.child);
    default:
      return 1;
  }
}

/**
 * One typed term as a chip surface sees it: the leaf, where it sits in the raw
 * query, and whether an enclosing `NOT` excludes it.
 *
 * `negated` is not on the leaf itself because negation is not a property of a
 * leaf — it is the `not` node above it, and `-tag:x` and `NOT tag:x` produce the
 * identical shape. The walk knows it for free, and a chip needs it: the span
 * renders `-tag:x` correctly on its own, but `NOT tag:x`'s span is just `tag:x`,
 * which would draw as an *include* chip for a term that excludes.
 */
export interface FilterTerm extends QuerySpan {
  node: FilterLeafNode;
  negated: boolean;
}

/**
 * The filter's leaf terms, in the order they were typed — `countFilterTerms`'s
 * walk with the leaves themselves as the accumulator instead of a tally.
 *
 * "In query order" is free rather than sorted for: `and`/`or` hold their
 * children in source order, so an in-order walk is source order.
 *
 * **Only terms that evaluate appear here**, which is the whole reason the chip
 * line reads the AST rather than the token stream. A half-typed `tag:` is
 * dropped by the tokenizer (judgement call (a)) and an OR's unconstrained
 * operand is dropped by the parser (judgement call (c)) — neither narrows
 * anything, so neither earns a chip that says it does.
 */
export function filterTerms(filter?: FilterNode): FilterTerm[] {
  const found: FilterTerm[] = [];
  const walk = (node: FilterNode | undefined, negated: boolean) => {
    if (!node) return;
    switch (node.type) {
      case "and":
      case "or":
        node.children.forEach((child) => walk(child, negated));
        return;
      case "not":
        walk(node.child, !negated);
        return;
      default:
        found.push({
          node,
          negated,
          start: node.start,
          end: node.end,
        });
    }
  };
  walk(filter, false);
  return found;
}

/** The atom exactly as typed — what a chip must display. */
export function termText(raw: string, term: QuerySpan): string {
  return raw.slice(term.start, term.end);
}

/**
 * An excluding term whose own words already say so: "no mixer", "without a
 * blender". A chip that strikes it out as well would say the opposite.
 */
export function saysNo(raw: string, term: FilterTerm): boolean {
  return (
    term.negated &&
    term.node.type === "text" &&
    term.node.field === "tool" &&
    /\b(?:no|not|without|dont|doesnt)\b/.test(toolWords(termText(raw, term)))
  );
}

// --- rewriting -------------------------------------------------------------

/** Quote a value that would otherwise tokenize as several atoms. */
export function quoteQueryValue(value: string): string {
  const cleaned = value.replace(/"/g, "");
  return /[\s()":]/.test(cleaned) ? `"${cleaned}"` : cleaned;
}

/**
 * The canonical link for a tag — used by every deep link into one.
 *
 * Points at the pre-baked `/tags/<slug>` page since F8. It used to be
 * `/search?q=tag:<tag>`, which needed the client search bundle and the whole
 * corpus to render anything and could not be indexed. Repointing one function
 * moved every tag chip in the app: the recipe detail page, the list cards and
 * the homepage's browse row.
 *
 * `tagSlug`, not `quoteQueryValue`: the destination is a path segment now, not
 * a query atom.
 */
export function tagSearchHref(tag: string): string {
  return `/tags/${tagSlug(tag)}`;
}

/**
 * The canonical "search inside this group" link — a `?q=` query, not a path.
 *
 * Unlike `tagSearchHref` this stays on `/search`, because that is the whole
 * point of it: the destination is a *live* query the reader can then widen,
 * negate or compose (`group:x tag:quick`), with the term visible in the field
 * as a chip. There is no pre-baked page to point at, and a group is small
 * enough that the client corpus answers it instantly.
 *
 * The slug is quoted before it is encoded, so a value that would tokenize as
 * several atoms survives the round trip even though `createGroupSlug` does not
 * currently mint one.
 */
export function groupSearchHref(slug: string): string {
  return `/search?q=${encodeURIComponent(`group:${quoteQueryValue(slug)}`)}`;
}

/**
 * Drop token spans from the raw query, then tidy what that leaves behind: empty
 * parentheses, and operators with nothing left to join. Iterated because one
 * pass can create the next pass's work (`(tag:a OR tag:b)` → `( OR )` → `()` → ``).
 */
function spliceTokens(raw: string, doomed: Set<number>): string {
  const tokens = tokenize(raw);
  let result = "";
  let cursor = 0;
  for (const [index, token] of tokens.entries()) {
    if (!doomed.has(index)) continue;
    result += raw.slice(cursor, token.start);
    cursor = token.end;
  }
  result += raw.slice(cursor);
  return tidy(result);
}

/**
 * Collapse the whitespace a splice leaves behind, including the space that ends
 * up hugging the inside of a parenthesis.
 *
 * The paren half arrived with PR 21b: until a *single* operand could be removed,
 * every removal that touched a group removed all of it and the whole `()` went
 * with it, so `( tag:c)` was unreachable. It parses identically to `(tag:c)` —
 * this is about what the field shows the user, since the query is the state.
 *
 * Known and pre-existing: this runs over the raw string, so a quoted operand
 * holding `"a  b"` or `"a ( b"` loses that spacing too. The plain `\s+` collapse
 * has always had that property; the parens inherit it rather than adding it.
 */
function collapseSpacing(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .trim();
}

function tidy(raw: string): string {
  let current = collapseSpacing(raw);
  for (let pass = 0; pass < 4; pass += 1) {
    const tokens = tokenize(current);
    const doomed = new Set<number>();
    tokens.forEach((token, index) => {
      const previous = tokens[index - 1];
      const next = tokens[index + 1];
      const opensLeft =
        !previous ||
        previous.kind === "lparen" ||
        previous.kind === "and" ||
        previous.kind === "or" ||
        previous.kind === "not";
      const opensRight =
        !next ||
        next.kind === "rparen" ||
        next.kind === "and" ||
        next.kind === "or";
      if (
        (token.kind === "and" || token.kind === "or") &&
        (opensLeft || opensRight)
      ) {
        doomed.add(index);
      }
      if (token.kind === "not" && (!next || next.kind === "rparen")) {
        doomed.add(index);
      }
      if (token.kind === "lparen" && next?.kind === "rparen") {
        doomed.add(index);
        doomed.add(index + 1);
      }
    });
    if (doomed.size === 0) break;
    let next = "";
    let cursor = 0;
    for (const [index, token] of tokens.entries()) {
      if (!doomed.has(index)) continue;
      next += current.slice(cursor, token.start);
      cursor = token.end;
    }
    next += current.slice(cursor);
    current = collapseSpacing(next);
  }
  return current;
}

/**
 * Add or remove a `tag:<value>` term. This is the *only* way a chip surface
 * changes the filter: chips mutate the query, so there is no parallel state to
 * fall out of step with what the field says.
 *
 * Matching is exact (not the prefix rule evaluation uses) — a chip for "bread"
 * must not read as pressed just because the query says `tag:b`.
 *
 * `add` writes the term when the tag is not there yet; the default appends it.
 * `/search` passes one that replaces a half-typed word (`insertTagTerm`).
 */
export function toggleTagTerm(
  raw: string,
  tag: string,
  add?: (raw: string) => string,
): string {
  const target = fold(tag).trim();
  const tokens = tokenize(raw);
  const doomed = new Set<number>();
  tokens.forEach((token, index) => {
    if (token.kind !== "term" || token.field !== "tag" || token.negated) return;
    if (fold(token.value).trim() !== target) return;
    doomed.add(index);
    // `NOT tag:x` written long-hand: the operator goes with the term it negated.
    if (tokens[index - 1]?.kind === "not") doomed.add(index - 1);
  });

  if (doomed.size > 0) return spliceTokens(raw, doomed);
  if (add) return add(raw);

  const term = `tag:${quoteQueryValue(tag)}`;
  const base = raw.trimEnd();
  return base ? `${base} ${term}` : term;
}

/**
 * Add or remove a tool, as the Narrow column's row does. Off takes away every
 * term that asks for it, the plain words "slow cooker" too; on adds
 * `tool:<name>`, in place of a "no slow cooker" that would contradict it.
 */
export function toggleTool(raw: string, id: string): string {
  const on = !positiveTools(parseQuery(raw).filter).has(id);
  let next = raw;
  for (;;) {
    const term = filterTerms(parseQuery(next).filter).find(
      ({ node, negated }) => negated === on && toolOfLeaf(node) === id,
    );
    if (!term) break;
    const without = removeTermAt(next, term);
    if (without === next) break;
    next = without;
  }
  const label = kitchenTool(id)?.label.toLowerCase();
  return on && label ? appendFilterTerm(next, "tool", label) : next;
}

/**
 * The query with each free-text word replaced by what `rewrite` answers, or
 * dropped where it answers nothing. Typed terms and exclusions stay as typed.
 * A quoted phrase is one word here, as it is to the parser.
 */
export function rewriteFreeText(
  raw: string,
  rewrite: (word: string) => string | undefined,
): string {
  let result = "";
  let cursor = 0;
  for (const token of tokenize(raw)) {
    if (token.kind !== "text" || token.negated) continue;
    const next = rewrite(token.value);
    result += raw.slice(cursor, token.start);
    if (next) result += quoteQueryValue(next);
    cursor = token.end;
  }
  return tidy(result + raw.slice(cursor));
}

/**
 * Strip typed terms from a query — all of them, or just one field's. Free text
 * survives, which is what makes "Clear tags" safe next to a live search box.
 */
export function removeFilterTerms(raw: string, field?: FilterField): string {
  const tokens = tokenize(raw);
  const doomed = new Set<number>();
  tokens.forEach((token, index) => {
    if (token.kind !== "term") return;
    if (field && token.field !== field) return;
    doomed.add(index);
    if (tokens[index - 1]?.kind === "not") doomed.add(index - 1);
  });
  if (doomed.size === 0) return raw;
  return spliceTokens(raw, doomed);
}

// --- rewriting one term, keyed on where it sits (PR 21b) --------------------

/**
 * Find the token a `FilterTerm` came from, and refuse if it isn't there any more.
 *
 * Chips are re-derived from the current string on every parse, so a chip the
 * user can see always matches the string it was rendered from — there is no
 * stored mapping to go stale. This exists for the one case that isn't render
 * order: a rewrite handed a *different* string than the one the chip was drawn
 * from (the shared query moved between render and click). Matching the span
 * alone would then be a coincidence away from editing the wrong term, so the
 * token's kind and field have to agree with the leaf as well.
 *
 * Returning `undefined` makes every helper below a no-op rather than a wrong
 * edit. A dead click is recoverable; a silently mangled query is not.
 */
function findTermToken(
  tokens: Token[],
  term: FilterTerm,
): { token: Token; index: number } | undefined {
  const index = tokens.findIndex(
    (token) => token.start === term.start && token.end === term.end,
  );
  if (index === -1) return undefined;
  const token = tokens[index];
  const { node } = term;
  if (node.type === "text" && node.field === "any") {
    // A negated bare word: `text`, not `term` — it binds no field.
    if (token.kind !== "text" || !token.negated) return undefined;
  } else {
    const field = node.type === "time" ? "time" : node.field;
    if (token.kind !== "term" || token.field !== field) return undefined;
  }
  return { token, index };
}

/**
 * Replace a span in the raw query, optionally dropping a token that sits in
 * front of it, then tidy what the replacement orphans.
 *
 * `dropBefore` is taken in the same pass rather than spliced afterwards: a
 * second pass would be splicing against offsets the first one already moved.
 */
function spliceSpan(
  raw: string,
  span: QuerySpan,
  replacement: string,
  dropBefore?: Token,
): string {
  const head = dropBefore
    ? raw.slice(0, dropBefore.start) + raw.slice(dropBefore.end, span.start)
    : raw.slice(0, span.start);
  return tidy(head + replacement + raw.slice(span.end));
}

/**
 * Drop one term, wherever it sits, and tidy the parentheses and operators the
 * removal orphans — the same `tidy` pass "Clear tags" goes through, for the same
 * reason: `tag:a (tag:b OR tag:c)` losing both operands must come back as
 * `tag:a`, not as `tag:a ( OR )`.
 */
export function removeTermAt(raw: string, term: FilterTerm): string {
  const tokens = tokenize(raw);
  const found = findTermToken(tokens, term);
  if (!found) return raw;
  const doomed = new Set<number>([found.index]);
  // The operator goes with the term it negated, as in `removeFilterTerms`.
  if (tokens[found.index - 1]?.kind === "not") doomed.add(found.index - 1);
  return spliceTokens(raw, doomed);
}

/** `<` → `<=` → `>` → `>=` → `<`. Four steps, so four cycles are the identity. */
const COMPARISON_CYCLE: ComparisonOperator[] = ["<", "<=", ">", ">="];

/**
 * Advance one term's operator by one step, and never remove anything — only the
 * `×` removes, so the body of a chip is safe to mash.
 *
 * What "its operator" means per field:
 *
 * - **text fields** (`tag:` and friends, and a negated bare word) have one
 *   operator, negation: include → exclude → include. Two cycles are the
 *   identity. A long-hand `NOT tag:x` de-negates by dropping the `NOT` token
 *   rather than by growing a second negation.
 * - **`time:`** cycles the four comparisons above. A bare `time:30` reads as
 *   `<=` (that is what it parses to), so it starts from there rather than
 *   pretending it was strict. Strictness is preserved, never collapsed: `<`
 *   flips to `<=` because that is the next step, not because a bound the user
 *   typed is being loosened behind their back.
 * - **`before:`/`after:`** *are* their operator, and there are only two of them:
 *   `before:` is `<` and `after:` is `>=` in `matchesFilter`. So a date term
 *   cycles by swapping the field. A date term has no operator *slot* to advance,
 *   so swapping is what "cycle its operator" can mean here; the four-step
 *   comparison cycle simply has no syntax to land in.
 *
 * Returns `raw` unchanged when the term is not where it says it is
 * (`findTermToken`), and when the operand can no longer be read at all.
 */
export function cycleTermAt(raw: string, term: FilterTerm): string {
  const tokens = tokenize(raw);
  const found = findTermToken(tokens, term);
  if (!found) return raw;
  const { token, index } = found;
  const span: QuerySpan = { start: token.start, end: token.end };
  const { node } = term;

  if (node.type === "time") {
    const match = TIME_OPERAND.exec(token.value);
    if (!match) return raw;
    const current = (match[1] ?? "<=") as ComparisonOperator;
    const next =
      COMPARISON_CYCLE[
        (COMPARISON_CYCLE.indexOf(current) + 1) % COMPARISON_CYCLE.length
      ];
    const sign = token.negated ? "-" : "";
    return spliceSpan(raw, span, `${sign}time:${next}${match[2]}`);
  }

  if (node.type === "date") {
    const flipped = node.field === "before" ? "after" : "before";
    const sign = token.negated ? "-" : "";
    return spliceSpan(
      raw,
      span,
      `${sign}${flipped}:${quoteQueryValue(token.value)}`,
    );
  }

  // Text: flip the negation. Three shapes to get from and to — `-x`, `NOT x`
  // and plain `x` — and only two states, so the long-hand form normalises to
  // the short one on the way back.
  const body =
    token.kind === "term"
      ? `${token.field}:${quoteQueryValue(token.value)}`
      : quoteQueryValue(token.value);
  if (token.negated) return spliceSpan(raw, span, body);
  if (tokens[index - 1]?.kind === "not") {
    return spliceSpan(raw, span, body, tokens[index - 1]);
  }
  return spliceSpan(raw, span, `-${body}`);
}

// --- completing what is under the caret (PR 21c) ----------------------------

/**
 * What the caret is sitting in the middle of, and what could finish it.
 *
 * `kind` says which half of an atom is being typed: a bare or partial word is a
 * **field** name waiting for its colon; anything after a known `field:` is an
 * **operand**. `prefix` is what has been typed *so far* — the text from the
 * start of that half up to the caret, quotes stripped — and is what candidates
 * are matched against. `span` is what to replace when one is accepted, which is
 * the whole half, not just the prefix: completing `ta|g` has to consume the `g`.
 *
 * **The span never includes a leading `-`.** A negation is not part of what is
 * being completed, and leaving it outside means `-tag:des` accepts a completion
 * by replacing `tag:des` and staying negated, with no sign for the caller to
 * carry around and re-apply.
 */
export interface QueryCompletion {
  kind: "field" | "operand";
  /** Set on `operand`: the field whose values would finish this atom. */
  field?: FilterField;
  prefix: string;
  span: QuerySpan;
}

/**
 * Every atom in a raw query, by span — including the ones `tokenize` throws
 * away.
 *
 * It has to be a second scan rather than a reuse, and that is the whole reason
 * `completionsAt` is a new function instead of a read of `filterTerms`: the
 * tokenizer **deliberately drops a known field with an empty operand**
 * (judgement call (a), `if (!value) continue`), which is exactly the moment —
 * `tag:` with the caret just past the colon — when an operand list is most
 * useful. A `tag:` that produces no token also produces no span, so there would
 * be nothing to complete against.
 *
 * The delimiter rules are the tokenizer's, copied rather than shared because
 * this loop records boundaries where that one records meaning: whitespace and
 * parens split atoms, a quote suspends both, and an unterminated quote runs to
 * the end of the input (rule 2 — this is what half-typed looks like).
 */
function scanAtoms(raw: string): QuerySpan[] {
  const atoms: QuerySpan[] = [];
  let i = 0;

  while (i < raw.length) {
    const char = raw[i];
    if (/\s/.test(char) || char === "(" || char === ")") {
      i += 1;
      continue;
    }

    const start = i;
    if (char === "-" && i + 1 < raw.length && !/[\s()]/.test(raw[i + 1])) {
      i += 1;
    }
    while (i < raw.length) {
      const c = raw[i];
      if (c === '"') {
        i += 1;
        while (i < raw.length && raw[i] !== '"') i += 1;
        if (i < raw.length) i += 1; // closing quote
        continue;
      }
      if (/[\s()]/.test(c)) break;
      i += 1;
    }
    atoms.push({ start, end: i });
  }

  return atoms;
}

/** Quotes are syntax, never operand content — `tokenize` strips them the same way. */
function unquote(text: string): string {
  return text.replace(/"/g, "");
}

/**
 * Read the atom under the caret, or `undefined` when there is nothing to
 * complete.
 *
 * "Under the caret" means `start < caret <= end`: the caret has to be past at
 * least one character of the atom. A caret resting *before* a word (`|tag:x`)
 * completes nothing, because nothing has been typed there yet — and neither
 * does a caret in whitespace, or in an empty field.
 *
 * Three things return `undefined` on purpose:
 *
 * - **An unknown prefix's operand.** `foo:ba` is free text by rule 1, so
 *   offering it a field's values would be inventing a filter the user did not
 *   ask for. (Its *field half* still completes — `fo|o:bar` offers `tag:` —
 *   because that is a rewrite the user has to accept before anything happens.)
 * - **A caret on the negation itself** (`-|tag:x`), which is between the sign
 *   and the atom rather than inside either.
 * - **A caret outside the string**, which is what a stale caret from a query
 *   that moved underneath the field looks like.
 *
 * Nothing here throws, for rule 2's reason: it runs on every keystroke.
 */
export function completionsAt(
  raw: string,
  caret: number,
): QueryCompletion | undefined {
  if (!Number.isInteger(caret) || caret < 0 || caret > raw.length) {
    return undefined;
  }

  const atom = scanAtoms(raw).find(
    (candidate) => caret > candidate.start && caret <= candidate.end,
  );
  if (!atom) return undefined;

  let start = atom.start;
  if (raw[start] === "-" && atom.end > start + 1) start += 1;
  if (caret <= start) return undefined;

  // The first colon *outside* quotes, as `tokenize` reads it: a quoted colon
  // (`name:"the sequel: part two"`) is content, not an operator.
  let colon = -1;
  let quoted = false;
  for (let i = start; i < atom.end; i += 1) {
    const c = raw[i];
    if (c === '"') {
      quoted = !quoted;
      continue;
    }
    if (c === ":" && !quoted) {
      colon = i;
      break;
    }
  }

  // Past the colon: the operand half, and only for a field that exists.
  if (colon !== -1 && caret > colon) {
    const name = unquote(raw.slice(start, colon)).toLowerCase();
    if (!isFilterField(name)) return undefined;
    return {
      kind: "operand",
      field: name,
      prefix: unquote(raw.slice(colon + 1, caret)),
      span: { start, end: atom.end },
    };
  }

  /*
   * The field half. The span stops at the colon when there is one, so accepting
   * `tag:` inside `ta|g:dessert` keeps the operand instead of eating it — the
   * replacement carries its own colon, which is what makes the two line up.
   */
  const end = colon === -1 ? atom.end : colon + 1;
  return {
    kind: "field",
    prefix: unquote(raw.slice(start, caret)),
    span: { start, end },
  };
}

/**
 * Write a replacement over a span and tidy what it leaves behind — the export
 * of the same splice `cycleTermAt` rewrites through.
 *
 * Accepting a completion goes through this rather than slicing strings in a
 * component, so a rewrite from the suggestion list is normalised exactly like a
 * rewrite from a chip. `tidy` can shorten the result (it collapses runs of
 * whitespace), which is why the caller places the caret with a clamp rather
 * than trusting `span.start + replacement.length` outright.
 */
export function replaceSpan(
  raw: string,
  span: QuerySpan,
  replacement: string,
): string {
  return spliceSpan(raw, span, replacement);
}

/**
 * Append a term to a query — `field:value`, or a bare `field:` when no operand
 * is given.
 *
 * The bare form is what a palette row that offers a *field* inserts, and it is
 * safe precisely because of 21a's judgement call (a): the tokenizer drops a
 * known field with no operand, so the query the user is looking at keeps
 * returning exactly what it returned before, and the field is left ready for
 * the operand instead of the page going blank while they type it.
 */
export function appendFilterTerm(
  raw: string,
  field: FilterField,
  value?: string,
): string {
  const term = value ? `${field}:${quoteQueryValue(value)}` : `${field}:`;
  const base = raw.trimEnd();
  return base ? `${base} ${term}` : term;
}

// --- writing a picked tag over the word being typed --------------------------

/** A rewritten query, and where the caret goes in it. */
export interface CaretEdit {
  value: string;
  caret: number;
}

/**
 * Write a whole atom over a span, then one space, with the caret after that
 * space — so the next keystroke starts the next word rather than extending this
 * one, and a completion list keyed on the caret has nothing left to offer.
 *
 * No `tidy`: one atom replaced by another orphans no operator and no paren, and
 * leaving the rest of the string byte-for-byte alone is what keeps the caret
 * arithmetic exact. Whitespace already after the span is reused rather than
 * doubled. When something other than whitespace hugs the span — the `)` in
 * `(chick)` — no space is added, because a space inside a paren is what `tidy`
 * exists to remove; the caret goes straight after the atom instead.
 */
export function replaceAtom(
  raw: string,
  span: QuerySpan,
  replacement: string,
): CaretEdit {
  const head = raw.slice(0, span.start);
  const tail = raw.slice(span.end);
  if (tail && !/^\s/.test(tail)) {
    return {
      value: head + replacement + tail,
      caret: head.length + replacement.length,
    };
  }
  return {
    value: `${head}${replacement} ${tail.replace(/^\s+/, "")}`,
    caret: head.length + replacement.length + 1,
  };
}

/** How the word being typed is matched against the tag being inserted. */
export interface TagWordMatch {
  /** Would the tag be offered for this typed prefix? Folded on both sides. */
  matches: (prefix: string) => boolean;
  /**
   * Is this already a whole tag? A `tag:` operand that is one is a filter the
   * user finished, not a word on its way somewhere, so it is never replaced.
   */
  isTag?: (value: string) => boolean;
}

/** Bare words joined into one prefix, at most: "slow cooker" is two. */
const MAX_RUN_WORDS = 4;

const OPERATOR_WORDS = new Set(["AND", "OR", "NOT"]);

/** A word that could be the start of a multi-word label: nothing but letters. */
function isPlainWord(raw: string, atom: QuerySpan): boolean {
  const text = raw.slice(atom.start, atom.end);
  return !/^-|["():]/.test(text) && !OPERATOR_WORDS.has(text.toUpperCase());
}

/**
 * The span of the word being typed, when the tag is what it was heading for.
 *
 * "Being typed" is the atom under the caret (`completionsAt`'s rule), or the
 * atom that ends just before it with nothing but whitespace between — `chick |`
 * still counts, because a space typed out of habit does not mean the word was
 * meant as free text.
 *
 * - **A bare word** (`chick`, `-chick`, `"slow coo`) matches by prefix. The
 *   span excludes the `-`, so a negated word becomes a negated term. Unquoted
 *   multi-word labels are tried too, longest run first: `slow coo` replaces
 *   both words for "slow cooker", while `chicken sou` replaces only `sou` for
 *   "soup". An operator (`AND`/`OR`/`NOT`) is never a word.
 * - **A `tag:` operand** (`tag:chi`, an empty `tag:`) matches the same way,
 *   unless it is already a whole tag (`isTag`).
 * - **Anything else** — another field's operand, the field half of an atom, an
 *   unknown prefix — is not this tag's word.
 */
function typedTagSpan(
  raw: string,
  caret: number,
  { matches, isTag = () => false }: TagWordMatch,
): QuerySpan | undefined {
  let at = Number.isInteger(caret)
    ? Math.min(Math.max(caret, 0), raw.length)
    : raw.length;
  while (at > 0 && /\s/.test(raw[at - 1])) at -= 1;

  const completion = completionsAt(raw, at);
  if (!completion) return undefined;
  const { span, prefix } = completion;

  if (completion.kind === "operand") {
    if (completion.field !== "tag") return undefined;
    const colon = raw.indexOf(":", span.start);
    const operand = unquote(raw.slice(colon + 1, span.end));
    if (operand && isTag(operand)) return undefined;
    return matches(prefix) ? span : undefined;
  }

  // The field half of `field:value` (`ta|g:x`): not a word.
  if (raw[span.end - 1] === ":") return undefined;
  const negated = span.start > 0 && raw[span.start - 1] === "-";
  const word = raw.slice(span.start, span.end);
  if (!negated && OPERATOR_WORDS.has(word.toUpperCase())) return undefined;

  // Longest run of plain words first, so a two-word label wins over its tail.
  if (!negated && isPlainWord(raw, span)) {
    const atoms = scanAtoms(raw);
    const index = atoms.findIndex(
      (atom) => atom.start === span.start && atom.end === span.end,
    );
    for (let size = Math.min(MAX_RUN_WORDS, index + 1); size > 1; size -= 1) {
      const run = atoms.slice(index - size + 1, index);
      const joined = run.every(
        (atom, i) =>
          isPlainWord(raw, atom) &&
          /^\s+$/.test(raw.slice(atom.end, (run[i + 1] ?? span).start)),
      );
      if (!joined) continue;
      const words = run.map((atom) => raw.slice(atom.start, atom.end));
      if (matches([...words, prefix].join(" "))) {
        return { start: run[0].start, end: span.end };
      }
    }
  }

  return matches(prefix) ? span : undefined;
}

/**
 * Write a picked tag into the query as `tag:<tag>`, **replacing the word being
 * typed** when the tag is what that word was heading for, and appending it as
 * before otherwise (`appendFilterTerm`).
 *
 * Typing `chick` and picking "chicken" gives `tag:chicken `, not
 * `chick tag:chicken` — the partial word was a search for the tag, and leaving
 * it behind narrows the result to recipes that also mention "chick". `-chick`
 * gives `-tag:chicken`, `tag:chi` gives `tag:chicken`, `chi|ck pasta` (caret
 * mid-query) replaces only `chick`. A label with a space comes back quoted, as
 * the language writes it everywhere.
 *
 * What counts as a match is the caller's (`TagWordMatch`): it knows the
 * vocabulary — a tag's label, slug and aliases — and this module does not.
 *
 * The caret lands after the term and one space; an append ends with that space
 * too, so a caller that keeps focus in the field gets the same caret either way.
 */
export function insertTagTerm(
  raw: string,
  caret: number,
  tag: string,
  match: TagWordMatch,
): CaretEdit {
  const term = `tag:${quoteQueryValue(tag)}`;
  const span = typedTagSpan(raw, caret, match);
  if (span) return replaceAtom(raw, span, term);
  const value = `${appendFilterTerm(raw, "tag", tag)} `;
  return { value, caret: value.length };
}
