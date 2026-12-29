/**
 * "Replace my shopping list with the pernil's ingredients": the whole list,
 * shown before and after, and a choice — as 56c's replace is for a plan.
 *
 * 1. **The ask, in code** (`replaceListAsk`): the list, and what goes on it.
 * 2. **What goes on it**, found by name: recipes, meal plans ("this week's
 *    plan"), "them" (what came just before, `before.ts`), and plain things.
 *    A name that says it is a plan and is none holds nothing.
 * 3. **The list now and as it would be** (`previewShoppingReplace`), row by
 *    row, both read by the list's own rules.
 * 4. **Two held writes, alternatives**: Replace (one commit, checked again at
 *    the Save: a list changed since is left alone) and Save as a new list.
 *    Neither is a tool any model is offered (`CURATOR_ONLY_WRITES`). An empty
 *    list has nothing to replace: it is an ordinary add.
 *
 * A run that writes as it goes (the CLI's) holds neither and says so.
 */
import { MAIN_SHOPPING_LIST } from "recipe-website-common/util/shoppingLists";
import { previewShoppingReplace } from "../../curation/shopping";
import type { ShoppingAddInput } from "../../curation/schema";
import type { ThingsBefore } from "./before";
import { listDiff, listDiffWords, type ListRowNow } from "./listDiff";
import { pointsBack, type ReplaceListAsk } from "./listRef";
import {
  changeOf,
  changesAnswer,
  namesWords,
  plainAsk,
  readThingBank,
  resolveThing,
  splitNames,
  thingLink,
  type ThingBank,
} from "./lists";
import type { IntentRun } from "./runner";
import {
  askedScale,
  listNamed,
  listRows,
  noListNote,
  planName,
  saysThe,
  weekAsked,
  weekPlan,
  WEEK_PLAN,
  type ShoppingOutcome,
} from "./shopping";

/** The list a replace ask names, as its card shows it. */
export interface ListReplaced {
  /** `main`, or a saved list's id. */
  id: string;
  name: string;
  before: ListRowNow[];
  after: ListRowNow[];
  /** What goes on it, in names. */
  from: string[];
  /** The held `shopping_replace`. */
  call?: string;
  /** The held `shopping_list_new`: its other choice. */
  createCall?: string;
  /** The new list's name. */
  newName: string;
}

/** Rows of a list the answer spells out; the card has them all. */
const ROWS_SAID = 30;

const said = (rows: readonly ListRowNow[]) =>
  rows.length === 0
    ? "nothing"
    : `${rows
        .slice(0, ROWS_SAID)
        .map((row) => `${row.text}${row.checked ? " (ticked)" : ""}`)
        .join(
          "; ",
        )}${rows.length > ROWS_SAID ? `; and ${rows.length - ROWS_SAID} more` : ""}`;

/** "The pernil's ingredients", "everything for the pernil": the pernil. */
function withoutIngredients(text: string): string {
  return text
    .replace(
      /^(?:just|only)\s+|^(?:the\s+)?(?:ingredients|shopping|groceries|stuff|things)\s+(?:for|of|from|in)\s+|^(?:everything|all|what)\s+(?:(?:i|we)\s+need\s+)?(?:for|in)\s+/g,
      "",
    )
    .replace(/(?:'s|s')?\s+(?:ingredients|shopping|groceries)$/, "")
    .trim();
}

interface Source {
  input: ShoppingAddInput;
  name: string;
}

