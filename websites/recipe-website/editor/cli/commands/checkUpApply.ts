/**
 * `recipes check-up-apply <check-up.json> [--apply] [--skip-guesses] [--only
 * yield,times,tags,video] [--slug s …]` (71b): store a reviewed list of what
 * recipes were missing — servings, times, tags — and of stored values that
 * read wrong, a recipe at a time, through the same write `recipes update`
 * makes. `scaling-apply`'s rules, for whole fields.
 *
 * The file is `{recipes: [{slug, changes: [{field, now, proposed, how}]}]}`:
 *
 * - `now: null` fills a gap: only while the field is still empty. Times go
 *   together: once a recipe has any of the three, none is filled.
 * - `now` with a value corrects it: only while the recipe still says that.
 *   For `tags` the difference is applied (what `proposed` adds and drops), to
 *   the tags as they are stored now.
 * - `field: "video"` with `proposed: null` takes a link to a site's own video
 *   file off and marks the recipe "the page has a video" (`pageVideo`).
 * - `how` says where a value came from ("stated", "worked", "guess",
 *   "correction", "hotlink"); `--skip-guesses` leaves the guesses out.
 *
 * A value that reads as proposed already is left alone, so a second run is a
 * no-op; one edited since the review is skipped and listed. Without
 * `--apply` it is a dry run: each patch is checked as `update --dry-run`
 * checks one and nothing is written. With it, one update (one commit) per
 * recipe that has something to change.
 */
import { readFile } from "node:fs/promises";
import { slugKey } from "@discontent/cms/util/slugKey";
import { UsageError } from "../../controller/curation/errors";
import type { CuratorBackend } from "../backend/types";
import {
  booleanOption,
  stringListOption,
  stringOption,
  type CommandDef,
} from "./types";

const TIMES = ["prepTime", "cookTime", "totalTime"] as const;
type TimeField = (typeof TIMES)[number];

/** `--only`'s words, and the fields each names. */
const PARTS = {
  yield: ["recipeYield"],
  times: TIMES,
  tags: ["tags"],
  video: ["video"],
} as const satisfies Record<string, readonly string[]>;
export type CheckUpPart = keyof typeof PARTS;

export type CheckUpChange = {
  /** Where the value came from; "guess" is what `--skip-guesses` skips. */
  how?: string;
} & (
  | { field: "recipeYield"; now: string | null; proposed: string }
  | { field: TimeField; now: number | null; proposed: number }
  | { field: "tags"; now: string[] | null; proposed: string[] }
  | { field: "video"; now: string; proposed: null }
);

export interface CheckUpFile {
  recipes: { slug: string; name?: string; changes: CheckUpChange[] }[];
}

export interface CheckUpApplyRecipe {
  slug: string;
  /** `changed`: written (or, in a dry run, would be); `unchanged`: nothing left to change. */
  outcome: "changed" | "unchanged" | "missing" | "failed";
  /** Each value stored (or, in a dry run, that would be), as words. */
  changes: string[];
  /** Values that already read as proposed. */
  already: number;
  skipped: { where: string; why: string }[];
  error?: string;
}

export interface CheckUpApplyResult {
  applied: boolean;
  recipes: CheckUpApplyRecipe[];
  totals: {
    recipes: number;
    changed: number;
    values: number;
    already: number;
    skipped: number;
    missing: number;
    failed: number;
  };
}

export interface CheckUpApplyOptions {
  apply?: boolean;
  slugs?: readonly string[];
  only?: readonly CheckUpPart[];
  skipGuesses?: boolean;
}

function fail(message: string): never {
  throw new UsageError(`check-up-apply: ${message}`);
}

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.trim() !== "";
const isMinutes = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0;
const isTags = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isText);

