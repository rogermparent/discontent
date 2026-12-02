/**
 * 54c (a03): what the homepage, pantry and shopping plans share — the
 * outcome their cards read, the thing an ask names found in code (a
 * recipe, a meal plan or a collection), the ask's items read and checked
 * against its words, and "I bought …" (Dc4).
 *
 * The shape of every one of these plans (Dc1): one small schema-bound read
 * of the ask (its kind of change and the names in it), checked in code —
 * every name the model gives must be words the ask says, else the ask's
 * own words are read by rule — then the names found in code, what is
 * already so said and left alone, and one held write per change, saved
 * from its card.
 */
import { nameWords } from "recipe-website-common/util/closeRecipeName";
import { fold } from "recipe-website-common/util/fold";
import { queryName } from "recipe-website-common/util/ingredientNames";
import {
  matcherOf,
  sameMatcher,
  type IngredientMatcher,
} from "recipe-website-common/util/matchers";
import {
  MAIN_SHOPPING_LIST,
  shoppingListHref,
} from "recipe-website-common/util/shoppingLists";
import { shoppingNameOf } from "recipe-website-common/util/shoppingView";
import type { ShoppingItem } from "recipe-website-common/util/shoppingTypes";
import { listGroups } from "../../curation/groups";
import { readAllRecipeRows } from "../../curation/recipes";
import {
  onList,
  readShoppingItems,
  readShoppingLists,
} from "../../curation/shopping";
import { listTerms } from "../../curation/terms";
import type { IntentRun } from "./runner";
import { cleanText, resolveDish, type NamedRecipe } from "./text";

/**
 * The intents these plans run — and the plan intent's remove path (55c,
 * `planRemove.ts`), whose one held change is a card like theirs.
 */
export type ChangeIntent = "homepage" | "pantry" | "shopping" | "plan";

/** One held write a card saves (or the CLI's run wrote). */
export interface HeldChange {
  /** The call's id in the conversation (`call_plan_<n>`): the card's review call. */
  call: string;
  tool:
    | "feature"
    | "inventory_add"
    | "inventory_remove"
    | "shopping_add"
    | "shopping_check"
    | "shopping_remove"
    | "group_remove_item";
  /** The change in words: "Add Campari to what's on hand". */
  words: string;
  /** What it names, as the card lists it (items, lines). */
  items?: string[];
  /** Where it shows once saved. */
  href?: string;
  /** Its words for the link ("Open the shopping list"). */
  hrefWords?: string;
  /** The call was held (or, unheld, written) without an error. */
  proposed: boolean;
  error?: string;
}

/** A recipe a pantry read names (`inventory_makeable`'s rows). */
export interface MakeableRow {
  slug: string;
  name: string;
  missing?: string[];
}

/** "What can I make?" as the pantry plan read it (no write). */
export interface MakeableView {
  /** The /make page showing the same. */
  link: string;
  scope?: string;
  total: number;
  canMake: MakeableRow[];
  oneAway: MakeableRow[];
  buyNext: { item: string; unlocks: number }[];
}

/** What one of the three plans did (the job's `outcome`). */
export interface ChangesOutcome {
  kind: ChangeIntent;
  /** The held writes, in the order made. */
  changes: HeldChange[];
  /** Said, nothing held: already on the homepage, not on the list. */
  notes: string[];
  /** The homepage plan's target; the plan a dish comes off (55c). */
  target?: ThingRef & { featuredSince?: number };
  /** The pantry's "what can I make?". */
  makeable?: MakeableView;
  /** A read with no write: what's on hand, what's on the list. */
  shown?: { title: string; lines: string[]; link: string; more?: number };
  /**
   * 57a (Da13): an ask of this many lines that held nothing — a line it
   * couldn't read or run, or too many; `notes` says which, on the card.
   */
  lines?: number;
}

/* ------------------------------------------------------------------ */
/* Things by name                                                       */
/* ------------------------------------------------------------------ */

export type ThingType = "recipe" | "group" | "term";

export interface ThingRef {
  type: ThingType;
  slug: string;
  name: string;
}

export interface ResolvedThing extends ThingRef {
  how: "name" | "words" | "close";
  /** Others that answered as well (said, never picked silently). */
  others?: ThingRef[];
}

/** The site page a thing has. */
export function thingHref(thing: Pick<ThingRef, "type" | "slug">): string {
  return thing.type === "recipe"
    ? `/recipe/${thing.slug}`
    : thing.type === "group"
      ? `/group/${thing.slug}`
      : `/tags/${thing.slug}`;
}

