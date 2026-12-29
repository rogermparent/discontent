/**
 * A recipe page's own ingredient and step groups (62n), read from its recipe
 * card's HTML — never invented. schema.org's `recipeIngredient` is a flat
 * list, so a page whose card shows "For the crust" and "For the filling"
 * publishes its JSON-LD without them, and an import that reads the JSON-LD
 * (no model) has no headings. The card keeps them:
 *
 * 1. **A known card plugin's lists**: WP Recipe Maker's
 *    `.wprm-recipe-ingredients-container` (its `.wprm-recipe-group-name`
 *    headings), Tasty Recipes' `.tasty-recipes-ingredients` (an `<h4>` or a
 *    bold paragraph before each `<ul>`), Mediavine Create's
 *    `.mv-create-ingredients`; and the same plugins' instructions.
 * 2. **A card's own lists** (`recipe-card`, `wpzoom-recipe-card`, an element
 *    typed schema.org/Recipe…): an element whose class says "ingredients",
 *    else the run after the card's "Ingredients" heading up to its
 *    "Instructions" heading — `<h3>`/`<h4>` + `<ul>` inside.
 * 3. **The page's microdata**: the smallest element holding every
 *    `itemprop="recipeIngredient"`.
 *
 * Inside the list a heading is an `<h1>`–`<h6>`, an element whose class
 * says it is a group's name, or a paragraph that is all bold; a line is an
 * `<li>` (or an `itemprop` line). The list's own title ("Ingredients",
 * "Instructions") is no group. A part counts only with a named group and
 * two groups with lines; else it is left out, and nothing at all is
 * `undefined`.
 *
 * Pure and Node-safe: no I/O and no model. The import keeps the groups it
 * read (`ImportedRecipe.sourceGroups`) for the form's "Add groups from the
 * source"; `fillGroups` reads them for a stored recipe.
 */
import type { Element, Root } from "hast";
import { fromHtml } from "hast-util-from-html";
import { attr, elements, textOf, type Parent } from "./hastQuery";
import type { Ingredient, InstructionEntry } from "../controller/types";
import {
  applySourceGroups,
  headingName,
  type SourceGroups,
  type SourceSection,
} from "./lineGroups";

export type CardPart = "ingredients" | "steps";
type Part = CardPart;

export interface CardGroups {
  /** "WP Recipe Maker", "Tasty Recipes", "the recipe card", "the page's recipe markup". */
  plugin: string;
  ingredients?: SourceSection[];
  steps?: SourceSection[];
  /**
   * The lists the card has, grouped or not: a card whose ingredient list
   * has no headings is a page that does not group them — no model is asked
   * to (`fillGroups`).
   */
  lists: CardPart[];
}

const token = (name: string) => new RegExp(`(^|\\s)${name}(\\s|$)`, "i");

/** Card plugins whose lists are named containers. */
const PLUGINS: readonly {
  plugin: string;
  ingredients: RegExp;
  steps: RegExp;
}[] = [
  {
    plugin: "WP Recipe Maker",
    ingredients: token("wprm-recipe-ingredients-container"),
    steps: token("wprm-recipe-instructions-container"),
  },
  {
    plugin: "Tasty Recipes",
    ingredients: token("tasty-recipes-ingredients"),
    steps: token("tasty-recipes-instructions"),
  },
  {
    plugin: "Mediavine Create",
    ingredients: token("mv-create-ingredients"),
    steps: token("mv-create-instructions"),
  },
];

/** A recipe card's outer element, by class or schema.org type. */
const CARD_CLASS =
  /(^|\s)(wprm-recipe-container|tasty-recipes|mv-create-card|mv-recipe-card|wpzoom-recipe-card|recipe-card|easyrecipe|cooked-recipe|zlrecipe-container)(\s|$)/i;

/** A list container's class in a card with no plugin we know by name. */
const LIST_CLASS: Record<Part, RegExp> = {
  ingredients:
    /(^|[\s_-])ingredients?(\s|$|[_-](list|container|section|body|wrap|wrapper)(\s|$))/i,
  steps:
    /(^|[\s_-])(instructions?|directions?|method|steps)(\s|$|[_-](list|container|section|body|wrap|wrapper)(\s|$))/i,
};