/** One change, checked for its field's shape, or the reason it isn't one. */
function changeOf(raw: unknown): CheckUpChange | string {
  const c = (raw ?? {}) as Record<string, unknown>;
  const now = c.now ?? null;
  const how = typeof c.how === "string" ? { how: c.how } : {};
  const checked = <T>(
    field: string,
    is: (value: unknown) => value is T,
    words: string,
  ) =>
    (now === null || is(now)) && is(c.proposed)
      ? ({ field, now, proposed: c.proposed, ...how } as CheckUpChange)
      : `\`${field}\` needs ${words} in \`proposed\`, and in \`now\` or null.`;
  if (c.field === "recipeYield") return checked("recipeYield", isText, "text");
  if (TIMES.includes(c.field as TimeField)) {
    return checked(c.field as string, isMinutes, "whole minutes");
  }
  if (c.field === "tags") return checked("tags", isTags, "a list of tags");
  if (c.field === "video") {
    return isText(now) && c.proposed === null
      ? { field: "video", now, proposed: null, ...how }
      : "`video` can only be taken off: its link in `now`, null in `proposed`.";
  }
  return "names no field this can change.";
}

/** The file, checked for the shape this reads; anything else is refused whole. */
export function parseCheckUp(raw: unknown): CheckUpFile {
  const recipes = (raw as { recipes?: unknown } | null)?.recipes;
  if (!Array.isArray(recipes)) fail("the file has no `recipes` list.");
  const seen = new Set<string>();
  return {
    recipes: recipes.map((entry, i) => {
      const { slug, name, changes } = (entry ?? {}) as Record<string, unknown>;
      if (!isText(slug)) fail(`recipe ${i + 1} has no slug.`);
      if (seen.has(slug)) fail(`"${slug}" is listed twice.`);
      seen.add(slug);
      if (!Array.isArray(changes)) fail(`"${slug}" has no \`changes\` list.`);
      const fields = new Set<string>();
      return {
        slug,
        ...(typeof name === "string" ? { name } : {}),
        changes: changes.map((each, j) => {
          const change = changeOf(each);
          if (typeof change === "string") {
            fail(`"${slug}" change ${j + 1}: ${change}`);
          }
          if (fields.has(change.field)) {
            fail(`"${slug}" changes \`${change.field}\` twice.`);
          }
          fields.add(change.field);
          return change;
        }),
      };
    }),
  };
}

const WORDS: Record<CheckUpChange["field"], string> = {
  recipeYield: "yield",
  prepTime: "prep time",
  cookTime: "cook time",
  totalTime: "total time",
  tags: "tags",
  video: "video",
};

/** A tag as it is stored: the review may name it by its label. */
const tagKey = (tag: string) => slugKey(tag.toLowerCase());

const plain = (value: unknown): string => {
  if (Array.isArray(value)) return value.join(", ") || "none";
  if (typeof value === "number") return value ? `${value} min` : "none";
  if (typeof value !== "string" || value.trim() === "") return "none";
  return value.replace(/<Multiplyable baseNumber="([^"]*)"\s*\/>/g, "$1");
};

type Step =
  | { kind: "set"; patch: Record<string, unknown>; words: string }
  | { kind: "already" }
  | { kind: "skip"; why: string };

const edited = (value: unknown): Step => ({
  kind: "skip",
  why: `edited since the review: now ${plain(value)}`,
});