/** A thing as the answer's Markdown names it. */
export function thingLink(thing: ThingRef): string {
  return `[${thing.name.replace(/[[\]]/g, "")}](${thingHref(thing)})`;
}

interface Candidate extends ThingRef {
  /** Every name it answers to (a term's label, slug and aliases). */
  names: string[];
  /** A meal plan's date (this week's plan is found by it). */
  date?: number;
  /** A meal plan's tags (55c: a holiday's plans are found by its tag). */
  tags?: string[];
}

/** The candidates a plan may name, read once per run. */
export interface ThingBank {
  recipes: NamedRecipe[];
  groups: Candidate[];
  terms: Candidate[];
}

const words = (text: string) => nameWords(text.replace(/-/g, " "));
const key = (text: string) => words(text).join(" ");

/**
 * The recipes, meal plans and term records (a feature needs a record) of
 * the site, for `resolveThing`. Each read that fails is an empty list.
 */
export async function readThingBank(
  run: IntentRun,
  { terms = true, groups = true }: { terms?: boolean; groups?: boolean } = {},
): Promise<ThingBank> {
  const recipes = await readAllRecipeRows(run.ctx).then(
    (rows) =>
      rows.map((row) => ({
        slug: row.slug,
        name: row.name,
        ...(row.tags ? { tags: row.tags } : {}),
      })),
    () => [] as NamedRecipe[],
  );
  const groupRows = groups
    ? await listGroups(run.ctx, { limit: 500 }).then(
        (answer) => answer.groups,
        () => [],
      )
    : [];
  const termRows = terms
    ? await listTerms(run.ctx, { records: true }).then(
        (answer) => answer.terms,
        () => [],
      )
    : [];
  return {
    recipes,
    groups: groupRows.map((group) => ({
      type: "group",
      slug: group.slug,
      name: group.name || group.slug,
      names: [group.name, group.slug].filter(Boolean),
      ...(typeof group.date === "number" ? { date: group.date } : {}),
      ...(group.tags?.length ? { tags: group.tags } : {}),
    })),
    terms: termRows.map((term) => ({
      type: "term",
      slug: term.slug,
      name: term.label || term.slug,
      names: [term.label, term.slug, ...(term.aliases ?? [])].filter(Boolean),
    })),
  };
}

/**
 * The thing `name` is (54c, Dc3), found in code, never guessed: at each of
 * three stages — the name itself (a term's label, slug or alias; a plan's
 * name or slug; a recipe's name), every word of it, a close name — the
 * kinds in `order`, the first kind with an answer taking it. A recipe tie
 * goes to `resolveDish`'s pick; the others are handed back to be said.
 */
export function resolveThing(
  name: string,
  bank: ThingBank,
  order: readonly ThingType[] = ["term", "group", "recipe"],
): ResolvedThing | undefined {
  const wanted = words(name);
  if (wanted.length === 0) return undefined;
  const wantedKey = wanted.join(" ");
  const named = (candidate: Candidate) =>
    candidate.names.some((each) => key(each) === wantedKey);
  const worded = (candidate: Candidate) =>
    candidate.names.some((each) => {
      const have = new Set(words(each));
      return wanted.every((word) => have.has(word));
    });
  for (const how of ["name", "words", "close"] as const) {
    for (const type of order) {
      if (type === "recipe") {
        const dish = resolveDish(name, bank.recipes);
        if (!dish || dish.how !== how) continue;
        return {
          type: "recipe",
          slug: dish.slug,
          name: dish.name,
          how,
          ...(dish.others?.length
            ? {
                others: dish.others.map((other) => ({
                  type: "recipe" as const,
                  slug: other.slug,
                  name: other.name,
                })),
              }
            : {}),
        };
      }
      if (how === "close") continue;
      const list = type === "group" ? bank.groups : bank.terms;
      const found = list.filter(how === "name" ? named : worded);
      if (found.length === 0) continue;
      /* The fewest extra words first: "Christmas" before "Christmas Eve". */
      const ranked = [...found].sort(
        (a, b) => words(a.name).length - words(b.name).length,
      );
      const [pick, ...rest] = ranked;
      return {
        type,
        slug: pick.slug,
        name: pick.name,
        how,
        ...(rest.length
          ? {
              others: rest.map(({ type: each, slug, name: label }) => ({
                type: each,
                slug,
                name: label,
              })),
            }
          : {}),
      };
    }
  }
  return undefined;
}

