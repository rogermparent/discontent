/**
 * The half of a recipe its page's data leaves out, read from the page itself.
 *
 * Some sites publish a schema.org Recipe with the ingredients and no steps
 * (or the other way round) while the page shows both. An import that trusts
 * the data loses the rest, so a page whose data has one half is read here for
 * the other: by code, from a list the page plainly labels. What code can't be
 * sure of is left to the model (`applyLlm`).
 *
 * 1. The recipe card or the microdata (`listPlaces`, as "Add groups" reads).
 * 2. A heading that says "Instructions", "Directions", "Method"… or
 *    "Ingredients" and nothing else, then the list under it — with its
 *    subheadings as groups — up to the next heading of its rank, or one that
 *    starts something else ("Notes", "Nutrition"). Paragraphs count as steps
 *    only when they are numbered.
 *
 * A list is taken only when it reads as what its label says (`readsAs`), and
 * a page with two different lists under such headings gives none: which is
 * the recipe's is not code's to guess. Pure and Node-safe: no I/O, no model.
 */
import type { Element, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import type { Ingredient, InstructionEntry } from "../controller/types";
import {
  HEADING_TAGS,
  SKIP_TAGS,
  allBold,
  clean,
  listPlaces,
  readSections,
  spacedText,
  type CardPart,
} from "./cardGroups";
import { attr, elements, type Parent } from "./hastQuery";
import { htmlToMarkdown } from "./htmlMarkdown";
import { looksLikeIngredient } from "./ingredientLooks";
import {
  headingName,
  lineWords,
  UNITS,
  type SourceSection,
} from "./lineGroups";
import { isDropRegion } from "./pageText";
import { createIngredient } from "./parseIngredients";
import type { BodyHalf, RecipeBody } from "./recipeHalf";

const PART: Record<BodyHalf, CardPart> = {
  ingredients: "ingredients",
  instructions: "steps",
};

/** The label a list sits under: the whole heading, not a part of one. */
const LABEL: Record<CardPart, RegExp> = {
  ingredients: /^(the )?ingredients?( list)?\s*:?$/i,
  steps:
    /^(the )?((cooking|baking|recipe|step[- ]by[- ]step) )?(instructions?|directions?|method|preparation|steps)\s*:?$/i,
};

/** A heading under the label that starts something else. */
const ELSEWHERE =
  /^(ingredients?|instructions?|directions?|method|preparation|steps|equipment|tools?|notes?|(recipe |cook'?s |chef'?s |expert |pro )?tips?|nutrition|video|storage|storing|to store|make[- ]ahead|faqs?|frequently|variations?|substitutions?|serving suggestions?|more|related|you (may|might)|comments?|leave|reviews?|rate|rating|share|pin|print|save|did you|keywords?|tags?|categor|about|shop|newsletter|sign ?up|subscribe|join|follow)\b/i;

const MAX_LABEL_CHARS = 40;
const MAX_GROUP_CHARS = 80;

/** Site chrome: never where a recipe's own list is. */
const CHROME = new Set(["nav", "footer", "dialog"]);

function hidden(element: Element): boolean {
  return (
    (SKIP_TAGS.has(element.tagName) && element.tagName !== "form") ||
    CHROME.has(element.tagName) ||
    isDropRegion(element) ||
    attr(element, "hidden") !== undefined ||
    /display\s*:\s*none/i.test(attr(element, "style") ?? "")
  );
}

/** A list whose items are all links: a menu, related posts, share buttons. */
function isLinkList(list: Element): boolean {
  const items = elements(list, (element) => element.tagName === "li");
  return items.every((item) => {
    const text = clean(spacedText(item));
    const linked = elements(item, (inner) => inner.tagName === "a")
      .map((link) => clean(spacedText(link)))
      .join(" ");
    return !text || (linked !== "" && linked.length >= text.length * 0.9);
  });
}

/** "1. Heat the oven", "Step 2: Mix": its number, and the rest. */
const NUMBERED = /^(?:step\s*)?(\d{1,2})(?:\s*[.):]\s*|\s+)(?=\S)/i;

/**
 * Lines that carry their own numbers — a page that draws them itself, so
 * "1 Heat the oven" — without them, when they count up from 1 in every group
 * or through all of them. Steps only: an ingredient's number is its amount.
 */
