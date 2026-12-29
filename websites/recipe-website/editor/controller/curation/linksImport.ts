/**
 * 62m: pasted links, imported in turn — `importList` with `links` (no list
 * page). Roger, 2026-12-07: "a multi-import page where I can just drop in a
 * bunch of links to sequentially import and see the status of, signaling
 * in the list for a user to come in and adjust when necessary".
 *
 * Each link is a pick as a roundup's is: one site at a time, ≥ 15 s apart
 * (the call's `SitePacer`, 30-D5), every fetch through the fetch guard, at
 * most `limit` pages a call and the rest answered as `remaining`. What
 * differs is what saves without a click (Dm1, conservative):
 *
 * - **Saved**: a page whose own recipe data (schema.org) the importer read,
 *   with no model involved, nothing partial, its slug free and no recipe of
 *   a close name here — as a roundup's pick is saved, one commit.
 * - **Already here** (`existing`): a recipe was imported from this page
 *   (`existingBySource`, before any fetch; or the recipe at its slug is
 *   this page's, `placeLinkedSlug`).
 * - **Skipped** (`not-a-recipe`): no recipe data and nothing that reads as
 *   ingredients or directions (62a's look, before any model).
 * - **Needs you** (`needs-you`, never written — D7): a model read it, the
 *   page holds several recipes, the reading is partial, its slug is another
 *   recipe's (with 54a's offer), its name is close to one you have, or it
 *   is a video. The answer says why; a batch keeps the reading as a draft
 *   (`LinksSink.ended`) for the form to open, review and save (43e1).
 */
import { closeRecipeName } from "recipe-website-common/util/closeRecipeName";
import { isVideoUrl } from "recipe-website-common/util/importRecipeData";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import { formDraft, type RecipeActionState } from "../formImport";
import { fetchImageFile } from "../imageImport";
import type { JobContext } from "../jobs/context";
import { headSha } from "../jobs/steps";
import type { ApplyLlmResult } from "../llm/importWithLlm";
import { usedModel } from "../llm/importWithLlm";
import type { CurationContext } from "./context";
import { HALF_WORDS, missingHalf } from "recipe-website-common/util/recipeHalf";
import {
  ImportError,
  UrlRefusedError,
  ValidationError,
  toErrorObject,
} from "./errors";
import {
  IMPORT_LIST_DRY_RUN_LIMIT,
  IMPORT_LIST_LIMIT,
  existingBySource,
  resolvePicks,
  type ImportListItemResult,
  type ImportListOptions,
  type ImportListResult,
  type RemainingPick,
  type RoundupItem,
} from "./importList";
import { importPage, importedToInput } from "./importRecipe";
import { placeLinkedSlug } from "./linkedImport";
import { NotARecipeError } from "./recipePageCheck";
import {
  createRecipe,
  readAllRecipeRows,
  resolveCreateSlug,
  type RecipeRow,
} from "./recipes";
import { SiteDroppedError, type SitePacer } from "./sitePacing";

/** Why a pasted link waits for the person (62m, Dm1). */
export type NeedsYouCode =
  "model" | "several" | "partial" | "slug-taken" | "close-name" | "video";

export interface NeedsYou {
  code: NeedsYouCode;
  /** In words, for the list and the CLI: "read by qwen3.5:9b — …". */
  reason: string;
  /** `slug-taken`: a free slug it could be saved at (54a's offer). */
  offer?: string;
  /** `slug-taken`, `close-name`: the recipe you have. */
  have?: { slug: string; name: string };
}

/**
 * Where a batch of links hears how each one went (`linkBatch.ts`'s record),
 * and whether the person asked it to stop. The CLI, MCP and HTTP pass none.
 */
export interface LinksSink {
  /** Asked before each link is begun: true leaves it, and the rest, waiting. */
  stopRequested(): Promise<boolean>;
  /**
   * A link is about to be read: true when it still waited and is claimed
   * (Importing…); false when the person settled it since the chunk began
   * (skipped) — it is left alone, never fetched or written (62m review 1).
   */
  started(url: string): Promise<boolean>;
  /** A link's outcome; `draft` is the reading a held one opens with. */
  ended(result: ImportListItemResult, draft?: RecipeActionState): Promise<void>;
}