/** What goes on the list, found by name — or why nothing is held. */
function readSources(
  what: string,
  bank: ThingBank,
  before: ThingsBefore | undefined,
): { sources: Source[]; notes: string[] } | { problem: string } {
  const scale = askedScale(what);
  const scaled = scale ? { scale } : {};
  const group = (thing: { slug: string; name: string }): Source => ({
    input: { group: thing.slug, ...scaled },
    name: thing.name,
  });
  const recipe = (thing: { slug: string; name: string }): Source => ({
    input: { recipe: thing.slug, ...scaled },
    name: thing.name,
  });
  const bare = withoutIngredients(what);
  if (pointsBack(bare)) {
    if (before?.plan) return { sources: [group(before.plan)], notes: [] };
    if (before?.recipes?.length) {
      return { sources: before.recipes.map(recipe), notes: [] };
    }
    return {
      problem:
        before?.pending || before?.undecided
          ? `Save the plan ${before.pending?.name ?? before.undecided} first, then ask again: a list is replaced with what is saved.`
          : `I couldn't tell what “${bare}” is, so I changed nothing. Name it (“replace my shopping list with the pernil's ingredients”).`,
    };
  }
  const week = weekAsked(bare);
  const sources: Source[] = [];
  const notes: string[] = [];
  let rest = what;
  if (week) {
    const plan = weekPlan(bank, week);
    if (!plan) {
      return {
        problem: `I couldn't tell which meal plan is ${week} week's, so I changed nothing: name it (“replace my shopping list with the Thanksgiving plan”).`,
      };
    }
    sources.push(group(plan));
    rest = what
      .replace(WEEK_PLAN, "")
      .replace(/^[\s,]*(?:and|plus)?\s+|[\s,]*(?:and|plus)?\s*$/g, "")
      .trim();
  }
  /* The ask with each "'s ingredients" gone, so "the pernil's" says "the
   * pernil" (`saysThe`). */
  const ask = plainAsk(rest).replace(
    /(?:'s|s')?\s+(?:ingredients|shopping|groceries)\b/g,
    "",
  );
  const find = (name: string): Source | "no plan" | undefined => {
    const asPlan = /\b(?:plan|menu)\b/.test(name);
    const called = asPlan ? planName(name) : name;
    const thing = called
      ? resolveThing(
          called,
          bank,
          asPlan ? ["group", "recipe"] : ["recipe", "group"],
        )
      : undefined;
    if (asPlan && thing?.type !== "group") return "no plan";
    if (!thing) return undefined;
    /* As an add reads a name: "eggs" is never Eggs Benedict. */
    if (!asPlan && thing.how !== "name" && !saysThe(ask, name))
      return undefined;
    if (thing.others?.length) {
      notes.push(
        `“${name}” could be more than one: I took ${thingLink(thing)}; ${thing.others.length === 1 ? "the other is" : "the others are"} ${thing.others.slice(0, 3).map(thingLink).join(", ")}.`,
      );
    }
    return thing.type === "group" ? group(thing) : recipe(thing);
  };
  if (rest) {
    /* The whole first: "the soup and salad plan" is one plan. */
    const article = /^(?:the|my|our)\s+/;
    const whole = find(withoutIngredients(rest).replace(article, ""));
    if (whole && whole !== "no plan") sources.push(whole);
    else {
      const plain: string[] = [];
      for (const each of splitNames(rest)) {
        const name = withoutIngredients(each.toLowerCase());
        const found = find(name);
        if (found === "no plan") {
          return {
            problem: `I couldn't find a meal plan called “${planName(name) || name}”, so I changed nothing.`,
          };
        }
        if (found) sources.push(found);
        else if (/\bingredients\b/.test(each)) {
          return {
            problem: `I couldn't find a recipe called “${name}”, so I changed nothing.`,
          };
        } else plain.push(each);
      }
      if (plain.length > 0) {
        sources.push({ input: { items: plain }, name: namesWords(plain) });
      }
    }
  }
  return sources.length > 0
    ? { sources, notes }
    : {
        problem:
          "I couldn't tell what to put on the list instead, so I changed nothing: name it (“replace my shopping list with the pernil's ingredients”).",
      };
}