/** What one change does to the recipe as it is stored now. */
function stepFor(recipe: Record<string, unknown>, change: CheckUpChange): Step {
  if (change.field === "tags") {
    const stored = isTags(recipe.tags) ? recipe.tags : [];
    const have = new Set(stored.map(tagKey));
    const was = (change.now ?? []).map(tagKey);
    const next = change.proposed.map(tagKey);
    const add = next.filter((tag) => !was.includes(tag));
    const drop = was.filter((tag) => !next.includes(tag));
    if (
      have.size > 0 &&
      add.every((tag) => have.has(tag)) &&
      !drop.some((tag) => have.has(tag))
    ) {
      return { kind: "already" };
    }
    if (change.now === null ? have.size > 0 : !was.every((t) => have.has(t))) {
      return edited(stored);
    }
    const tags = [
      ...stored.filter((tag) => !drop.includes(tagKey(tag))),
      ...add.filter((tag) => !have.has(tag)),
    ];
    return {
      kind: "set",
      patch: { tags },
      words: `${plain(stored)} → ${plain(tags)}`,
    };
  }
  if (change.field === "video") {
    const stored = recipe.video;
    if (!stored && recipe.pageVideo) return { kind: "already" };
    if (stored !== change.now) return edited(stored);
    return {
      kind: "set",
      patch: { videoUrl: null, pageVideo: true },
      words: "the link comes off, “the page has a video” goes on",
    };
  }
  const { field, proposed } = change;
  const stored = recipe[field];
  if (stored === proposed) return { kind: "already" };
  const empty = (value: unknown) =>
    typeof value === "string" ? value.trim() === "" : !value;
  if (change.now === null) {
    const taken =
      field === "recipeYield"
        ? !empty(stored)
        : TIMES.some((time) => !empty(recipe[time]));
    if (taken) {
      return field === "recipeYield"
        ? edited(stored)
        : { kind: "skip", why: "the recipe has times now" };
    }
  } else if (stored !== change.now) {
    return edited(stored);
  }
  return {
    kind: "set",
    patch: { [field]: proposed },
    words: `${plain(stored)} → ${plain(proposed)}`,
  };
}

export async function checkUpApply(
  backend: CuratorBackend,
  file: CheckUpFile,
  { apply = false, slugs, only, skipGuesses = false }: CheckUpApplyOptions = {},
): Promise<CheckUpApplyResult> {
  const named = slugs?.length ? new Set(slugs) : undefined;
  if (named) {
    const listed = new Set(file.recipes.map((recipe) => recipe.slug));
    const absent = [...named].filter((slug) => !listed.has(slug));
    if (absent.length) fail(`not in the file: ${absent.join(", ")}.`);
  }
  const fields = only?.length
    ? new Set<string>(only.flatMap((part) => [...PARTS[part]]))
    : undefined;
  const rows: CheckUpApplyRecipe[] = [];
  for (const entry of file.recipes) {
    if (named && !named.has(entry.slug)) continue;
    const changes = entry.changes.filter(
      (change) =>
        (!fields || fields.has(change.field)) &&
        !(skipGuesses && change.how === "guess"),
    );
    if (changes.length === 0) continue;
    const row: CheckUpApplyRecipe = {
      slug: entry.slug,
      outcome: "unchanged",
      changes: [],
      already: 0,
      skipped: [],
    };
    rows.push(row);
    let recipe: Record<string, unknown>;
    try {
      recipe = (await backend.getRecipe(entry.slug))
        .recipe as unknown as Record<string, unknown>;
    } catch (error) {
      row.outcome = "missing";
      row.error = error instanceof Error ? error.message : String(error);
      continue;
    }
    const patch: Record<string, unknown> = {};
    for (const change of changes) {
      const where = WORDS[change.field];
      const step = stepFor(recipe, change);
      if (step.kind === "already") row.already += 1;
      else if (step.kind === "skip") row.skipped.push({ where, why: step.why });
      else {
        Object.assign(patch, step.patch);
        row.changes.push(`${where}: ${step.words}`);
      }
    }
    if (row.changes.length === 0) continue;
    try {
      await backend.updateRecipe(entry.slug, patch, { dryRun: !apply });
      row.outcome = "changed";
    } catch (error) {
      row.outcome = "failed";
      row.error = error instanceof Error ? error.message : String(error);
    }
  }
  const sum = (pick: (row: CheckUpApplyRecipe) => number) =>
    rows.reduce((total, row) => total + pick(row), 0);
  const count = (outcome: CheckUpApplyRecipe["outcome"]) =>
    rows.filter((row) => row.outcome === outcome).length;
  return {
    applied: apply,
    recipes: rows,
    totals: {
      recipes: rows.length,
      changed: count("changed"),
      values: sum((row) =>
        row.outcome === "changed" ? row.changes.length : 0,
      ),
      already: sum((row) => row.already),
      skipped: sum((row) => row.skipped.length),
      missing: count("missing"),
      failed: count("failed"),
    },
  };
}