/** The links as the list `resolvePicks` reads: `n` their 1-based place. */
export function linkItems(links: readonly string[]): RoundupItem[] {
  return links.map((url, index) => ({ n: index + 1, url, name: url }));
}

/** A link's own check: http(s), no fragment (as the importer cites it). */
function checkLink(raw: string): string {
  const url = raw.split("#")[0].trim();
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
    throw new ValidationError(`"${raw}" is not an http(s) URL`, [
      { path: "links", message: `not an http(s) URL: ${raw}` },
    ]);
  }
  return url;
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** What one link came to, and the draft a held one keeps. */
interface LinkOutcome {
  result: ImportListItemResult;
  draft?: RecipeActionState;
}

/** The model's part in words: who read it, or why its reading was dropped. */
function modelReason(applied: ApplyLlmResult): string {
  const llm = applied.llm!;
  if (usedModel(llm)) {
    return `read by ${llm.model} — check its reading before saving (every model-made change is approved first)`;
  }
  if (llm.discarded) {
    return `${llm.model}'s lines were dropped by the grounding check — only the page's title, description and image are left`;
  }
  if (llm.error) return `${llm.model} failed (${llm.error}) — check the page`;
  return `${llm.model} found no recipe on it — check the page`;
}

/**
 * Read one link and decide (Dm1): saved, already here, skipped, or held for
 * the person with its draft. A failure throws (the caller words it).
 */
