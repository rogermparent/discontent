/**
 * `recipes linked --scan [--slug s …] [--limit n] [--dry-run] [--llm …]`
 * (50e): the recipes already here, each one's stored source page read again
 * — on its site's queue, politely — for the recipes it links to; those
 * imported (or linked to, when they are here already) and the lines that
 * make them rewritten, one commit per recipe. `--dry-run` reads the pages
 * and writes nothing: the output is the review — per recipe, what each
 * link is, which lines would change from what to what, and what was left
 * alone and why.
 *
 * Also home of the `linked` report's text, shared with `import`.
 */
import { UsageError } from "../../controller/curation/errors";
import {
  LINKED_MODES,
  type LinkedMode,
} from "../../controller/curation/linkedMode";
import type {
  LinkedReport,
  LinkedScanResult,
} from "../../controller/curation/linkedImport";
import type { ImportListResult, InspectListResult } from "../backend/types";
import { formatWarnings } from "../output";
import { importListCommand, parsePicks } from "./importList";
import {
  LLM_OPTION,
  LLM_USAGE,
  MODEL_OPTION,
  MODEL_USAGE,
  VERBOSE_OPTION,
  booleanOption,
  llmOption,
  modelOption,
  numberOption,
  stringListOption,
  stringOption,
  type CommandDef,
  type CommandRunContext,
} from "./types";

/** `--linked auto|off` (50e). */
export function linkedOption(
  options: CommandRunContext["options"],
): LinkedMode | undefined {
  const value = stringOption(options, "linked");
  if (value === undefined) return undefined;
  if (!(LINKED_MODES as readonly string[]).includes(value)) {
    throw new UsageError(
      `--linked takes ${LINKED_MODES.join(" or ")} — not "${value}".`,
    );
  }
  return value as LinkedMode;
}

const WHERE: Record<string, string> = {
  ingredient: "on an ingredient line",
  step: "in a step",
  note: "in the card's notes",
  body: "in the post",
};

/**
 * A `linked` report as lines: each linked recipe (what it is, where the
 * page links it), each rewritten line (from → to, 1-based), the notes
 * added, and the links left alone with why. `dryRun` words it as "would".
 */
export function formatLinked(
  report: LinkedReport | undefined,
  dryRun: boolean,
  indent = "",
): string[] {
  if (!report) return [];
  const out: string[] = [];
  const pad = `${indent}  `;
  for (const item of report.recipes) {
    const what =
      item.status === "existing"
        ? `here already as ${item.slug}`
        : item.status === "imported"
          ? `imported as ${item.slug}`
          : item.status === "would-import"
            ? `would import as ${item.slug}`
            : item.status === "not-a-recipe"
              ? `not a recipe — ${item.reason}`
              : `failed — ${item.reason ?? item.error?.message ?? "unknown"}`;
    out.push(
      `${indent}linked: ${item.name ? `${item.name}, ` : ""}${what}`,
      `${pad}${item.url} — "${item.text}" ${WHERE[item.where] ?? ""}`.trimEnd(),
    );
    if (item.note) {
      /* e06: saved under a suffix; how to change it. */
      out.push(
        `${pad}note: ${item.note}`,
        dryRun
          ? `${pad}to choose its slug: import ${item.url} on its own first with --slug — this import then links that one`
          : `${pad}to change it: its edit page's Slug, or recipes update ${item.slug} with {"slug": …} — then change the line that links /recipe/${item.slug}`,
      );
    }
    if (item.tags?.length) out.push(`${pad}tags: ${item.tags.join(", ")}`);
    if (item.already && item.lines?.length) {
      out.push(
        `${pad}line${item.lines.length === 1 ? "" : "s"} ${item.lines.map((line) => line + 1).join(", ")} ${item.lines.length === 1 ? "links" : "link"} it already`,
      );
    }
  }
  for (const change of report.lines) {
    out.push(
      `${indent}line ${change.line + 1}${dryRun ? " would read" : ":"} "${change.from}" → "${change.to}"`,
      `${pad}${change.how === "link" ? "the page links it there" : `names what ${change.name} makes`}${change.expands ? "; the shopping list opens it into its lines" : "; kept as written on the shopping list (a choice)"}`,
    );
  }
  for (const note of report.notes ?? []) {
    out.push(`${indent}note${dryRun ? " (would add)" : " added"}: ${note}`);
  }
  for (const skip of report.skipped ?? []) {
    out.push(
      `${indent}left alone: ${skip.url} "${skip.text}" — ${skip.reason}`,
    );
  }
  return out;
}

/**
 * 62a: `recipes linked <url>` lists a recipe page's linked recipes
 * (`inspect-list` with `linked`); with `--pick`/`--all` it imports them as
 * one batch (`import-list` with `linked`). `--scan` is 50e's.
 */
type LinkedCommandResult =
  LinkedScanResult | (InspectListResult & { linked: true }) | ImportListResult;

/** The listing's and the batch's text: `import-list`'s, with the lines. */
function formatLinkedList(
  result: InspectListResult | ImportListResult,
): string {
  if ("items" in result) {
    const width = String(result.items.length).length;
    return [
      `${result.title ?? result.url} — links ${result.items.length} recipe${result.items.length === 1 ? "" : "s"}`,
      result.reason ? `none: ${result.reason}` : undefined,
      ...result.items.flatMap((item) => [
        `  ${String(item.n).padStart(width)}. ${item.name}  ${item.url}${item.existing ? `  [here already: ${item.existing}]` : ""}`,
        item.line
          ? `      on "${item.line}"`
          : item.where
            ? `      ${WHERE[item.where] ?? ""}`.trimEnd()
            : undefined,
      ]),
      ...(result.skipped ?? []).map(
        (skip) => `left alone: ${skip.url} "${skip.text}" — ${skip.reason}`,
      ),
      result.items.length
        ? `import: recipes linked ${result.url} --pick 1,2 (or --all)`
        : undefined,
      ...formatWarnings(result.warnings),
    ]
      .filter((line): line is string => line !== undefined)
      .join("\n");
  }
  return [
    importListCommand.format(result),
    ...formatLinked(result.linked, result.dryRun === true),
  ].join("\n");
}

