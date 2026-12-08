/**
 * `recipes inspect-list <url>` and `recipes import-list <url> …` — roundup
 * ("meta-list") import (34f, D11).
 *
 * `inspect-list` reads the list and writes nothing. `import-list` imports the
 * picks one commit each, 15 s apart per site, at most `--limit` per run; the
 * rest come back as `remaining`, and the same command with
 * `--pick <remaining>` continues.
 *
 * 62m: `import-list --links <file|->` imports pasted links (no list page)
 * the same way; a link that needs a person is listed `needs-you` with why,
 * and never written.
 */
import {
  PASTED_LINKS_MAX,
  extractLinks,
} from "recipe-website-common/util/pastedLinks";
import { UsageError } from "../../controller/curation/errors";
import { pagesNote } from "../../controller/roundupPicker";
import type { ImportListResult, InspectListResult } from "../backend/types";
import { readTextInput } from "../input";
import { formatLlm, formatWarnings } from "../output";
import {
  LLM_OPTION,
  MODEL_OPTION,
  MODEL_USAGE,
  modelOption,
  VERBOSE_OPTION,
  LLM_USAGE,
  booleanOption,
  llmOption,
  numberOption,
  stringOption,
  type CommandDef,
} from "./types";

/** As many picks as one call takes (`IMPORT_LIST_MAX_PICKS`). */
const MAX_PICKS = 1000;

/**
 * `1,3,5-7` → `[1, 3, 5, 6, 7]`; an `http(s)://` entry is a URL pick, kept
 * as a string (the seat checks it against the list).
 */
export function parsePicks(value: string): (number | string)[] {
  const picks: (number | string)[] = [];
  for (const part of value.split(",").map((entry) => entry.trim())) {
    if (!part) continue;
    if (/^https?:\/\//i.test(part)) {
      picks.push(part);
      continue;
    }
    const range = /^(\d+)\s*-\s*(\d+)$/.exec(part);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      if (from < 1 || to < from) {
        throw new UsageError(`--pick: "${part}" is not a range of positions.`);
      }
      if (to - from + 1 + picks.length > MAX_PICKS) {
        throw new UsageError(`--pick names more than ${MAX_PICKS} positions.`);
      }
      for (let n = from; n <= to; n += 1) picks.push(n);
      continue;
    }
    if (!/^\d+$/.test(part) || Number(part) < 1) {
      throw new UsageError(
        `--pick takes 1-based positions like 1,3,5-7 (or the items' URLs) — not "${part}".`,
      );
    }
    picks.push(Number(part));
    if (picks.length > MAX_PICKS) {
      throw new UsageError(`--pick names more than ${MAX_PICKS} positions.`);
    }
  }
  if (picks.length === 0) throw new UsageError("--pick names no positions.");
  return picks;
}

export const inspectListCommand: CommandDef<InspectListResult> = {
  name: "inspect-list",
  usage: "recipes inspect-list <url> [--verbose]",
  options: { ...VERBOSE_OPTION },
  async run({ backend, positionals }) {
    const url = positionals[0];
    if (!url) throw new UsageError("inspect-list needs a URL.");
    return backend.inspectList(url);
  },
  format(result) {
    const width = String(result.items.length).length;
    return [
      `${result.title ?? result.url}${result.source ? ` (${result.source}, ${result.items.length} items)` : ""}`,
      result.finalUrl,
      result.reason ? `no list: ${result.reason}` : undefined,
      ...result.items.map(
        (item) =>
          `  ${String(item.n).padStart(width)}. ${item.name}  ${item.url}${item.existing ? `  [existing: ${item.existing}]` : ""}`,
      ),
      /* 62l: a category page goes on; only this page was read. */
      result.pages ? pagesNote(result.pages) : undefined,
      ...formatWarnings(result.warnings),
    ]
      .filter(Boolean)
      .join("\n");
  },
};

/**
 * 62m: `--links <file|->` — the links in a file or stdin, one per line or
 * anywhere in its text, each page once (`extractLinks`, as the editor's
 * batch page reads a paste).
 */
export async function linksOption(
  fileOrDash: string,
  read: (
    fileOrDash: string,
    options: { what: string },
  ) => Promise<string> = readTextInput,
): Promise<string[]> {
  const text = await read(fileOrDash, { what: "the links, one per line" });
  const { links, over } = extractLinks(text);
  if (links.length === 0) {
    throw new UsageError(`--links: no http(s) links in ${fileOrDash}.`);
  }
  if (over > 0) {
    throw new UsageError(
      `--links: ${links.length + over} links — at most ${PASTED_LINKS_MAX} a batch. Split the file.`,
    );
  }
  return links;
}