async function importLink(
  ctx: CurationContext,
  pacer: SitePacer,
  item: RoundupItem,
  options: ImportListOptions,
  rows: () => Promise<RecipeRow[]>,
  job: JobContext,
): Promise<LinkOutcome> {
  const { log } = job;
  const base = { n: item.n, url: item.url, name: item.name };
  const held = (
    needs: NeedsYou,
    name: string,
    draft?: RecipeActionState,
    extra: Partial<ImportListItemResult> = {},
  ): LinkOutcome => {
    log.info("batch", `needs you: ${needs.reason}`, {
      url: item.url,
      needs: needs.code,
    });
    return {
      result: { ...base, name, status: "needs-you", needs, ...extra },
      ...(draft ? { draft } : {}),
    };
  };

  /* A video is the form's to read (yt-dlp, its comments, a picker). */
  if (isVideoUrl(item.url)) {
    return held(
      {
        code: "video",
        reason: "a video — open it to import it from the form",
      },
      item.name,
    );
  }

  const applied = await importPage(
    item.url,
    {
      ...(options.llm ? { llm: options.llm } : {}),
      pacer,
      /* 62a (Da2): a page that is no recipe is never sent to a model. */
      skipNonRecipe: true,
      ...(ctx.pageCheck ? { pageCheck: ctx.pageCheck } : {}),
    },
    job,
  );
  const draft = formDraft(item.url, applied);
  const recipe = applied.recipe;
  const name = recipe?.name?.trim() || item.name;
  const hints = {
    ...(recipe?.suggestedTags?.length
      ? { suggestedTags: recipe.suggestedTags }
      : {}),
    ...(applied.llm ? { llm: applied.llm } : {}),
    ...(applied.warnings.length ? { warnings: applied.warnings } : {}),
  };

  if (applied.recipes && applied.recipes.length > 1) {
    return held(
      {
        code: "several",
        reason: `the page holds ${applied.recipes.length} recipes — pick which to import`,
      },
      name,
      draft,
      hints,
    );
  }
  if (!recipe) {
    throw new ImportError(
      [`No recipe found at ${item.url}`, ...applied.warnings].join(" — "),
    );
  }
  /* Any model in it (D7, Roger 2026-10-22): approved before it is saved. */
  if (applied.llm) {
    return held(
      { code: "model", reason: modelReason(applied) },
      name,
      draft,
      hints,
    );
  }
  if (recipe.partial) {
    return held(
      {
        code: "partial",
        reason:
          "no recipe data on the page — only its title, description and image; fill in the rest",
      },
      name,
      draft,
      hints,
    );
  }

  /* Half a recipe is not saved unasked: the page's data had no steps (or no
   * ingredients), and nothing found them on the page. */
  const half = missingHalf(recipe);
  if (half) {
    return held(
      {
        code: "partial",
        reason: `no ${HALF_WORDS[half]} found on the page; add them before you save it`,
      },
      name,
      draft,
      hints,
    );
  }

  const input = importedToInput(recipe);
  const wanted = resolveCreateSlug(input);
  const placed = await placeLinkedSlug(
    ctx,
    wanted,
    item.url,
    undefined,
    input.name,
  );
  if ("existing" in placed) {
    return {
      result: { ...base, name, status: "existing", slug: placed.existing.slug },
    };
  }
  /* 54a: another source's recipe has the slug — offered a free one. */
  if ("failed" in placed) {
    return held(
      {
        code: "slug-taken",
        reason: `“${wanted}” and its site-suffixed slugs are taken — give it a slug`,
      },
      name,
      draft,
      hints,
    );
  }
  if (placed.taken) {
    const { taken } = placed;
    return held(
      {
        code: "slug-taken",
        reason: `“${taken.slug}” is taken by “${taken.name}”${taken.site ? ` (${taken.site})` : ""} — save it as “${placed.slug}” or another slug`,
        offer: placed.slug,
        have: { slug: taken.slug, name: taken.name },
      },
      name,
      draft,
      hints,
    );
  }
  const close = (await rows()).find((row) =>
    closeRecipeName(input.name, row.name),
  );
  if (close) {
    return held(
      {
        code: "close-name",
        reason: `looks like “${close.name}”, which you have — save it anyway, or skip it`,
        have: { slug: close.slug, name: close.name },
      },
      name,
      draft,
      hints,
    );
  }

  if (options.dryRun) {
    return {
      result: {
        ...base,
        name,
        status: "would-import",
        slug: wanted,
        ...(input.imageImportUrl ? { image: input.imageImportUrl } : {}),
        ...hints,
      },
    };
  }

  /* As a roundup's pick is saved: its image, then one commit. */
  const warnings: string[] = [...applied.warnings];
  const imageUrl = input.imageImportUrl ?? undefined;
  let file: File | undefined;
  if (imageUrl) {
    try {
      file = await pacer.request(
        imageUrl,
        (retry) => fetchImageFile(imageUrl, { retry, job }),
        undefined,
        { image: true },
      );
    } catch (error) {
      if (job.signal?.aborted) throw error;
      log.warn("image", `skipped — ${describe(error)}`, { skipped: true });
      warnings.push(
        `Imported without its image (${describe(error)}) — set one later with recipe_set_image.`,
      );
    }
  }
  const written = await log.step("write", { slug: wanted }, async (step) => {
    const result = await createRecipe(
      ctx,
      file ? input : { ...input, imageImportUrl: undefined },
      {
        ...(file ? { fetchImage: async () => file } : {}),
        /* No model read it (a reading one is held), so no reader's note.
         * 58c: the page's own nutrition label, as a single import keeps it. */
        pageNutrition: recipe.nutrition,
      },
    );
    step.set({
      slug: result.slug,
      ...(log.live ? { commit: await headSha(ctx.contentDirectory) } : {}),
    });
    return result;
  });
  warnings.push(...(written.warnings ?? []));
  return {
    result: {
      ...base,
      name,
      status: "imported",
      slug: written.slug,
      ...(file && imageUrl ? { image: imageUrl } : {}),
      ...(recipe.suggestedTags?.length
        ? { suggestedTags: recipe.suggestedTags }
        : {}),
      ...(warnings.length ? { warnings } : {}),
    },
  };
}

/**
 * Import pasted links in turn (`importList` with `links`). Throws only for
 * bad input (`validation`, before any fetch); each link's failure is its
 * own result, and the call goes on.
 */