export const linkedCommand: CommandDef<LinkedCommandResult> = {
  name: "linked",
  usage: `recipes linked (--scan [--slug s …] [--limit n] [--dry-run] | <url> [--pick 1,3|<url>,… | --all] [--limit 1-6] [--dry-run] [--write-parent] ${MODEL_USAGE}) ${LLM_USAGE} [--verbose]`,
  options: {
    scan: { type: "boolean" },
    slug: { type: "string", multiple: true },
    limit: { type: "string" },
    "dry-run": { type: "boolean" },
    pick: { type: "string" },
    all: { type: "boolean" },
    "write-parent": { type: "boolean" },
    ...LLM_OPTION,
    ...MODEL_OPTION,
    ...VERBOSE_OPTION,
  },
  write: true,
  async run({ backend, options, positionals }) {
    if (!booleanOption(options, "scan")) {
      const url = positionals[0];
      if (!url || positionals.length > 1) {
        throw new UsageError(
          "linked takes a recipe page's URL (recipes linked <url> [--pick 1,3 | --all]) or --scan.",
        );
      }
      if (stringListOption(options, "slug").length > 0) {
        throw new UsageError("--slug is --scan's: name the page by its URL.");
      }
      const pickFlag = stringOption(options, "pick");
      const all = booleanOption(options, "all");
      if (pickFlag && all) {
        throw new UsageError("Pass --pick or --all, not both.");
      }
      const limitFlag = stringOption(options, "limit");
      const limit = numberOption(options, "limit");
      if (limitFlag !== undefined && (!Number.isInteger(limit) || limit! < 1)) {
        throw new UsageError("--limit takes a positive whole number.");
      }
      const writeParent = booleanOption(options, "write-parent");
      if (!pickFlag && !all) {
        if (
          limitFlag !== undefined ||
          booleanOption(options, "dry-run") ||
          writeParent
        ) {
          throw new UsageError(
            "--limit, --dry-run and --write-parent are an import's: pass --pick or --all too.",
          );
        }
        const listed = await backend.inspectList(url, undefined, {
          linked: true,
        });
        return { ...listed, linked: true as const };
      }
      const llm = llmOption(options);
      const model = modelOption(options);
      return backend.importList(url, {
        linked: true,
        ...(pickFlag ? { pick: parsePicks(pickFlag) } : { all: true }),
        ...(limit !== undefined ? { limit } : {}),
        ...(booleanOption(options, "dry-run") ? { dryRun: true } : {}),
        /* Da4: the page's recipe here already — its lines linked, opt-in. */
        ...(writeParent ? { writeParent: true } : {}),
        ...(llm ? { llm } : {}),
        ...(model ? { model } : {}),
      });
    }
    if (
      stringOption(options, "pick") ||
      booleanOption(options, "all") ||
      booleanOption(options, "write-parent") ||
      modelOption(options)
    ) {
      throw new UsageError(
        "--pick, --all, --write-parent and --model are a page's: recipes linked <url> --pick 1,3.",
      );
    }
    if (positionals.length > 0) {
      throw new UsageError(
        `linked --scan takes no positional arguments (got ${positionals.join(" ")}); name recipes with --slug.`,
      );
    }
    const slugs = stringListOption(options, "slug").flatMap((value) =>
      value
        .split(",")
        .map((slug) => slug.trim())
        .filter(Boolean),
    );
    const limitFlag = stringOption(options, "limit");
    const limit = limitFlag === undefined ? undefined : Number(limitFlag);
    if (limit !== undefined && (!Number.isInteger(limit) || limit < 1)) {
      throw new UsageError(
        `--limit takes a whole number ≥ 1, not "${limitFlag}".`,
      );
    }
    const llm = llmOption(options);
    return backend.scanLinked({
      ...(slugs.length ? { slugs } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(booleanOption(options, "dry-run") ? { dryRun: true } : {}),
      ...(llm ? { llm } : {}),
    });
  },
  exitCode(result) {
    if ("items" in result) return 0;
    if ("results" in result) {
      return result.results.some((entry) => entry.status === "failed") ? 1 : 0;
    }
    return result.recipes.some((recipe) => recipe.status === "failed") ? 1 : 0;
  },
  format(result) {
    if (!("scanned" in result)) return formatLinkedList(result);
    const dryRun = result.dryRun === true;
    const counts = new Map<string, number>();
    for (const recipe of result.recipes) {
      counts.set(recipe.status, (counts.get(recipe.status) ?? 0) + 1);
    }
    return [
      `${dryRun ? "dry run: " : ""}read ${result.scanned} recipe page${result.scanned === 1 ? "" : "s"} — ${[...counts].map(([status, count]) => `${count} ${status}`).join(", ") || "nothing to read"}`,
      ...result.recipes.flatMap((recipe) => [
        "",
        `${recipe.slug} (${recipe.name}) — ${recipe.status}${recipe.reason ? `: ${recipe.reason}` : ""}`,
        ...(recipe.source ? [`  source: ${recipe.source}`] : []),
        ...formatLinked(recipe.linked, dryRun, "  "),
      ]),
      ...(result.job ? ["", `job: ${result.job}`] : []),
    ].join("\n");
  },
};

export default linkedCommand;