export const importListCommand: CommandDef<ImportListResult> = {
  name: "import-list",
  usage: `recipes import-list (<url> (--pick 1,3,5-7|<url>,… | --all) [--term <slug> [--term-label L]] | --links <file|-> [--pick 1,3|<url>,…]) [--limit 1-6] [--dry-run] ${LLM_USAGE} ${MODEL_USAGE} [--verbose]`,
  options: {
    pick: { type: "string" },
    all: { type: "boolean" },
    term: { type: "string" },
    "term-label": { type: "string" },
    limit: { type: "string" },
    "dry-run": { type: "boolean" },
    /* 62m: pasted links, no list page. */
    links: { type: "string" },
    ...LLM_OPTION,
    ...MODEL_OPTION,
    ...VERBOSE_OPTION,
  },
  write: true,
  async run({ backend, positionals, options }) {
    const linksFile = stringOption(options, "links");
    const url = positionals[0];
    const pickFlag = stringOption(options, "pick");
    const all = booleanOption(options, "all");
    const limitFlag = stringOption(options, "limit");
    const limit = numberOption(options, "limit");
    if (limitFlag !== undefined && (!Number.isInteger(limit) || limit! < 1)) {
      throw new UsageError(`--limit takes a positive whole number.`);
    }
    const llm = llmOption(options);
    const model = modelOption(options);
    if (linksFile !== undefined) {
      if (url) {
        throw new UsageError(
          "import-list takes a list page's <url> or --links — not both.",
        );
      }
      if (all || stringOption(options, "term")) {
        throw new UsageError(
          "--links imports every link (or --pick's): no --all or --term.",
        );
      }
      return backend.importList(undefined, {
        links: await linksOption(linksFile),
        ...(pickFlag ? { pick: parsePicks(pickFlag) } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(booleanOption(options, "dry-run") ? { dryRun: true } : {}),
        ...(llm ? { llm } : {}),
        ...(model ? { model } : {}),
      });
    }
    if (!url) throw new UsageError("import-list needs a URL (or --links).");
    if (Boolean(pickFlag) === all) {
      throw new UsageError(
        "import-list needs --pick <positions> (from inspect-list) or --all — one of them.",
      );
    }
    const termLabel = stringOption(options, "term-label");
    const term = stringOption(options, "term");
    if (termLabel && !term) {
      throw new UsageError("--term-label labels the --term: pass --term too.");
    }
    return backend.importList(url, {
      ...(pickFlag ? { pick: parsePicks(pickFlag) } : { all: true }),
      ...(term ? { term } : {}),
      ...(termLabel ? { termLabel } : {}),
      ...(limit !== undefined ? { limit } : {}),
      ...(booleanOption(options, "dry-run") ? { dryRun: true } : {}),
      ...(llm ? { llm } : {}),
      ...(model ? { model } : {}),
    });
  },
  format(result) {
    const statusWidth = Math.max(
      0,
      ...result.results.map((entry) => entry.status.length),
    );
    const attempted = result.results.filter(
      (entry) => entry.status !== "existing" && entry.status !== "skipped",
    ).length;
    const term = result.term;
    /* 62m: the links that wait for a person — never written. */
    const needYou = result.results.filter(
      (entry) => entry.status === "needs-you",
    ).length;
    return [
      `${result.dryRun ? "dry run: " : ""}${result.links ? "pasted links" : (result.title ?? result.url)} — ${attempted} attempted, ${result.remaining.length} remaining (${result.total} ${result.links ? "links" : "on the list"})`,
      result.reason ? `no list: ${result.reason}` : undefined,
      ...result.results.flatMap((entry) => [
        [
          `  ${entry.n}.`,
          entry.status.padEnd(statusWidth),
          entry.slug ?? "",
          entry.error
            ? `${entry.error.code}: ${entry.error.message}`
            : `(${entry.name})`,
        ]
          .filter(Boolean)
          .join("  "),
        /* 62m: why it waits, and the slug it could take. */
        entry.needs
          ? `      needs you: ${entry.needs.reason}${entry.url !== entry.name ? `  ${entry.url}` : ""}`
          : undefined,
        /* 39a: which model read this item, when one was asked. */
        formatLlm(entry.llm, "      "),
      ]),
      needYou > 0
        ? `${needYou} link${needYou === 1 ? " needs" : "s need"} you — nothing written for ${needYou === 1 ? "it" : "them"}; import ${needYou === 1 ? "it" : "each"} from the editor's form (recipes import <url> --dry-run shows the reading)`
        : undefined,
      ...result.results.flatMap((entry) => formatWarnings(entry.warnings)),
      result.remaining.length > 0
        ? `remaining: ${result.remaining.map((pick) => pick.n).join(",")} — run again with --pick ${result.remaining.map((pick) => pick.url).join(",")}`
        : undefined,
      ...(result.dropped ?? []).map(
        (entry) =>
          `dropped: ${entry.site} (${entry.reason}) — leave it for a while`,
      ),
      term
        ? term.error
          ? `term ${term.slug}: ${term.error.code}: ${term.error.message}`
          : term.assign
            ? `term ${term.slug}: would ${term.created ? "create and " : ""}assign to ${term.assign.length} recipe(s)`
            : `term ${term.slug}: ${term.created ? "created, " : ""}+${term.updated?.length ?? 0} recipe(s)`
        : undefined,
      ...formatWarnings(term?.warnings),
      ...formatWarnings(result.warnings),
      `requests: ${result.requests}`,
    ]
      .filter(Boolean)
      .join("\n");
  },
};