/** `--only yield,times` as parts; anything else is refused by name. */
function partsOf(value: string | undefined): CheckUpPart[] | undefined {
  if (value === undefined) return undefined;
  const parts = value
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const names = Object.keys(PARTS);
  const unknown = parts.filter((part) => !names.includes(part));
  if (parts.length === 0 || unknown.length > 0) {
    fail(`--only takes ${names.join(", ")}, not "${value}".`);
  }
  return parts as CheckUpPart[];
}

const count = (n: number, noun: string) => `${n} ${noun}${n === 1 ? "" : "s"}`;

export const checkUpApplyCommand: CommandDef<CheckUpApplyResult> = {
  name: "check-up-apply",
  usage:
    "recipes check-up-apply <check-up.json> [--apply] [--skip-guesses]\n" +
    "  [--only yield,times,tags,video] [--slug s …]\n" +
    "  Store a reviewed list of missing servings, times and tags, and of stored\n" +
    "  values that read wrong: {recipes: [{slug, changes: [{field, now, proposed,\n" +
    "  how}]}]}. `now: null` fills a field only while it is empty; a value is\n" +
    "  corrected only while the recipe still says `now`; the rest is skipped and\n" +
    "  listed. A raw video link is taken off and the recipe marked “the page has\n" +
    "  a video”. Without --apply, a dry run: each recipe's write is checked and\n" +
    "  nothing is stored. With --apply, one update (one commit) per recipe.\n" +
    "  --json: {applied, totals, recipes: [{slug, outcome, changes, already,\n" +
    "  skipped: [{where, why}], error?}]}.",
  options: {
    apply: { type: "boolean" },
    "skip-guesses": { type: "boolean" },
    only: { type: "string" },
    slug: { type: "string", multiple: true },
  },
  write: true,
  async run({ backend, positionals, options }) {
    const path = positionals[0];
    if (!path) throw new UsageError("check-up-apply needs the check-up file.");
    let raw: unknown;
    try {
      raw = JSON.parse(await readFile(path, "utf8"));
    } catch (error) {
      throw new UsageError(
        `check-up-apply: can't read ${path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return checkUpApply(backend, parseCheckUp(raw), {
      apply: booleanOption(options, "apply"),
      skipGuesses: booleanOption(options, "skip-guesses"),
      only: partsOf(stringOption(options, "only")),
      slugs: stringListOption(options, "slug"),
    });
  },
  format(result) {
    const t = result.totals;
    const what = `${count(t.values, "value")} in ${count(t.changed, "recipe")}`;
    const lines: string[] = [];
    for (const row of result.recipes) {
      if (row.outcome === "missing" || row.outcome === "failed") {
        lines.push(`${row.slug}: ${row.outcome}: ${row.error}`);
        continue;
      }
      for (const change of row.changes) lines.push(`${row.slug}: ${change}`);
      for (const { where, why } of row.skipped) {
        lines.push(`${row.slug}: skipped ${where}: ${why}`);
      }
    }
    /* Last, so a long list ends on what it comes to. */
    lines.push(
      "",
      result.applied
        ? `Stored ${what}.`
        : `Dry run: ${what} would change. Nothing was stored; add --apply to store them.`,
      `  already as proposed ${t.already}, skipped ${t.skipped}, missing recipes ${t.missing}, failed ${t.failed}`,
    );
    return lines.join("\n");
  },
  exitCode(result) {
    return result.totals.failed > 0 ? 1 : 0;
  },
};

export default checkUpApplyCommand;