function unnumbered(sections: readonly SourceSection[]): SourceSection[] {
  const numberOf = (line: string) => Number(NUMBERED.exec(line)?.[1] ?? 0);
  const perGroup = sections.every((section) =>
    section.lines.every((line, index) => numberOf(line) === index + 1),
  );
  const through = sections
    .flatMap((section) => section.lines)
    .every((line, index) => numberOf(line) === index + 1);
  if (!perGroup && !through) return [...sections];
  return sections.map((section) => ({
    ...section,
    lines: section.lines.map((line) => line.replace(NUMBERED, "")),
  }));
}

/** Whether lines read as what their label says they are. */
function readsAs(part: CardPart, sections: readonly SourceSection[]): boolean {
  const lines = sections.flatMap((section) => section.lines);
  if (lines.length < 2) return false;
  const share = (test: (line: string) => boolean) =>
    lines.filter(test).length / lines.length;
  if (part === "ingredients") {
    return (
      lines.every((line) => line.length <= 250) &&
      share(looksLikeIngredient) >= 0.5
    );
  }
  return (
    lines.every((line) => line.length <= 3_000) &&
    share((line) => line.split(" ").length >= 4) >= 0.6 &&
    share(looksLikeIngredient) < 0.5
  );
}

/** Each run under a heading that is the part's label (see the module note). */
function labelledLists(tree: Root, part: CardPart): SourceSection[][] {
  const found: SourceSection[][] = [];
  let run:
    | {
        rank: number;
        sections: SourceSection[];
        /** The box the current group's list was in: a second, elsewhere, is not its. */
        box?: Parent;
        /** Numbered paragraphs read so far in the current group. */
        numbered: number;
      }
    | undefined;
  const end = () => {
    const sections = run?.sections.filter((section) => section.lines.length);
    if (sections?.length) found.push(sections);
    run = undefined;
  };
  const lines = () => {
    if (run!.sections.length === 0) run!.sections.push({ lines: [] });
    return run!.sections.at(-1)!.lines;
  };
  const visit = (node: Parent) => {
    for (const child of node.children) {
      if (child.type !== "element" || hidden(child)) continue;
      const tag = child.tagName;
      const isList = tag === "ol" || tag === "ul";
      const heading =
        HEADING_TAGS.has(tag) ||
        (["p", "div", "strong", "b"].includes(tag) && allBold(child));
      if (heading && !elements(child, (inner) => inner.tagName === "li")[0]) {
        const text = clean(spacedText(child));
        const rank = HEADING_TAGS.has(tag) ? Number(tag.slice(1)) : 7;
        if (text.length <= MAX_LABEL_CHARS && LABEL[part].test(text)) {
          /* "Ingredients:" again in bold inside a group: the group's, not a
           * second list's. */
          if (run && rank > run.rank) continue;
          end();
          run = { rank, sections: [], numbered: 0 };
        } else if (run && text) {
          if (rank <= run.rank || ELSEWHERE.test(text)) end();
          else if (text.length <= MAX_GROUP_CHARS) {
            run.sections.push({ name: headingName(text), lines: [] });
            run.box = undefined;
            run.numbered = 0;
          }
        }
        continue;
      }
      if (run && isList) {
        if (isLinkList(child)) continue;
        /* A second list of a group is its own only beside the first: a
         * list split by a photo, not one from further down the page. */
        if (run.box && run.box !== node) {
          end();
          continue;
        }
        run.box = node;
        for (const section of readSections([child], part)) {
          if (section.name) run.sections.push(section);
          else lines().push(...section.lines);
        }
        continue;
      }
      /* A paragraph holds no list, and its bold words are no group. */
      if (run && tag === "p") {
        const text = clean(spacedText(child));
        if (
          part === "steps" &&
          !run.box &&
          Number(NUMBERED.exec(text)?.[1]) === run.numbered + 1
        ) {
          run.numbered += 1;
          lines().push(text);
        }
        continue;
      }
      visit(child);
    }
  };
  visit(tree);
  end();
  return found;
}

/** A half read off the page, and how to say where from. */
export interface PageHalf {
  half: BodyHalf;
  /** Lines or steps, headings left out. */
  count: number;
  ingredients?: Ingredient[];
  instructions?: InstructionEntry[];
}

/** One text as the importer stores a data string: entities and spaces tidied. */
const stored = (text: string) => htmlToMarkdown(text).replaceAll(/ +/g, " ");