export async function runListReplace(
  run: IntentRun,
  ask: ReplaceListAsk,
  before: ThingsBefore | undefined,
  outcome: ShoppingOutcome,
): Promise<{ text: string; outcome: ShoppingOutcome }> {
  const answer = (note?: string) => {
    if (note) outcome.notes.push(note);
    return { text: changesAnswer(outcome, run.hold), outcome };
  };
  run.say("Reading the shopping list.");
  const got = await run.tool("shopping_get", {});
  const lists = listRows(got.raw);
  const named = ask.list ? listNamed(ask.list, lists) : undefined;
  if (ask.list && !named) return answer(noListNote(ask.list, lists));
  const onList = named ? { list: named.id } : {};

  const bank = await readThingBank(run, { terms: false });
  const read = readSources(ask.what, bank, before);
  if ("problem" in read) return answer(read.problem);
  outcome.notes.push(...read.notes);
  const sources = read.sources.map((source) => source.input);
  const from = read.sources.map((source) => source.name);

  let preview: Awaited<ReturnType<typeof previewShoppingReplace>>;
  try {
    preview = await previewShoppingReplace(run.ctx, { ...onList, sources });
  } catch (error) {
    return answer(
      `I couldn't work out the new list, so I changed nothing: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  if (preview.after.length === 0) {
    return answer(
      `${namesWords(from)} would leave the list empty, so I changed nothing.`,
    );
  }
  outcome.notes.push(...preview.warnings);

  if (preview.expect.length === 0) {
    /* Nothing on it: an ordinary add, a card each. */
    for (const source of read.sources) {
      const added = await run.tool("shopping_add", {
        ...source.input,
        ...onList,
      });
      outcome.changes.push(
        changeOf(added, {
          tool: "shopping_add",
          words: `Add ${source.name} to the shopping list${named ? ` “${named.name}”` : ""}`,
          items: [source.name],
          href: "/shopping",
          hrefWords: "Open the shopping list",
        }),
      );
    }
    return answer("The list is empty, so there was nothing to replace.");
  }

  const replaced: ListReplaced = {
    id: preview.list.id,
    /* With one list, it is just the shopping list. */
    name:
      preview.list.id === MAIN_SHOPPING_LIST && lists.length <= 1
        ? "Shopping list"
        : preview.list.name,
    before: preview.before,
    after: preview.after,
    from,
    newName: from[0].slice(0, 80),
  };
  outcome.replacesList = replaced;
  if (run.hold && run.has("shopping_replace")) {
    run.say(
      `Holding the new list: ${preview.after.length} lines in place of ${preview.before.length}.`,
    );
    const set = await run.tool(
      "shopping_replace",
      { ...onList, sources, expect: preview.expect },
      { name: replaced.name },
    );
    if (set.held && !set.isError) replaced.call = set.call;
    run.say("Holding the other choice: the same lines as a new list.");
    const made = await run.tool(
      "shopping_list_new",
      { name: replaced.newName, sources },
      replaced.call ? { alternativeTo: replaced.call } : {},
    );
    if (made.held && !made.isError) replaced.createCall = made.call;
  }
  return { text: replaceListAnswer(outcome, replaced), outcome };
}

function replaceListAnswer(
  outcome: ShoppingOutcome,
  replaced: ListReplaced,
): string {
  const held = replaced.call !== undefined;
  const lines = [
    held
      ? `Nothing has changed yet. Here is ${replaced.name} now and as you asked, held for your OK.`
      : `This run writes as it goes, so I changed nothing: replacing a list waits for your OK on the curator page. Here is ${replaced.name} now and as you asked.`,
    "",
    `**Now** (${replaced.before.length}): ${said(replaced.before)}.`,
    "",
    `**As you asked** (${replaced.after.length}), ${listDiffWords(listDiff(replaced.before, replaced.after))}: ${said(replaced.after)}.`,
  ];
  if (held) {
    lines.push(
      "",
      `- **Replace ${replaced.name}** takes everything off it, ticked lines too, and puts the new lines on. One undo in Git brings the old list back.`,
      `- **Save as a new list** makes “${replaced.newName}” beside it, and leaves ${replaced.name} as it is.`,
      "- **Skip** changes nothing.",
    );
  }
  if (outcome.notes.length > 0) {
    lines.push("", `**Heads up:** ${outcome.notes.join(" ")}`);
  }
  return lines.join("\n");
}