/* ------------------------------------------------------------------ */
/* The ask's words                                                      */
/* ------------------------------------------------------------------ */

/** The most names a plan reads from one ask. */
export const CHANGE_NAMES_MAX = 12;

/** What leads an item and is not its name: "a bottle of", "some", "2". */
const ITEM_LEAD =
  /^(?:(?:a|an|some|the|more|another|a few|a couple of|one|two|three|four|five|six|a dozen|\d+(?:[./]\d+)?)\s+)*(?:(?:bottles?|cans?|jars?|bags?|boxes?|cartons?|dozen|bunch(?:es)?|packs?|packages?|pounds?|lbs?|heads?|loaf|loaves|sticks?|blocks?|tins?|tubs?|pints?|quarts?|gallons?)\s+of\s+)?/i;

/** What trails an item and is not its name: "today", "for the party". */
const ITEM_TAIL =
  /\s+(?:today|yesterday|now|already|again|too|as well|this (?:morning|afternoon|evening|week)|at (?:the )?\w+(?: \w+)?|for (?:the|a|my|our) .*)$/i;

/** An item as a list would hold it: the name, without "a bottle of". */
export function itemName(text: string): string | undefined {
  let name = text
    .replace(/[.!?;]+$/g, "")
    .replace(/^["“”']+|["“”']+$/g, "")
    .trim();
  for (let i = 0; i < 3; i += 1) {
    const cut = name.replace(ITEM_TAIL, "").replace(ITEM_LEAD, "").trim();
    if (cut === name) break;
    name = cut;
  }
  return cleanText(name, 80);
}

/**
 * Whether every content word of `name` is a word of the ask (the guard on
 * the model's names: a name the ask doesn't say is not taken, Dc1).
 */
export function inAsk(name: string, ask: string): boolean {
  const have = new Set(words(ask));
  const wanted = words(name);
  return wanted.length > 0 && wanted.every((word) => have.has(word));
}

/**
 * The model's names, each cleaned (`itemName`) and kept only when the ask
 * says it; deduped, at most `CHANGE_NAMES_MAX`.
 */
export function guardNames(value: unknown, ask: string): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const each of value) {
    const name = typeof each === "string" ? itemName(each) : undefined;
    if (!name || !inAsk(name, ask)) continue;
    const id = key(name);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(name);
    if (out.length >= CHANGE_NAMES_MAX) break;
  }
  return out;
}

/** A list of names in the ask's words: "eggs, milk and Campari". */
export function splitNames(text: string): string[] {
  return text
    .split(/\s*(?:,|;|\band\b|&|\bplus\b|\+)\s*/i)
    .map((part) => itemName(part))
    .filter((part): part is string => !!part)
    .slice(0, CHANGE_NAMES_MAX);
}

/** The ask's words, lowercased, its quotes straightened. */
export function plainAsk(ask: string): string {
  return ask.toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, " ").trim();
}

/* ------------------------------------------------------------------ */
/* On hand and on the list                                              */
/* ------------------------------------------------------------------ */

/**
 * The item of `list` that `name` is (folded, plurals aside; a matcher by its
 * matcher, so "beans" is `any bean`), if any.
 */
export function sameItem(
  name: string,
  list: readonly string[],
): string | undefined {
  const wanted = key(name);
  const plain = fold(name).trim();
  const matcher = matcherOf(name);
  return list.find(
    (each) =>
      fold(each).trim() === plain ||
      key(each) === wanted ||
      (!!matcher && sameMatcher(matcher, matcherOf(each))),
  );
}

/** A pattern or family item (43m) that can stand for things, else `undefined`. */
export function itemMatcher(item: string): IngredientMatcher | undefined {
  const matcher = matcherOf(item);
  return matcher && !matcher.error ? matcher : undefined;
}

/**
 * The pattern item of `list` that covers `name` (54c review 6): with `bean*`
 * on hand, "black beans" is on hand already. Never for a name that is itself
 * a pattern ("beans" is `any bean`, which `sameItem` reads).
 */
export function coveringItem(
  name: string,
  list: readonly string[],
): string | undefined {
  if (matcherOf(name)) return undefined;
  const line = queryName(name);
  if (line.words.length === 0) return undefined;
  return list.find((each) => itemMatcher(each)?.member(line));
}

/** What an on-hand pattern stands for: "every line with a word starting “bean”". */
export function patternMeaning(item: string): string {
  const matcher = itemMatcher(item);
  if (!matcher) return item;
  if (matcher.kind === "family") return `every ${matcher.noun}`;
  if (matcher.kind === "prefix") {
    return `every line with a word starting “${matcher.text.replace(/\*+$/, "")}”`;
  }
  return "every line it matches";
}