/** The list's own title, and the titles that end it. */
const TITLE: Record<Part, RegExp> = {
  ingredients: /^ingredients?\b/i,
  steps: /^(instructions?|directions?|method|preparation|steps|how to make)\b/i,
};
const LIST_TITLE =
  /^(ingredients?|instructions?|directions?|method|preparation|steps|how to make( it)?|equipment|notes?|nutrition)\s*:?$/i;
const STOP_TITLE =
  /^(ingredients?|instructions?|directions?|method|preparation|steps|how to make|equipment|notes?|nutrition|video|keyword|did you make)\b/i;

/** A group's name is short; a step in bold is not one. */
const MAX_HEADING_CHARS = 80;

/** A class that names a group's heading. */
const HEADING_CLASS =
  /(^|[\s_-])(group-name|group-title|group-header|section-title|section-heading|subheading|sub-heading|subtitle)(\s|$)/i;

export const HEADING_TAGS: ReadonlySet<string> = new Set([
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
]);
export const SKIP_TAGS: ReadonlySet<string> = new Set([
  "script",
  "style",
  "noscript",
  "template",
  "svg",
  "button",
  "input",
  "select",
  "textarea",
  "img",
  "picture",
  "video",
  "iframe",
  "form",
]);
/** Elements whose edges are a word break (a WPRM line is spans). */
const SPACED_TAGS = new Set(["span", "div", "p", "li", "br", "label", "td"]);
const BOLD_TAGS = new Set(["strong", "b"]);

/** The text under a node, with a break at each spaced element's edges. */
export function spacedText(node: Root | Element): string {
  let out = "";
  for (const child of node.children) {
    if (child.type === "text") out += child.value;
    else if (child.type === "element") {
      if (SKIP_TAGS.has(child.tagName)) continue;
      const inner = spacedText(child);
      out += SPACED_TAGS.has(child.tagName) ? ` ${inner} ` : inner;
    }
  }
  return out;
}

export function clean(text: string): string {
  return text.replace(/ /g, " ").replace(/\s+/g, " ").trim();
}

/** The text in bold under `element` (a `<strong>` and its kin). */
function boldText(element: Element): string {
  let out = "";
  for (const child of element.children) {
    if (child.type !== "element") continue;
    out += BOLD_TAGS.has(child.tagName)
      ? ` ${textOf(child)} `
      : ` ${boldText(child)} `;
  }
  return out;
}

/** All of `element`'s words are bold. */
export function allBold(element: Element): boolean {
  const all = clean(textOf(element));
  return !!all && clean(boldText(element)) === all;
}

function hasItemProp(element: Element, part: Part): boolean {
  const prop = attr(element, "itemProp") ?? "";
  return part === "ingredients"
    ? /(^|\s)(recipeIngredient|ingredients)(\s|$)/.test(prop)
    : /(^|\s)(recipeInstructions|step)(\s|$)/.test(prop);
}

/** A line: a list item, or a microdata element that is one (not a list's box). */
function isLine(element: Element, part: Part): boolean {
  return (
    element.tagName === "li" ||
    (hasItemProp(element, part) &&
      !elements(element, () => true).some(
        (inner) => inner.tagName === "li" || hasItemProp(inner, part),
      ))
  );
}

/** A group's heading inside a list (not the list's own title). */
function isHeading(element: Element): boolean {
  if (HEADING_TAGS.has(element.tagName)) return true;
  if (HEADING_CLASS.test(attr(element, "className") ?? "")) return true;
  if (!["p", "div", "span", "strong", "b"].includes(element.tagName)) {
    return false;
  }
  if (elements(element, (inner) => inner.tagName === "li").length > 0) {
    return false;
  }
  return allBold(element);
}

/** A line that is a group's name: "<li><strong>For the crust:</strong></li>". */
function isLineHeading(element: Element, text: string): boolean {
  return (
    allBold(element) &&
    text.length <= MAX_HEADING_CHARS &&
    (/:\s*$/.test(text) || /^for\s+(the|your)\b/i.test(text))
  );
}