function asIngredients(sections: readonly SourceSection[]): Ingredient[] {
  return sections.flatMap((section): Ingredient[] => [
    ...(section.name
      ? [{ ingredient: `${stored(section.name)}:`, type: "heading" as const }]
      : []),
    ...section.lines.flatMap((line) => createIngredient(stored(line)) ?? []),
  ]);
}

function asSteps(sections: readonly SourceSection[]): InstructionEntry[] {
  return sections.flatMap((section): InstructionEntry[] => {
    const steps = section.lines.map((line) => ({ text: stored(line) }));
    return section.name
      ? [{ name: stored(section.name), instructions: steps }]
      : steps;
  });
}

/** The page's own list for one half, or `undefined` when code can't be sure. */
function readHalf(tree: Root, half: BodyHalf): PageHalf | undefined {
  const part = PART[half];
  const tidy = part === "steps" ? unnumbered : (same: SourceSection[]) => same;
  let sections: SourceSection[] | undefined;
  for (const place of listPlaces(tree)) {
    if (place.part !== part) continue;
    const read = tidy(readSections(place.roots, part));
    if (readsAs(part, read)) {
      sections = read;
      break;
    }
  }
  if (!sections) {
    const lists = labelledLists(tree, part)
      .map((list) => tidy(list))
      .filter((list) => readsAs(part, list));
    /* The same list twice (a phone's copy and a computer's) is one. */
    const texts = new Set(
      lists.map((list) => JSON.stringify(list.map(({ lines }) => lines))),
    );
    if (texts.size !== 1) return undefined;
    sections = lists[0];
  }
  const count = sections.reduce((sum, { lines }) => sum + lines.length, 0);
  return half === "ingredients"
    ? { half, count, ingredients: asIngredients(sections) }
    : { half, count, instructions: asSteps(sections) };
}

/** The lists `html` plainly labels as a recipe's, each half on its own. */
export function pageHalves(html: string): Partial<Record<BodyHalf, PageHalf>> {
  try {
    const tree = fromHtml(html);
    const ingredients = readHalf(tree, "ingredients");
    const instructions = readHalf(tree, "instructions");
    return {
      ...(ingredients ? { ingredients } : {}),
      ...(instructions ? { instructions } : {}),
    };
  } catch (error) {
    /* A page nested too deep to walk is the model's to read. */
    if (!(error instanceof RangeError)) throw error;
    return {};
  }
}

/** A recipe's lines or steps as texts, headings left out. */
function textsOf(recipe: RecipeBody, half: BodyHalf): string[] {
  if (half === "ingredients") {
    return (recipe.ingredients ?? [])
      .filter((line) => line.type !== "heading")
      .map((line) => line.ingredient);
  }
  return (recipe.instructions ?? []).flatMap((entry) =>
    "instructions" in entry
      ? entry.instructions.map((step) => step.text)
      : [entry.text],
  );
}

/** Lines of the page's a half must lack before its list is called fuller. */
const MIN_MORE = 3;

/** The share of `text`'s words, its amount aside, that `words` has. */
function shareIn(text: string, words: ReadonlySet<string>): number {
  const own = lineWords(text).filter(
    (word) => !/^[\d/]+$/.test(word) && !UNITS.has(word),
  );
  if (own.length === 0) return 1;
  return own.filter((word) => words.has(word)).length / own.length;
}

/**
 * The page's own lists that hold what `recipe` has and clearly more: a page
 * whose data gives only the batter, and shows the fillings too. A line counts
 * as more only when most of its words are nowhere in the recipe's list, so
 * the same list in grams and in cups is not twice as long.
 */
export function fullerHalves(
  recipe: RecipeBody | undefined,
  page: ReturnType<typeof pageHalves>,
): (PageHalf & { more: number })[] {
  if (!recipe || recipe.partial) return [];
  return Object.values(page).flatMap((read) => {
    const mine = textsOf(recipe, read.half);
    const theirs = textsOf(read, read.half);
    if (mine.length === 0 || theirs.length <= mine.length) return [];
    const has = new Set(theirs.flatMap(lineWords));
    const kept = mine.filter((text) => shareIn(text, has) >= 0.8).length;
    if (kept < mine.length * 0.8) return [];
    const have = new Set(mine.flatMap(lineWords));
    const news = theirs.filter((text) => shareIn(text, have) < 0.6).length;
    return news >= MIN_MORE
      ? [{ ...read, more: theirs.length - mine.length }]
      : [];
  });
}
