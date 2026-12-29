/**
 * A recipe as a message someone can read in any app: plain words, at the
 * amounts on the sender's screen. Nothing in it points at the editor: a link
 * is its words, and an address only this network can open is left out.
 *
 * Pure, and safe in the browser.
 */
import type {
  Ingredient,
  InstructionEntry,
  RecipeSource,
} from "../controller/types";
import { onlyOnThisNetwork } from "../config/siteAddress";
import { markOunces } from "./barUnits";
import { formatDurationLong } from "./formatDuration";
import { formatScale } from "./scale";
import { scaledAmount, type AmountView } from "./scaledAmount";
import { siteLabel } from "./siteNames";
import { stepPlainText } from "./stepPlainText";

export interface TextRecipe {
  name: string;
  /** The recipe's own description, markdown. */
  description?: string;
  /** As stored; a drink's is its count already worked out. */
  recipeYield?: string;
  times: { prepTime?: number; cookTime?: number; totalTime?: number };
  /** The lines and steps shown: the picked options, fill-ins and all. */
  ingredients: readonly Ingredient[];
  instructions: readonly InstructionEntry[];
  notes: readonly string[];
  source?: RecipeSource;
}

const AMOUNT =
  /<Multiplyable\s+baseNumber="([^"]*)"(?:\s+unit="(\w+)")?\s*\/>/gi;

function publicUrl(text: string): string | undefined {
  try {
    const url = new URL(text);
    return /^https?:$/.test(url.protocol) && !onlyOnThisNetwork(url)
      ? url.href
      : undefined;
  } catch {
    return undefined;
  }
}

/** Markdown as plain lines, its amounts as the reader sees them. */
export function plain(markdown: string | undefined, view: AmountView): string {
  return markOunces(markdown ?? "")
    .replace(AMOUNT, (_match, base: string, unit?: string) =>
      scaledAmount(base, unit, view),
    )
    .split(/\n+/)
    .map((line) =>
      stepPlainText(line).replace(/https?:\/\/[^\s)]+/g, (url) =>
        publicUrl(url) ? url : "",
      ),
    )
    .map((line) => line.replace(/ {2,}/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/** Some old imports begin with their source's address, said last here. */
export const IMPORTED_FROM =
  /^(?:(?:Imported from:? )?https?:\/\/\S+[ \n]*|Imported from:?(?:\n|$))/i;

/** "Makes 48 cookies", "Serves 8"; as it stands where it says so itself. */
export function yieldText(
  recipeYield: string | undefined,
  view: AmountView,
): string {
  const text = plain(recipeYield, view);
  if (!text) return "";
  const said = /^\d+$/.test(text)
    ? `Serves ${text}`
    : /^(?:makes|serves|yields?|about \d+ servings)\b/i.test(text)
      ? text
      : `Makes ${text}`;
  /* A yield with no number to scale is the recipe's as written. */
  const fixed = view.multiplier && !/<Multiplyable/i.test(recipeYield ?? "");
  return fixed ? `${said} at 1×` : said;
}

export function recipeAsText(
  recipe: TextRecipe,
  view: AmountView,
  /** What a drink makes, already counted: "4 drinks". */
  drinks?: string,
): string {
  const { times, source } = recipe;
  const blocks: string[] = [
    [recipe.name, plain(recipe.description, view).replace(IMPORTED_FROM, "")]
      .filter(Boolean)
      .join("\n\n"),
  ];

  const time = (label: string, minutes?: number) =>
    minutes ? `${label} ${formatDurationLong(minutes)}` : "";
  blocks.push(
    [
      drinks ? `Makes ${drinks}` : yieldText(recipe.recipeYield, view),
      [
        time("Prep", times.prepTime),
        time("Cook", times.cookTime),
        /* Prep alone, or cook alone, is the total. */
        times.totalTime === times.prepTime || times.totalTime === times.cookTime
          ? ""
          : time("Total", times.totalTime),
      ]
        .filter(Boolean)
        .join(" · "),
      view.multiplier
        ? `Amounts are for ${formatScale(view.multiplier)} the recipe. Times are the recipe's own.`
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );

  const lines = recipe.ingredients.flatMap(({ ingredient, type }) => {
    const text = plain(ingredient, view).replace(/\n/g, " ");
    if (!text) return [];
    return type === "heading"
      ? [`\n${text.replace(/:$/, "")}:`]
      : [`- ${text}`];
  });
  if (lines.length > 0) {
    blocks.push(`INGREDIENTS\n${lines.join("\n").trim()}`);
  }

  let number = 0;
  const step = ({ name, text }: { name?: string; text?: string }) => {
    const words = [name ? `${plain(name, view)}:` : "", plain(text, view)]
      .filter(Boolean)
      .join(" ");
    return words ? [`${++number}. ${words}`] : [];
  };
  const steps = recipe.instructions.flatMap((entry) =>
    "instructions" in entry
      ? [
          ...(entry.name
            ? [`\n${plain(entry.name, view).replace(/:$/, "")}:`]
            : []),
          ...(entry.instructions ?? []).flatMap(step),
        ]
      : step(entry),
  );
  if (steps.length > 0) blocks.push(`STEPS\n${steps.join("\n").trim()}`);

  const notes = recipe.notes.flatMap((note) => {
    const text = plain(note, view);
    return text ? [`- ${text}`] : [];
  });
  if (notes.length > 0) blocks.push(`NOTES\n${notes.join("\n")}`);

  const from = source?.url ? publicUrl(source.url) : undefined;
  if (from) {
    const label = source!.name || siteLabel(from);
    blocks.push(label ? `From ${label}: ${from}` : `From ${from}`);
  }
  return blocks.filter(Boolean).join("\n\n");
}