/** The groups in `roots`, in document order. */
export function readSections(
  roots: readonly Element[],
  part: Part,
): SourceSection[] {
  const sections: SourceSection[] = [];
  let current: SourceSection | undefined;
  const start = (name: string) => {
    current = { name: headingName(name), lines: [] };
    sections.push(current);
  };
  const add = (line: string) => {
    if (!current) {
      current = { lines: [] };
      sections.push(current);
    }
    current.lines.push(line);
  };
  const visit = (element: Element) => {
    if (SKIP_TAGS.has(element.tagName)) return;
    if (isLine(element, part)) {
      const text = clean(spacedText(element));
      if (!text) return;
      if (isLineHeading(element, text)) start(text);
      else add(text);
      return;
    }
    if (isHeading(element)) {
      const text = clean(spacedText(element));
      if (text && text.length <= MAX_HEADING_CHARS && !LIST_TITLE.test(text)) {
        start(text);
      }
      return;
    }
    for (const child of element.children) {
      if (child.type === "element") visit(child);
    }
  };
  for (const root of roots) visit(root);
  return sections.filter((section) => section.lines.length > 0);
}

/** Groups worth giving: a named one, and two with lines. */
function worthIt(sections: SourceSection[]): SourceSection[] | undefined {
  return sections.length >= 2 && sections.some((section) => section.name)
    ? sections
    : undefined;
}

/** The outermost elements under `root` that pass `test` (none nested). */
function outermost(root: Parent, test: (element: Element) => boolean) {
  const found: Element[] = [];
  const visit = (node: Parent) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (test(child)) found.push(child);
      else visit(child);
    }
  };
  visit(root);
  return found;
}

function hasLines(element: Element, part: Part): boolean {
  return elements(element, (inner) => isLine(inner, part)).length >= 2;
}

/** A card's list by its class (not the card itself, nor the other list). */
function classList(card: Element, part: Part): Element | undefined {
  const other: Part = part === "ingredients" ? "steps" : "ingredients";
  return outermost(card, (element) =>
    LIST_CLASS[part].test(attr(element, "className") ?? ""),
  ).find(
    (element) =>
      hasLines(element, part) &&
      !elements(element, (inner) =>
        LIST_CLASS[other].test(attr(inner, "className") ?? ""),
      ).some((inner) => hasLines(inner, other)),
  );
}

/**
 * The run after the card's "Ingredients" (or "Instructions") heading: its
 * following siblings, up to the next heading of its rank or above, or one
 * that starts another list.
 */
function titledRun(card: Element, part: Part): Element[] | undefined {
  const parents = new Map<Element, Parent>();
  const stack: Parent[] = [card];
  let title: Element | undefined;
  while (stack.length > 0 && !title) {
    const node = stack.shift()!;
    for (const child of node.children) {
      if (child.type !== "element") continue;
      parents.set(child, node);
      const text = clean(textOf(child));
      if (
        (HEADING_TAGS.has(child.tagName) || allBold(child)) &&
        text.length <= 40 &&
        TITLE[part].test(text) &&
        elements(child, (inner) => inner.tagName === "li").length === 0
      ) {
        title = child;
        break;
      }
      stack.push(child);
    }
  }
  if (!title) return undefined;
  const parent = parents.get(title);
  if (!parent) return undefined;
  const rank = HEADING_TAGS.has(title.tagName)
    ? Number(title.tagName.slice(1))
    : 7;
  const siblings: Element[] = [];
  for (const child of parent.children) {
    if (child.type === "element") siblings.push(child);
  }
  const run: Element[] = [];
  for (const sibling of siblings.slice(siblings.indexOf(title) + 1)) {
    const text = clean(textOf(sibling));
    const own = HEADING_TAGS.has(sibling.tagName)
      ? Number(sibling.tagName.slice(1))
      : undefined;
    if (own !== undefined && own <= rank) break;
    if ((own !== undefined || allBold(sibling)) && STOP_TITLE.test(text)) {
      break;
    }
    run.push(sibling);
  }
  return run.length > 0 ? run : undefined;
}

/** The smallest element holding every microdata line of the part. */
function microdataRoot(tree: Root, part: Part): Element | undefined {
  const parents = new Map<Element, Element>();
  const lines: Element[] = [];
  const visit = (node: Parent) => {
    for (const child of node.children) {
      if (child.type !== "element") continue;
      if (node.type === "element") parents.set(child, node);
      if (hasItemProp(child, part)) lines.push(child);
      visit(child);
    }
  };
  visit(tree);
  if (lines.length < 2) return undefined;
  const chain = (element: Element) => {
    const out: Element[] = [];
    for (let at: Element | undefined = element; at; at = parents.get(at)) {
      out.push(at);
    }
    return out;
  };
  let common = chain(lines[0]);
  for (const line of lines.slice(1)) {
    const ancestors = new Set(chain(line));
    common = common.filter((element) => ancestors.has(element));
  }
  return common[0];
}