/** "the pattern bean*, which stands for every line with a word starting “bean”". */
export function patternWords(item: string): string {
  const matcher = itemMatcher(item);
  if (!matcher) return item;
  const name =
    matcher.kind === "family"
      ? `“${matcher.text}”`
      : `the pattern ${matcher.text}`;
  return `${name}, which stands for ${patternMeaning(item)}`;
}

/**
 * What of `names` is on hand (`onHand`), each by the list's own item — the
 * same item, or a pattern covering it — and what is not.
 */
export function onHandOf(
  names: readonly string[],
  onHand: readonly string[],
): {
  same: { name: string; item: string }[];
  covered: { name: string; item: string }[];
  absent: string[];
} {
  const same: { name: string; item: string }[] = [];
  const covered: { name: string; item: string }[] = [];
  const absent: string[] = [];
  for (const name of names) {
    const item = sameItem(name, onHand);
    const cover = item ? undefined : coveringItem(name, onHand);
    if (item) same.push({ name, item });
    else if (cover) covered.push({ name, item: cover });
    else absent.push(name);
  }
  return { same, covered, absent };
}

/** "black beans is already on hand: bean* covers it." */
export function alreadyOnHandNotes(
  same: readonly { item: string }[],
  covered: readonly { name: string; item: string }[],
): string[] {
  const notes: string[] = [];
  if (same.length > 0) {
    notes.push(
      `${namesWords(same.map((each) => each.item))} ${same.length === 1 ? "is" : "are"} already on hand.`,
    );
  }
  for (const each of covered) {
    notes.push(`${each.name} is on hand already: ${patternWords(each.item)}.`);
  }
  return notes;
}

/** The shopping list's items, the list a plan names (main without one). */
export async function readListItems(
  run: IntentRun,
  list?: string,
): Promise<ShoppingItem[]> {
  return readShoppingItems(onList(run.ctx, list)).catch(() => []);
}

/** The items of `items` that a tick by `name` ticks (as `shopping_check`'s `names`). */
export function itemsNamed(
  name: string,
  items: readonly ShoppingItem[],
): ShoppingItem[] {
  const wanted = shoppingNameOf(name).key;
  return items.filter((item) => shoppingNameOf(item.text).key === wanted);
}