export async function importLinks(
  ctx: CurationContext,
  options: ImportListOptions,
  pacer: SitePacer,
  job: JobContext,
  sink?: LinksSink,
): Promise<ImportListResult> {
  const links = (options.links ?? []).map(checkLink);
  /* Each page once: a second spelling of one is not a second import. */
  const seenKeys = new Set<string>();
  const unique = links.filter((url) => {
    const key = sourceUrlKey(url) ?? url;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });
  const dryRun = options.dryRun === true;
  const limit =
    options.limit ?? (dryRun ? IMPORT_LIST_DRY_RUN_LIMIT : IMPORT_LIST_LIMIT);
  const existing = await existingBySource(ctx, unique);
  const items = linkItems(unique).map((item) => {
    const slug = existing.found.get(sourceUrlKey(item.url) ?? "");
    return slug ? { ...item, existing: slug } : item;
  });
  const resolved = resolvePicks(
    options.pick ?? items.map((item) => item.n),
    items,
    undefined,
    (url) => `${url} is not one of the pasted links — skipped, never fetched.`,
  );

  /* The recipes here, read once and only when a reading needs them. */
  let rowsRead: Promise<RecipeRow[]> | undefined;
  const rows = () => (rowsRead ??= readAllRecipeRows(ctx));

  const results: ImportListItemResult[] = [];
  const remaining: RemainingPick[] = [];
  const picked: number[] = [];
  const seen = new Set<number>();
  let attempted = 0;
  let stopped = false;
  for (const entry of resolved) {
    if ("gone" in entry) {
      results.push(entry.gone);
      continue;
    }
    const { item } = entry;
    if (seen.has(item.n)) continue;
    seen.add(item.n);
    picked.push(item.n);
    const base = { n: item.n, url: item.url, name: item.name };
    if (item.existing) {
      if (sink && !(await sink.started(item.url))) continue;
      const result: ImportListItemResult = {
        ...base,
        status: "existing",
        slug: item.existing,
      };
      results.push(result);
      await sink?.ended(result);
      continue;
    }
    /*
     * A site that refused twice is left for an hour (30-D5). The CLI and
     * MCP get its links back in `remaining`, beside `dropped`, to run again
     * later; a batch (`sink`) can't wait an hour between chunks, so each
     * such link fails there, with Retry.
     */
    const dropped = async (reason: string) => {
      if (!sink) {
        remaining.push({ n: item.n, url: item.url });
        return;
      }
      const result: ImportListItemResult = {
        ...base,
        status: "failed",
        error: {
          code: "import_failed",
          message: `Its site was left alone for an hour: ${reason}. Retry it later.`,
        },
      };
      results.push(result);
      await sink.ended(result);
    };
    stopped ||= (await sink?.stopRequested()) ?? false;
    if (stopped || attempted >= limit) {
      remaining.push({ n: item.n, url: item.url });
      continue;
    }
    /* Skipped by the person while it waited: theirs, not read (review 1). */
    if (sink && !(await sink.started(item.url))) continue;
    const droppedReason = await pacer.droppedReason(item.url);
    if (droppedReason) {
      await dropped(droppedReason);
      continue;
    }
    attempted += 1;
    let outcome: LinkOutcome;
    try {
      outcome = await importLink(ctx, pacer, item, options, rows, job);
    } catch (error) {
      /* A cancel ends the call, not just this link. */
      if (job.signal?.aborted) throw error;
      if (error instanceof SiteDroppedError) {
        /* Dropped while this call waited in the queue: nothing fetched. */
        attempted -= 1;
        await dropped(error.message);
        continue;
      }
      outcome = {
        result:
          error instanceof NotARecipeError
            ? {
                ...base,
                status: "not-a-recipe",
                warnings: [error.message],
              }
            : {
                ...base,
                status: "failed",
                error: toErrorObject(error).error,
                ...(error instanceof UrlRefusedError
                  ? { warnings: ["The fetch guard refused this address."] }
                  : {}),
              },
      };
    }
    results.push(outcome.result);
    await sink?.ended(outcome.result, outcome.draft);
  }

  return {
    links: true,
    ...(dryRun ? { dryRun: true as const } : {}),
    total: items.length,
    picked,
    results,
    remaining,
    ...(pacer.dropped.size > 0
      ? {
          dropped: [...pacer.dropped].map(([site, reason]) => ({
            site,
            reason,
          })),
        }
      : {}),
    requests: pacer.requests,
    ...(existing.warnings.length ? { warnings: existing.warnings } : {}),
  };
}