/** One place a page's recipe card or markup keeps a list. */
export interface ListPlace {
  part: CardPart;
  plugin: string;
  roots: Element[];
}

/** Every place the page's card or markup keeps a list, the surest first. */
export function* listPlaces(tree: Root): Generator<ListPlace> {
  for (const { plugin, ...lists } of PLUGINS) {
    for (const part of ["ingredients", "steps"] as const) {
      const [list] = outermost(tree, (element) =>
        lists[part].test(attr(element, "className") ?? ""),
      );
      if (list) yield { part, plugin, roots: [list] };
    }
  }
  const [card] = outermost(
    tree,
    (element) =>
      CARD_CLASS.test(attr(element, "className") ?? "") ||
      /^tasty-recipes-\d+$/.test(attr(element, "id") ?? "") ||
      /schema\.org\/Recipe\b/i.test(attr(element, "itemType") ?? ""),
  );
  if (card) {
    const plugin = "the recipe card";
    for (const part of ["ingredients", "steps"] as const) {
      const list = classList(card, part);
      if (list) yield { part, plugin, roots: [list] };
      const run = titledRun(card, part);
      if (run) yield { part, plugin, roots: run };
    }
  }
  for (const part of ["ingredients", "steps"] as const) {
    const root = microdataRoot(tree, part);
    if (root) yield { part, plugin: "the page's recipe markup", roots: [root] };
  }
}

/** The groups a page's recipe card gives its lines, or `undefined`. */
export function cardGroups(html: string): CardGroups | undefined {
  let tree: Root;
  try {
    tree = fromHtml(html);
  } catch {
    return undefined;
  }
  const out: CardGroups = { plugin: "", lists: [] };
  /* Named for the first list that gave groups, else the first list found. */
  let grouped = false;
  for (const { part, plugin, roots } of listPlaces(tree)) {
    if (out[part]) continue;
    const read = readSections(roots, part);
    const lines = read.reduce((sum, section) => sum + section.lines.length, 0);
    if (lines < 2) continue;
    if (!out.lists.includes(part)) out.lists.push(part);
    const sections = worthIt(read);
    if (sections) {
      out[part] = sections;
      if (!grouped) out.plugin = plugin;
      grouped = true;
    } else if (!out.plugin) {
      out.plugin = plugin;
    }
  }
  return out.lists.length > 0 ? out : undefined;
}

/**
 * An import's reading with its page card's groups kept beside it
 * (`sourceGroups`) — when laying them would group a list the reading has
 * flat; or, when the card lists its ingredients without groups, a
 * `sourceGroups` with none (the page groups nothing: the form offers no
 * model to look). Never applied here: the form offers them ("Add groups
 * from the source"), marked, and Save writes them. A page the reader
 * cannot walk, a batch (`recipes`) or a partial reading comes back as it
 * was.
 */
export function withSourceGroups<
  A extends {
    recipe?: {
      ingredients?: Ingredient[];
      instructions?: InstructionEntry[];
      partial?: boolean;
      sourceGroups?: SourceGroups;
    };
    recipes?: unknown;
  },
>(applied: A, html: string): A {
  const recipe = applied.recipe;
  if (applied.recipes || !recipe || recipe.partial) return applied;
  try {
    const card = cardGroups(html);
    if (!card) return applied;
    const groups: SourceGroups = {
      how: "card",
      by: card.plugin,
      ...(card.ingredients ? { ingredients: card.ingredients } : {}),
      ...(card.steps ? { steps: card.steps } : {}),
    };
    if (
      (card.ingredients || card.steps) &&
      applySourceGroups(recipe, groups).changed
    ) {
      return { ...applied, recipe: { ...recipe, sourceGroups: groups } };
    }
    /* The card lists its ingredients without groups: said with no groups
     * at all, so the form offers no model to find what the page has not. */
    if (card.lists.includes("ingredients") && !card.ingredients) {
      return {
        ...applied,
        recipe: { ...recipe, sourceGroups: { how: "card", by: card.plugin } },
      };
    }
    return applied;
  } catch {
    /* A page the reader cannot walk still imports. */
    return applied;
  }
}
