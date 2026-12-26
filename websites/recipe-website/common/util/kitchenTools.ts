/**
 * The kitchen tools search knows by name (`tool:`): what each is called, and
 * how a query's plain words name one ("slow cooker", "no mixer").
 *
 * Small and browser-safe: the query language reads it on every keystroke.
 * Reading a *recipe* for the tools it uses is `recipeTools.ts`, which runs
 * when the index is built and never in a browser.
 */
import { fold } from "./fold";

export interface KitchenTool {
  id: string;
  /** As the Narrow column and a suggestion show it. */
  label: string;
  /**
   * What people call it, folded, with spaces for hyphens. A plural `s` is
   * read too.
   */
  names: readonly string[];
  /** The kind it is one of: a stand mixer is a mixer. */
  of?: string;
  /**
   * Too common, or too loose a word, for the bare name to mean the tool:
   * "grill" is most often heading for "Grilled Corn", and nearly everything
   * uses an oven. Still read after "no" and in "on the grill".
   */
  loose?: true;
  /** Not worth a row of its own in the Narrow column. */
  unlisted?: true;
}

export const KITCHEN_TOOLS: readonly KitchenTool[] = [
  {
    id: "slow-cooker",
    label: "Slow cooker",
    names: ["slow cooker", "crock pot", "crockpot", "slowcooker"],
  },
  {
    id: "pressure-cooker",
    label: "Pressure cooker",
    names: ["pressure cooker", "instant pot", "instapot", "instantpot"],
  },
  {
    id: "air-fryer",
    label: "Air fryer",
    names: ["air fryer", "airfryer"],
  },
  {
    id: "mixer",
    label: "Mixer",
    names: ["mixer", "electric mixer", "electric beater", "beaters"],
  },
  {
    id: "stand-mixer",
    label: "Stand mixer",
    names: ["stand mixer", "standing mixer", "kitchenaid", "kitchen aid"],
    of: "mixer",
    unlisted: true,
  },
  {
    id: "hand-mixer",
    label: "Hand mixer",
    names: ["hand mixer", "handheld mixer", "hand held mixer", "hand beater"],
    of: "mixer",
    unlisted: true,
  },
  {
    id: "food-processor",
    label: "Food processor",
    names: ["food processor"],
  },
  { id: "blender", label: "Blender", names: ["blender"] },
  {
    id: "immersion-blender",
    label: "Immersion blender",
    names: [
      "immersion blender",
      "stick blender",
      "hand blender",
      "handheld blender",
    ],
    of: "blender",
    unlisted: true,
  },
  { id: "dutch-oven", label: "Dutch oven", names: ["dutch oven"] },
  {
    id: "cast-iron",
    label: "Cast iron",
    names: ["cast iron", "cast iron skillet", "cast iron pan"],
  },
  { id: "wok", label: "Wok", names: ["wok"] },
  {
    id: "grill",
    label: "Grill",
    names: ["grill", "barbecue grill"],
    loose: true,
  },
  { id: "smoker", label: "Smoker", names: ["smoker"], loose: true },
  {
    id: "ice-cream-maker",
    label: "Ice cream maker",
    names: ["ice cream maker", "ice cream machine", "ice cream churn"],
  },
  {
    id: "waffle-iron",
    label: "Waffle iron",
    names: ["waffle iron", "waffle maker"],
  },
  {
    id: "bread-machine",
    label: "Bread machine",
    names: ["bread machine", "bread maker"],
  },
  {
    id: "rice-cooker",
    label: "Rice cooker",
    names: ["rice cooker", "rice maker"],
  },
  {
    id: "pasta-machine",
    label: "Pasta machine",
    names: ["pasta machine", "pasta maker", "pasta roller"],
  },
  {
    id: "sous-vide",
    label: "Sous vide",
    names: ["sous vide", "immersion circulator"],
  },
  {
    id: "kitchen-torch",
    label: "Kitchen torch",
    names: ["kitchen torch", "blow torch", "blowtorch", "culinary torch"],
  },
  {
    id: "microwave",
    label: "Microwave",
    names: ["microwave", "microwave oven"],
    unlisted: true,
  },
  {
    id: "oven",
    label: "Oven",
    names: ["oven", "toaster oven"],
    loose: true,
    unlisted: true,
  },
];

const BY_ID = new Map(KITCHEN_TOOLS.map((tool) => [tool.id, tool]));