/** "Campari", "Campari and lime", "Campari, lime and eggs". */
export function namesWords(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** What `run.tool`'s answer `raw` is, as an object. */
export function rawObject(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

/** The on-hand list's items (`inventory_get`'s), read as a step. */
export async function readOnHand(run: IntentRun): Promise<string[]> {
  const got = await run.tool("inventory_get", {});
  const items = rawObject(got.raw).items;
  return Array.isArray(items)
    ? items.filter((item): item is string => typeof item === "string")
    : [];
}

/** A held change, from its call's answer. */
export function changeOf(
  answer: { call: string; isError: boolean; error?: string },
  change: Omit<HeldChange, "call" | "proposed" | "error">,
): HeldChange {
  return {
    ...change,
    call: answer.call,
    proposed: !answer.isError,
    ...(answer.isError && answer.error ? { error: answer.error } : {}),
  };
}

/**
 * "I bought …" (54c, Dc4), the pantry's and the shopping list's alike: what
 * is on the shopping list and not ticked is ticked (one held
 * `shopping_check` by name per list); what is not on the list goes on what's
 * on hand (one held `inventory_add`), but for what is there already (or a
 * pattern covers). What is already ticked, or already on hand, is said.
 *
 * With no list named, every list is read — the main list first, then the
 * saved ones (50d) — and a name is ticked on the first that holds it
 * unticked (54c review 4): eggs on the Thanksgiving list are bought from it,
 * not put on hand.
 */
export async function boughtChanges(
  run: IntentRun,
  names: readonly string[],
  { list, onHand }: { list?: string; onHand?: string[] } = {},
): Promise<{ changes: HeldChange[]; notes: string[] }> {
  const changes: HeldChange[] = [];
  const notes: string[] = [];
  const lists: { id?: string; name?: string; items: ShoppingItem[] }[] = list
    ? [
        {
          id: list,
          name: (await readShoppingLists(run.ctx).catch(() => [])).find(
            (each) => each.id === list,
          )?.name,
          items: await readListItems(run, list),
        },
      ]
    : [
        { items: await readListItems(run) },
        ...(await Promise.all(
          (await readShoppingLists(run.ctx).catch(() => []))
            .filter((each) => !each.main && each.id !== MAIN_SHOPPING_LIST)
            .map(async (each) => ({
              id: each.id,
              name: each.name,
              items: await readListItems(run, each.id),
            })),
        )),
      ];
  const tick = new Map<number, string[]>();
  /* Already ticked, by the list that says so (56d, 54 c08). */
  const ticked = new Map<number, string[]>();
  const rest: string[] = [];
  for (const name of names) {
    const at = lists.findIndex((each) =>
      itemsNamed(name, each.items).some((item) => !item.checked),
    );
    if (at >= 0) tick.set(at, [...(tick.get(at) ?? []), name]);
    else {
      const on = lists.findIndex(
        (each) => itemsNamed(name, each.items).length > 0,
      );
      if (on >= 0) ticked.set(on, [...(ticked.get(on) ?? []), name]);
      else rest.push(name);
    }
  }
  for (const [at, ticking] of tick) {
    const { id, name: listName, items } = lists[at];
    /* 56d (54 c08): a saved list is named and linked, and the words say
       plainly that nothing goes on hand. */
    const saved = Boolean(id && id !== MAIN_SHOPPING_LIST);
    const where = saved ? ` “${listName ?? id}”` : "";
    run.say(
      saved
        ? `Ticking ${namesWords(ticking)} on the saved list${where}, not adding to what's on hand.`
        : `Ticking ${namesWords(ticking)} on the shopping list.`,
    );
    const answer = await run.tool("shopping_check", {
      names: ticking,
      ...(id ? { list: id } : {}),
    });
    changes.push(
      changeOf(answer, {
        tool: "shopping_check",
        words: saved
          ? `Tick ${namesWords(ticking)} on the saved list${where}, not added to what's on hand`
          : `Tick ${namesWords(ticking)} on the shopping list`,
        items: ticking.flatMap((name) =>
          itemsNamed(name, items)
            .filter((item) => !item.checked)
            .map((item) => item.text),
        ),
        href: saved && id ? shoppingListHref(id) : "/shopping",
        hrefWords: saved
          ? `Open the saved list${where}`
          : "Open the shopping list",
      }),
    );
  }
  for (const [at, done] of ticked) {
    const { id, name: listName } = lists[at];
    const where =
      id && id !== MAIN_SHOPPING_LIST
        ? `the saved list “${listName ?? id}”`
        : "the shopping list";
    notes.push(
      `${namesWords(done)} ${done.length === 1 ? "is" : "are"} already ticked on ${where}.`,
    );
  }
  if (rest.length > 0) {
    const have = onHand ?? (await readOnHand(run));
    const { same, covered, absent: add } = onHandOf(rest, have);
    notes.push(...alreadyOnHandNotes(same, covered));
    if (add.length > 0) {
      run.say(`Adding ${namesWords(add)} to what's on hand.`);
      const answer = await run.tool("inventory_add", { items: add });
      changes.push(
        changeOf(answer, {
          tool: "inventory_add",
          words: `Add ${namesWords(add)} to what's on hand`,
          items: add,
          href: "/make",
          hrefWords: "Open What can I make?",
        }),
      );
    }
  }
  return { changes, notes };
}

/** The answer's Markdown, from what the plan did. */
export function changesAnswer(
  outcome: ChangesOutcome,
  hold: boolean,
  lead?: string,
): string {
  const lines: string[] = [];
  if (lead) lines.push(lead);
  const made = outcome.changes.filter((change) => change.proposed);
  const failed = outcome.changes.filter((change) => !change.proposed);
  if (made.length > 0) {
    if (lines.length > 0) lines.push("");
    lines.push(hold ? "Held for your OK:" : "Done:");
    for (const change of made) {
      /* 56d: a saved list's change links the list it ticks on. */
      const link = change.href?.startsWith("/shopping?list=")
        ? ` ([${change.hrefWords ?? "Open it"}](${change.href}))`
        : "";
      lines.push(`- ${change.words}.${link}`);
    }
  }
  const heads = [
    ...failed.map(
      (change) =>
        `“${change.words}” could not be ${hold ? "held" : "made"}${change.error ? `: ${change.error}` : ""}.`,
    ),
    ...outcome.notes,
  ];
  if (made.length === 0 && failed.length === 0 && !lead) {
    lines.push("Nothing to change.");
  }
  if (heads.length > 0) lines.push("", `**Heads up:** ${heads.join(" ")}`);
  return lines.join("\n");
}
