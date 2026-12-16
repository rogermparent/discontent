/**
 * `recipes retag <slug…> | --all [--only t,…] [--apply [--remove]]` (65b,
 * a05: "OK to make a mistake and re-parse later"): read a recipe's
 * code-read tags again from its current name, lines and times
 * (`retagRecipe`) — `vegetarian` with a line's vegetarian choice or a
 * meatless option counted, `quick` by its own time, an ingredient tag no
 * line shows — and print the diff.
 *
 * Without `--apply` nothing is written: the diff is the proposal. `--apply`
 * writes the adds, one update (one commit) per recipe; a doubt (a tag the
 * recipe reads against) is only listed, and taken off only with `--remove`
 * as well, since a tag keeps no record of who added it.
 */
import { UsageError } from "../../controller/curation/errors";
import {
  RETAG_TAGS,
  retaggedTags,
  retagRecipe,
  type RetagChange,
} from "../../controller/agent/retag";
import type { CuratorBackend } from "../backend/types";
import {
  booleanOption,
  stringListOption,
  stringOption,
  type CommandDef,
} from "./types";

export interface RetagRow {
  slug: string;
  name?: string;
  add: RetagChange[];
  doubts: RetagChange[];
  /** `changed`: written (or in a dry run, would be); `unchanged`: nothing to write. */
  outcome: "changed" | "unchanged" | "missing" | "failed";
  /** The tags it carries after the write (or would). */
  tags?: string[];
  error?: string;
}

export interface RetagResult {
  applied: boolean;
  removed: boolean;
  scanned: number;
  /** Only recipes with something to say: an add, a doubt, or a failure. */
  recipes: RetagRow[];
}

/**
 * 65b review: the tags this content knows — a term record's, or one a
 * recipe or group carries (`knownTags`' rule) — so an add is never coined.
 */
async function knownTagSet(backend: CuratorBackend): Promise<Set<string>> {
  const known = new Set<string>();
  for (let offset = 0; ; offset += 500) {
    const page = await backend.listTerms({ limit: 500, offset });
    for (const term of page.terms) {
      if (term.record || term.count > 0) known.add(term.slug);
    }
    if (!page.more || page.terms.length === 0) break;
  }
  return known;
}

async function allSlugs(backend: CuratorBackend): Promise<string[]> {
  const slugs: string[] = [];
  for (let offset = 0; ; offset += 200) {
    const page = await backend.listRecipes({ limit: 200, offset });
    slugs.push(...page.recipes.map((row) => row.slug));
    if (!page.more || page.recipes.length === 0) break;
  }
  return slugs;
}

export async function retag(
  backend: CuratorBackend,
  slugs: readonly string[],
  {
    apply = false,
    remove = false,
    only,
  }: { apply?: boolean; remove?: boolean; only?: readonly string[] } = {},
): Promise<RetagResult> {
  const rows: RetagRow[] = [];
  const known = await knownTagSet(backend);
  for (const slug of slugs) {
    let recipe;
    try {
      ({ recipe } = await backend.getRecipe(slug));
    } catch (error) {
      rows.push({
        slug,
        add: [],
        doubts: [],
        outcome: "missing",
        error: error instanceof Error ? error.message : String(error),
      });
      continue;
    }
    const diff = retagRecipe(recipe, { ...(only ? { only } : {}), known });
    if (diff.add.length === 0 && diff.doubts.length === 0) continue;
    const tags = retaggedTags(recipe.tags ?? [], diff, { remove });
    const before = recipe.tags ?? [];
    const changes =
      tags.length !== before.length ||
      tags.some((tag, index) => tag !== before[index]);
    const row: RetagRow = {
      slug,
      name: recipe.name,
      ...diff,
      outcome: changes ? "changed" : "unchanged",
      tags,
    };
    rows.push(row);
    if (!changes || !apply) continue;
    try {
      await backend.updateRecipe(slug, { tags });
    } catch (error) {
      row.outcome = "failed";
      row.error = error instanceof Error ? error.message : String(error);
    }
  }
  return {
    applied: apply,
    removed: remove,
    scanned: slugs.length,
    recipes: rows,
  };
}

export const retagCommand: CommandDef<RetagResult> = {
  name: "retag",
  usage:
    "recipes retag <slug…> | --all [--only vegetarian,quick,…] [--apply [--remove]]\n" +
    "  Read a recipe's code-read tags again from its current name, lines and times:\n" +
    "  vegetarian (a savory dish with no meat or fish, a line's vegetarian choice —\n" +
    '  "chicken or vegetable broth", "bacon (optional)" — and a meatless option of a\n' +
    "  set of alternatives counted), quick (its own time 30 minutes or less), and an\n" +
    "  ingredient tag (chicken, seafood, beans…) no line shows. Adds are proposed;\n" +
    "  a doubt is a tag the recipe reads against. Without --apply nothing is written.\n" +
    "  --apply writes the adds (one commit per recipe); --remove also takes the\n" +
    "  doubts off. Never touches course, cuisine or any other tag. --json:\n" +
    "  {applied, removed, scanned, recipes: [{slug, name, add: [{tag, why}],\n" +
    "  doubts: [{tag, why}], outcome, tags, error?}]}.",
  options: {
    all: { type: "boolean" },
    only: { type: "string" },
    apply: { type: "boolean" },
    remove: { type: "boolean" },
    slug: { type: "string", multiple: true },
  },
  write: true,
  async run({ backend, positionals, options }) {
    const named = [...positionals, ...stringListOption(options, "slug")];
    const all = booleanOption(options, "all");
    if (all && named.length > 0) {
      throw new UsageError("retag takes slugs or --all, not both.");
    }
    if (!all && named.length === 0) {
      throw new UsageError("retag needs a recipe's slug, or --all.");
    }
    const remove = booleanOption(options, "remove");
    const apply = booleanOption(options, "apply");
    if (remove && !apply) {
      throw new UsageError("--remove goes with --apply.");
    }
    const onlyText = stringOption(options, "only");
    const only = onlyText
      ?.split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
    const unknown = (only ?? []).filter((tag) => !RETAG_TAGS.includes(tag));
    if (unknown.length > 0) {
      throw new UsageError(
        `retag reads only ${RETAG_TAGS.join(", ")} — not ${unknown.join(", ")}.`,
      );
    }
    return retag(backend, all ? await allSlugs(backend) : named, {
      apply,
      remove,
      ...(only?.length ? { only } : {}),
    });
  },
  format(result) {
    const changed = result.recipes.filter((row) => row.outcome === "changed");
    const lines = [
      `${result.recipes.length} of ${result.scanned} recipes read differently.`,
    ];
    for (const row of result.recipes) {
      lines.push(`${row.slug}${row.name ? ` (${row.name})` : ""}`);
      for (const change of row.add)
        lines.push(`  + ${change.tag}: ${change.why}`);
      for (const change of row.doubts) {
        lines.push(
          `  ${result.removed ? "-" : "?"} ${change.tag}: ${change.why}`,
        );
      }
      if (row.error) lines.push(`  ${row.outcome}: ${row.error}`);
    }
    const doubts = result.recipes.reduce(
      (total, row) => total + row.doubts.length,
      0,
    );
    lines.push(
      result.applied
        ? `Wrote ${changed.length} recipe${changed.length === 1 ? "" : "s"}${result.removed ? ", doubts taken off" : doubts > 0 ? `; the ${doubts} doubt${doubts === 1 ? "" : "s"} (?) were left: --remove takes them off` : ""}.`
        : `Nothing was written. --apply writes the adds (+); --apply --remove takes the doubts (?) off too.`,
    );
    return lines.join("\n");
  },
};