export function kitchenTool(id: string): KitchenTool | undefined {
  return BY_ID.get(id);
}

/** Folded, hyphens as spaces, one space between words. */
export function toolWords(text: string): string {
  return fold(text)
    .replace(/[-\u2010-\u2015]/g, " ")
    .replace(/['\u2019]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const BY_NAME = new Map(
  KITCHEN_TOOLS.flatMap((tool) =>
    [toolWords(tool.id), ...tool.names].flatMap((name) => [
      [name, tool] as const,
      [`${name}s`, tool] as const,
    ]),
  ),
);

/** A list of tools: "mixer or blender", "mixer, blender or oven". */
const BETWEEN = /\s*,\s*(?:or |nor )?| (?:or|nor) /;

const idsByValue = new Map<string, readonly string[]>();

/**
 * The tools a `tool:` value names, any of which will do: one by any of its
 * names, several joined with "or", or — while it is being typed — every tool
 * a name of which has a word starting so (`tool:slow`, `tool:proc`).
 */
export function toolIds(value: string): readonly string[] {
  let ids = idsByValue.get(value);
  if (!ids) {
    ids = toolWords(value).split(BETWEEN).filter(Boolean).flatMap(idsOfName);
    /* Every half-typed value ends up here: keep it from growing for good. */
    if (idsByValue.size > 500) idsByValue.clear();
    idsByValue.set(value, ids);
  }
  return ids;
}

function idsOfName(name: string): string[] {
  const exact = BY_NAME.get(name);
  if (exact) return [exact.id];
  return KITCHEN_TOOLS.filter((tool) =>
    tool.names.some((each) => ` ${each}`.includes(` ${name}`)),
  ).map((tool) => tool.id);
}

/** What the index keeps of a tool a recipe can do without ("or by hand"). */
export const OPTIONAL_MARK = "?";

/**
 * Whether a recipe's `tools` (`recipeTools.ts`) answer `value`: it uses one
 * of them, or with `needed`, can't be made without. "No mixer" asks the
 * second, so "with a mixer or by hand" is found by both.
 */
export function usesTool(
  tools: readonly string[] | undefined,
  value: string,
  needed = false,
): boolean {
  if (!tools?.length) return false;
  return toolIds(value).some(
    (id) =>
      tools.includes(id) || (!needed && tools.includes(id + OPTIONAL_MARK)),
  );
}

/* ------------------------------------------------------------------ */
/* Tools in a search's plain words                                     */
/* ------------------------------------------------------------------ */

const TOOL = `(?:${[...BY_NAME.keys()]
  .sort((a, b) => b.length - a.length)
  .join("|")})`;

const PHRASE = new RegExp(
  "^(?:(?:and|but) )?" +
    /* "in the", "with a": what "on the grill" needs to be a tool. */
    "((?:with|in|on|using|that|which) )*" +
    "((?:no|without|not (?:in|on|using|needing)|" +
    "(?:dont|doesnt|do not|does not) (?:need|use|require)) )?" +
    "(?:(?:using|needing) )?" +
    "((?:a|an|the|my|any) )?" +
    `(${TOOL}(?:(?:, ?(?:or |nor )?| or | nor )(?:(?:a|an|the|my|any) )?${TOOL})*)` +
    "(?: recipes?)?[,.;!?]?(?= |$)",
);

export interface ToolPhrase {
  /** How many characters of the text it takes. */
  length: number;
  /** `tool:`'s value: the tools' names, joined with "or". */
  value: string;
  negated: boolean;
}

/**
 * The tool phrase `text` (as `toolWords` writes it) starts with, if any:
 * "slow cooker", "in the instant pot", "no mixer or blender", "without a
 * food processor".
 */
export function toolPhraseAt(text: string): ToolPhrase | undefined {
  const match = PHRASE.exec(text);
  if (!match) return undefined;
  const [whole, lead, no, article, list] = match;
  const names = list
    .split(BETWEEN)
    .map((name) => name.replace(/^(?:a|an|the|my|any) /, ""));
  if (!no && !(lead && article)) {
    if (names.some((name) => BY_NAME.get(name)?.loose)) return undefined;
  }
  return {
    length: whole.length,
    value: names.join(" or "),
    negated: no !== undefined,
  };
}

/** Whether a bare word is a tool's whole name, and only that (`-blender`). */
export function isToolName(word: string): boolean {
  const tool = BY_NAME.get(toolWords(word));
  return tool !== undefined && !tool.loose;
}
