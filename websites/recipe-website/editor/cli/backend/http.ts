/**
 * The remote backend: the same commands, against a running editor.
 *
 * `createLocalBackend` opens LMDB in this process; this one sends JSON to
 * `/api/*` and lets the server do it. Nothing above the seam changes — no
 * command knows which backend it has, and the result types are the curation
 * layer's own (`backend/types.ts` re-exports them), so a remote `group add`
 * returns the object a local one would.
 *
 * Two things are worth stating about what this deliberately does *not* do.
 *
 * **Reads go over the wire too.** `show`, `list`, `search` and `group show`
 * could read a local content directory while writes went remote, and that would
 * be a trap: the curator would search one corpus and write to another. With
 * `--remote`, the server is the only truth.
 *
 * **`afterWrite` returns nothing.** The local backend warns that a running
 * editor is stale; here the write *went through* that editor, which revalidated
 * in the same request (D9). Silence is the correct report.
 *
 * ## Errors
 *
 * A non-2xx body is the CLI's own `{error: {code, message, …}}` — the routes
 * answer through `errorResponse`, which serializes `toErrorObject` — so it is
 * rehydrated into a `CurationError` with the same code. That is what keeps
 * `exitCodeFor` answering 2 for a remote slug conflict, and it is why
 * `"unauthenticated"` had to join `CurationErrorCode`.
 */
import type { ShoppingTidyResult } from "recipe-website-common/util/shoppingTidy";
import {
  CurationError,
  type CurationErrorCode,
  type CurationErrorDetails,
  UsageError,
  jobOf,
  warningsOf,
  withJob,
  withWarnings,
} from "../../controller/curation/errors";
import type { HealthResult } from "../../controller/curation/health";
import { absoluteLink, withFixLinks } from "./link";
import type {
  AgentRunView,
  AgentStartResult,
} from "../../controller/agent/follow";
import type { AddReviewNoteResult } from "../../controller/agent/reviewNoteStore";
import type { GramsRecipeResult } from "../../controller/curation/gramsRecipe";
import type { NutritionRecipeResult } from "../../controller/curation/nutritionRecipe";
import type { NutritionBackfillResult } from "../../controller/curation/nutritionBackfill";
import type {
  CuratorBackend,
  DeleteResult,
  DiffResult,
  FeaturedListResult,
  FeaturedWriteResult,
  EditResult,
  FileAtResult,
  FillResult,
  FillGroupsResult,
  ReadyProposal,
  GitWriteResult,
  GitLogResult,
  GroupDeleteResult,
  GroupDetail,
  GroupListResult,
  GroupWriteResult,
  HolidayGetResult,
  HolidayListResult,
  ImportListResult,
  ImportOptions,
  ImportResult,
  InspectListResult,
  InspectResult,
  InventoryResult,
  InventoryWriteResult,
  JobCancelResult,
  JobListResult,
  JobRetryResult,
  JobView,
  MakeableResult,
  FetchResult,
  PullResult,
  PushResult,
  SyncResult,
  RecipeDetail,
  RecipeDryRunResult,
  RecipeImageResult,
  RecipeListResult,
  RecipeWriteResult,
  ReindexResult,
  SearchResult,
  ShoppingAddResult,
  ShoppingAskResult,
  ShoppingClearResult,
  ShoppingRefreshResult,
  ShoppingLayerListing,
  ShoppingTidyAnswer,
  TidyDecisionResult,
  TidyModels,
  TidyRunView,
  ShoppingLayerResult,
  ShoppingListResult,
  ShoppingListSummary,
  ShoppingMergeResult,
  ShoppingPatchResult,
  ShoppingRuleResult,
  ShoppingRulesResult,
  ShoppingSettingsResult,
  ShoppingViewResult,
  ShowResult,
  SyncStatus,
  TermAssignResult,
  TermDeleteResult,
  TermDetail,
  TermImageResult,
  TermListResult,
  TermMergeResult,
  TermRenameResult,
  TermWriteResult,
} from "./types";

/**
 * The one vocabulary's routes (31c). The taxonomy is a path segment so a
 * second vocabulary is a second segment, not a second set of routes.
 */
const TERMS = "/api/taxonomies/tag";

/** The holiday seats' routes (42h). */
const HOLIDAYS = "/api/holidays";

function termPath(slug: string, action?: string): string {
  return `${TERMS}/${encodeURIComponent(slug)}${action ? `/${action}` : ""}`;
}

export interface HttpBackendOptions {
  baseUrl: string;
  token?: string;
}

/** A `string[]` value is sent as the key repeated (`feature=lime&feature=gin`). */
type Query = Record<string, string | number | boolean | string[] | undefined>;

interface CallOptions {
  body?: unknown;
  /** A multipart body (26b's image upload), sent as-is instead of JSON. */
  form?: FormData;
  query?: Query;
  /** Give up after this long (34f's `import-list`); default: fetch's own. */
  timeoutMs?: number;
  /** Told the URL the answer came from, after any redirect (former slugs). */
  landedAt?: (url: string) => void;
}

/**
 * How long `import-list` waits for the editor (34f). The seat caps a call at
 * 1 + 6 × 2 requests 15 s apart — about 3 min — and Node's fetch gives up on
 * a response's headers at 300 s, so this answers first, and says what to do.
 */
export const IMPORT_LIST_HTTP_TIMEOUT_MS = 285_000;

/**
 * `statusFor` read backwards, for a body that is not one of ours.
 *
 * The curation routes all answer through `errorResponse`, so their bodies carry
 * the code already. `/api/recipe/<slug>`'s GET predates them and answers
 * `{error: "Recipe not found"}`, and a proxy in front of the editor answers
 * whatever it likes — so the status is the fallback signal, and it is a much
 * better one than calling every such failure `internal`.
 */
function codeForStatus(status: number): CurationErrorCode {
  switch (status) {
    case 400:
      return "validation";
    case 401:
    case 403:
      return "unauthenticated";
    case 404:
      return "not_found";
    case 409:
      return "slug_conflict";
    case 422:
      return "unknown_recipe";
    case 502:
      return "import_failed";
    /* `busy` (34d): a 503 from a proxy in front of the editor reads the same — try again shortly. */
    case 503:
      return "busy";
    default:
      return "internal";
  }
}

/** The shape a curation route's failure arrives in; anything else by status. */
/**
 * An editor from before 36e answers `pick` / `all` as unrecognised keys of
 * its strict `/api/import` body: say what that means (as T33 does for 36c's
 * `text`, which wins when both are refused).
 */
/**
 * How long `import` waits for the editor (36e review): a several-recipe
 * video is a list, a question and a reading per recipe (~60–80 s, the
 * split's own deadline 240 s, then one more reading) — so name a limit under
 * undici's 300 s headers timeout, as `import-list` does, and fail clearly.
 */
export const IMPORT_HTTP_TIMEOUT_MS = 285_000;

/** How often `nutrition-backfill --remote` asks after its job (59b). */
const BACKFILL_FOLLOW_MS = 3_000;

function predatesBatch(error: unknown, root: string): unknown {
  if (!(error instanceof CurationError) || error.code !== "validation") {
    return error;
  }
  const issues = (error.details.issues ?? []).map((issue) => issue.message);
  if (issues.some((message) => /unrecognized key.*"fresh"/i.test(message))) {
    return new CurationError(
      "validation",
      `The editor at ${new URL(root).origin} predates --fresh (39a) — update it, or leave --fresh out.`,
    );
  }
  if (
    issues.some((message) =>
      /unrecognized key.*"(pick|all|asOne)"/i.test(message),
    ) &&
    !issues.some((message) => /unrecognized key.*"text"/i.test(message))
  ) {
    return new CurationError(
      "validation",
      `The editor at ${new URL(root).origin} predates several-recipe import (36e) — update it, or run with --content-dir.`,
    );
  }
  return error;
}

function rehydrate(status: number, statusText: string, body: unknown): Error {
  const error = (body as { error?: unknown } | null)?.error;
  if (
    error &&
    typeof error === "object" &&
    typeof (error as { code?: unknown }).code === "string" &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    const source = error as Record<string, unknown>;
    const details: CurationErrorDetails = {};
    if (typeof source.slug === "string") details.slug = source.slug;
    if (Array.isArray(source.issues)) {
      details.issues = source.issues as CurationErrorDetails["issues"];
    }
    if (Array.isArray(source.recipes)) {
      details.recipes = source.recipes as string[];
    }
    if (Array.isArray(source.groups)) {
      details.groups = source.groups as string[];
    }
    if (Array.isArray(source.terms)) {
      details.terms = source.terms as string[];
    }
    /* A failed job's surfaced warnings (37a review) and its id (37c) ride along. */
    return withJob(
      withWarnings(
        new CurationError(
          source.code as CurationErrorCode,
          source.message as string,
          details,
        ),
        warningsOf(source) ?? [],
      ),
      jobOf(source),
    );
  }
  const message =
    typeof error === "string"
      ? error
      : `The editor answered ${status} ${statusText}`.trim();
  return new CurationError(codeForStatus(status), message);
}

export function createHttpBackend({
  baseUrl,
  token,
  shoppingList,
}: HttpBackendOptions & {
  /** 50d: every `/api/shopping/…` call names this list (`?list=`). */
  shoppingList?: string;
}): CuratorBackend {
  const root = baseUrl.replace(/\/+$/, "");

  async function call<TResult>(
    method: string,
    path: string,
    { body, form, query, timeoutMs, landedAt }: CallOptions = {},
  ): Promise<TResult> {
    const url = new URL(`${root}${path}`);
    /* 50d: a shopping route reads `?list=`; the lists route has none. */
    if (
      shoppingList &&
      path.startsWith("/api/shopping") &&
      !path.startsWith("/api/shopping/lists")
    ) {
      url.searchParams.set("list", shoppingList);
    }
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined) continue;
      if (Array.isArray(value)) {
        for (const entry of value) url.searchParams.append(key, entry);
      } else {
        url.searchParams.set(key, String(value));
      }
    }

    const headers: Record<string, string> = { accept: "application/json" };
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers["content-type"] = "application/json";

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers,
        ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
        /* A FormData body sets its own multipart content-type and boundary. */
        ...(form
          ? { body: form }
          : body === undefined
            ? {}
            : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new CurationError(
          "internal",
          `${url.origin} did not answer within ${Math.round((timeoutMs ?? 0) / 1000)} s. ` +
            "It may still be working: list the page again to see what landed.",
        );
      }
      /*
       * A refused connection is by far the most common remote failure — a typo
       * in `--remote`, or an editor that is not running — and the message has to
       * name the URL, because `fetch failed` on its own is unactionable.
       */
      throw new CurationError(
        "internal",
        `Could not reach ${url.origin}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }

    if (response.url) landedAt?.(response.url);
    const text = await response.text();
    let parsed: unknown = undefined;
    if (text.trim()) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = undefined;
      }
    }

    if (!response.ok) {
      throw rehydrate(response.status, response.statusText, parsed);
    }
    return parsed as TResult;
  }

  /**
   * An editor from before 42h has no `/api/holidays`: Next answers its own
   * 404 page, not our `{error}` body, which reads as a bare `not_found`.
   * Say what it means — a missing holiday answers with its slug named.
   */
  async function predatesHolidays<T>(pending: Promise<T>): Promise<T> {
    try {
      return await pending;
    } catch (error) {
      if (
        error instanceof CurationError &&
        error.code === "not_found" &&
        error.details.slug === undefined &&
        /^The editor answered 404/.test(error.message)
      ) {
        throw new CurationError(
          "not_found",
          `The editor at ${new URL(root).origin} predates the holiday tools (42h) — update it, or run with --content-dir.`,
        );
      }
      throw error;
    }
  }

  /** 50b: follow a tidy job once a second until it ends (Ctrl-C stops following). */
  async function followTidy(job: string): Promise<ShoppingTidyAnswer> {
    const { interruptibleSleep } = await import("../interrupt");
    for (;;) {
      const view = await call<{
        job: string;
        live: boolean;
        status: string;
        result?: ShoppingTidyResult;
        error?: { code?: string; message?: string };
      }>("GET", "/api/shopping/tidy", { query: { job } });
      if (!view.live) {
        if (view.result) return { ...view.result, job: view.job };
        throw new UsageError(
          `Job ${view.job} ended ${view.status}${view.error?.message ? `: ${view.error.message}` : ""}.`,
        );
      }
      if (!(await interruptibleSleep(1_000))) {
        return { job, status: "running" as const };
      }
    }
  }

  return {
    kind: "http",

    async importRecipe(url: string, options: ImportOptions = {}) {
      try {
        return await call<ImportResult>("POST", "/api/import", {
          body: { url, ...options },
          timeoutMs: IMPORT_HTTP_TIMEOUT_MS,
        });
      } catch (error) {
        throw predatesBatch(error, root);
      }
    },
    async importText(text, options = {}) {
      try {
        return await call<ImportResult>("POST", "/api/import", {
          body: { text, ...options },
          timeoutMs: IMPORT_HTTP_TIMEOUT_MS,
        });
      } catch (caught) {
        const error = predatesBatch(caught, root);
        /*
         * An editor from before 36c knows only `{url}`: its strict body
         * answers `text` as an unrecognised key. Say what that means.
         */
        if (
          error instanceof CurationError &&
          error.code === "validation" &&
          (error.details.issues ?? []).some((issue) =>
            /unrecognized key.*"text"/i.test(issue.message),
          )
        ) {
          throw new CurationError(
            "validation",
            `The editor at ${new URL(root).origin} predates pasted-text import (36c) — update it, or run with --content-dir.`,
          );
        }
        throw error;
      }
    },
    /* 38e: multipart, one `photo` part per photo and the rest as `request`. */
    async importPhotos(photos, options = {}) {
      const form = new FormData();
      for (const photo of photos) form.append("photo", photo, photo.name);
      form.set("request", JSON.stringify(options));
      try {
        return await call<ImportResult>("POST", "/api/import", {
          form,
          timeoutMs: IMPORT_HTTP_TIMEOUT_MS,
        });
      } catch (caught) {
        const error = predatesBatch(caught, root);
        /* An editor from before 38e reads no multipart body: it answers
         * the upload as a body that is not JSON. */
        if (
          error instanceof CurationError &&
          error.code === "validation" &&
          /^Invalid JSON body/.test(error.message)
        ) {
          throw new CurationError(
            "validation",
            `The editor at ${new URL(root).origin} predates photo import (38e) — update it, or run with --content-dir.`,
          );
        }
        throw error;
      }
    },
    inspect(url, options = {}) {
      return call<InspectResult>("POST", "/api/inspect", {
        body: { url, ...options },
      });
    },
    inspectList(url, _run, options = {}) {
      return call<InspectListResult>("POST", "/api/inspect-list", {
        body: { url, ...(options.linked ? { linked: true } : {}) },
      });
    },
    importList(url, options) {
      return call<ImportListResult>("POST", "/api/import-list", {
        body: { url, ...options },
        timeoutMs: IMPORT_LIST_HTTP_TIMEOUT_MS,
      });
    },
    createRecipe(raw, options = {}) {
      return call<RecipeWriteResult | RecipeDryRunResult>(
        "POST",
        "/api/recipes",
        {
          body: raw,
          query: {
            overwrite: options.overwrite ? 1 : undefined,
            dryRun: options.dryRun ? 1 : undefined,
            reuseFormerSlug: options.reuseFormerSlug ? 1 : undefined,
          },
        },
      );
    },
    updateRecipe(slug, raw, options = {}) {
      return call<RecipeWriteResult | RecipeDryRunResult>(
        "PUT",
        `/api/recipe/${encodeURIComponent(slug)}`,
        {
          body: raw,
          query: {
            dryRun: options.dryRun ? 1 : undefined,
            reuseFormerSlug: options.reuseFormerSlug ? 1 : undefined,
          },
        },
      );
    },
    fillRecipe(slug, options = {}) {
      return call<FillResult>(
        "POST",
        `/api/recipe/${encodeURIComponent(slug)}/fill`,
        {
          body: {
            ...(options.estimate === false ? { estimate: false } : {}),
            ...(typeof options.uses === "boolean"
              ? { uses: options.uses }
              : {}),
            ...(options.usesAll === true ? { usesAll: true } : {}),
            ...(options.model ? { model: options.model } : {}),
          },
        },
      );
    },
    fillGroups(slug, options = {}) {
      return call<FillGroupsResult>(
        "POST",
        `/api/recipe/${encodeURIComponent(slug)}/groups`,
        { body: { ...(options.model ? { model: options.model } : {}) } },
      );
    },
    readyRecipe(slug, options = {}) {
      return call<ReadyProposal>(
        "POST",
        `/api/recipe/${encodeURIComponent(slug)}/ready`,
        { body: { ...(options.model ? { model: options.model } : {}) } },
      );
    },
    gramsForRecipe(slug, options = {}) {
      return call<GramsRecipeResult>(
        "POST",
        `/api/recipe/${encodeURIComponent(slug)}/grams`,
        { body: options },
      );
    },
    nutritionForRecipe(slug, options = {}) {
      return call<NutritionRecipeResult>(
        "POST",
        `/api/recipe/${encodeURIComponent(slug)}/nutrition`,
        { body: options },
      );
    },
    /*
     * 59b: the editor runs the job (its write lock, its queue) and this
     * follows it every few seconds until it ends. Ctrl-C stops following
     * only: the job goes on — `recipes jobs cancel <job>` stops it.
     */
    async nutritionBackfill(options = {}, run) {
      const { interruptibleSleep } = await import("../interrupt");
      const started = await call<{ job: string; stored: boolean }>(
        "POST",
        "/api/nutrition-backfill",
        { body: options },
      );
      run?.onStarted?.(started.job);
      for (;;) {
        const view = await call<{
          job: string;
          live: boolean;
          status: string;
          result?: NutritionBackfillResult;
          error?: { code?: string; message?: string };
        }>("GET", "/api/nutrition-backfill", { query: { job: started.job } });
        if (!view.live) {
          if (view.result) return { ...view.result, job: view.job };
          throw new CurationError(
            view.status === "cancelled" ? "cancelled" : "internal",
            `Job ${view.job} ended ${view.status}${view.error?.message ? `: ${view.error.message}` : ""}.`,
          );
        }
        if (!(await interruptibleSleep(BACKFILL_FOLLOW_MS))) {
          throw new UsageError(
            `Stopped following job ${started.job}; it goes on in the editor (recipes jobs show ${started.job}; recipes jobs cancel ${started.job} stops it).`,
          );
        }
      }
    },
    /* 50e: a long, polite crawl of the corpus's pages — run it where the
     * content is, not over a request. */
    async scanLinked() {
      throw new UsageError(
        "linked --scan reads every recipe's page and runs against a content directory: use --content-dir (or CONTENT_DIRECTORY), not --remote.",
      );
    },
    reviseRecipe(slug, options) {
      return call<EditResult>(
        "POST",
        `/api/recipe/${encodeURIComponent(slug)}/edit`,
        {
          body: {
            request: options.request,
            ...(options.claude ? { claude: true } : {}),
            ...(options.model ? { model: options.model } : {}),
          },
        },
      );
    },
    /*
     * A file goes up as multipart (`file`); a URL or a clear as JSON. The route
     * takes both, so the server checks a local file exactly as it checks a
     * fetched one.
     */
    setRecipeImage(slug, input) {
      const path = `/api/recipe/${encodeURIComponent(slug)}/image`;
      if (input.file) {
        const form = new FormData();
        form.set("file", input.file, input.file.name);
        return call<RecipeImageResult>("PUT", path, { form });
      }
      return call<RecipeImageResult>("PUT", path, {
        body: input.url ? { url: input.url } : { clear: true },
      });
    },
    /**
     * `GET /api/recipe/<slug>` returns the *record*, not the envelope.
     *
     * That route predates this phase — `RecipeSelect` fetches it to fill the
     * featured-recipe picker — and its shape is not this backend's to change,
     * so the envelope is rebuilt here. `path` is the only field that cannot
     * come across honestly: a remote caller has no filesystem, so it carries
     * the resource the record was read from instead of a server-side path.
     */
    async getRecipe(slug) {
      /*
       * A former slug answers 308 to the recipe's current one, which fetch
       * follows. Landing elsewhere is not_found naming that slug, as the
       * local backend says it: every write to the old slug is refused.
       */
      let landed: string | undefined;
      const recipe = await call<RecipeDetail["recipe"]>(
        "GET",
        `/api/recipe/${encodeURIComponent(slug)}`,
        { landedAt: (url) => (landed = url) },
      );
      const at = landed
        ? /\/api\/recipe\/([^/?#]+)/.exec(new URL(landed).pathname)?.[1]
        : undefined;
      const current = at ? decodeURIComponent(at) : slug;
      if (current !== slug) {
        const { movedNotFound } =
          await import("../../controller/curation/recipes");
        throw movedNotFound(slug, current);
      }
      return {
        slug,
        path: `${root}/api/recipe/${encodeURIComponent(slug)}`,
        url: `/recipe/${slug}`,
        recipe,
      };
    },
    listRecipes(options = {}) {
      return call<RecipeListResult>("GET", "/api/recipes", { query: options });
    },
    searchRecipes(query, { deep, ...options } = {}) {
      return call<SearchResult>("GET", "/api/recipes", {
        query: { q: query, ...options, deep: deep ? 1 : undefined },
      });
    },
    deleteRecipe(slug) {
      return call<DeleteResult>(
        "DELETE",
        `/api/recipe/${encodeURIComponent(slug)}`,
      );
    },

    createGroup(raw, options = {}) {
      return call<GroupWriteResult>("POST", "/api/groups", {
        body: raw,
        query: {
          force: options.force ? 1 : undefined,
          reuseFormerSlug: options.reuseFormerSlug ? 1 : undefined,
        },
      });
    },
    updateGroup(slug, raw, options = {}) {
      return call<GroupWriteResult>(
        "PATCH",
        `/api/group/${encodeURIComponent(slug)}`,
        {
          body: raw,
          query: {
            reuseFormerSlug: options.reuseFormerSlug ? 1 : undefined,
          },
        },
      );
    },
    addGroupItem(group, ref, options = {}) {
      const { force, ...item } = options;
      return call<GroupWriteResult>(
        "POST",
        `/api/group/${encodeURIComponent(group)}/items`,
        { body: { ...ref, ...item }, query: { force: force ? 1 : undefined } },
      );
    },
    removeGroupItem(group, ref, options) {
      /*
       * One path segment for both kinds, disambiguated by `?kind=group` (D15):
       * the route directory is `[recipe]` and renaming it would move the URL
       * every existing caller uses. `call` drops an undefined query value, so
       * a recipe ref sends no `kind` at all and the request is byte-identical
       * to the one 22d shipped.
       */
      return call<GroupWriteResult>(
        "DELETE",
        `/api/group/${encodeURIComponent(group)}/items/${encodeURIComponent(
          ref.group ?? ref.recipe,
        )}`,
        {
          query: {
            kind: ref.group ? "group" : undefined,
            /* 65k: one batch of a recipe the plan has twice. */
            pick: pickQuery(options?.variation?.picks),
          },
        },
      );
    },
    setGroupItems(group, items, options = {}) {
      return call<GroupWriteResult>(
        "PUT",
        `/api/group/${encodeURIComponent(group)}`,
        { body: { items }, query: { force: options.force ? 1 : undefined } },
      );
    },
    getGroup(slug) {
      return call<GroupDetail>("GET", `/api/group/${encodeURIComponent(slug)}`);
    },
    listGroups(options = {}) {
      return call<GroupListResult>("GET", "/api/groups", { query: options });
    },
    deleteGroup(slug) {
      return call<GroupDeleteResult>(
        "DELETE",
        `/api/group/${encodeURIComponent(slug)}`,
      );
    },

    listFeatured(options = {}) {
      return call<FeaturedListResult>("GET", "/api/featured", {
        query: options,
      });
    },
    feature(raw) {
      return call<FeaturedWriteResult>("POST", "/api/featured", { body: raw });
    },
    unfeature(slug) {
      return call<DeleteResult>(
        "DELETE",
        `/api/featured/${encodeURIComponent(slug)}`,
      );
    },

    getInventory() {
      return call<InventoryResult>("GET", "/api/inventory");
    },
    patchInventory(raw) {
      return call<InventoryWriteResult>("PATCH", "/api/inventory", {
        body: raw,
      });
    },
    setInventory(raw) {
      return call<InventoryWriteResult>("PUT", "/api/inventory", { body: raw });
    },
    async inventoryMakeable({ staples, ...options } = {}) {
      const result = await call<MakeableResult>("GET", "/api/inventory/make", {
        query: {
          ...options,
          staples: staples === false ? 0 : undefined,
        },
      });
      /* An editor from before 41i ignores `feature` and answers the whole
       * scope: refuse that rather than pass it off as "lime drinks". */
      if (!Array.isArray(result.features)) {
        if ((options.feature?.length ?? 0) > 0) {
          throw new CurationError(
            "validation",
            `The editor at ${new URL(root).origin} predates featuring (41i) — update it, or run with --content-dir.`,
          );
        }
        return result;
      }
      /* The page on the editor that answered (41i, Di5). */
      return { ...result, link: absoluteLink(result.link, root) };
    },

    async holidayList(options = {}) {
      const result = await predatesHolidays(
        call<HolidayListResult>("GET", HOLIDAYS, { query: { ...options } }),
      );
      return { ...result, link: absoluteLink(result.link, root) };
    },
    async holidayGet(slug, options = {}) {
      const result = await predatesHolidays(
        call<HolidayGetResult>(
          "GET",
          `${HOLIDAYS}/${encodeURIComponent(slug)}`,
          { query: { ...options } },
        ),
      );
      return { ...result, link: absoluteLink(result.link, root) };
    },

    forShoppingList(list) {
      return createHttpBackend({ baseUrl, token, shoppingList: list });
    },
    listShoppingLists({ all } = {}) {
      return call<{ lists: ShoppingListSummary[] }>(
        "GET",
        "/api/shopping/lists",
        { query: all ? { all: "1" } : {} },
      );
    },
    createShoppingList(raw) {
      return call<ShoppingListResult>("POST", "/api/shopping/lists", {
        body: raw,
      });
    },
    editShoppingList(raw) {
      return call<ShoppingListResult>("PATCH", "/api/shopping/lists", {
        body: raw,
      });
    },
    getShopping({ store, asWritten } = {}) {
      return call<ShoppingViewResult>("GET", "/api/shopping", {
        query: { store, ...(asWritten ? { "as-written": "1" } : {}) },
      });
    },
    addToShopping(raw) {
      return call<ShoppingAddResult>("POST", "/api/shopping", { body: raw });
    },
    patchShopping(raw) {
      return call<ShoppingPatchResult>("PATCH", "/api/shopping", {
        body: raw,
      });
    },
    clearShopping(raw) {
      const { scope, list } =
        (raw as { scope?: string; list?: string } | undefined) ?? {};
      /* 50d: a DELETE has no body, so a raw `list` goes as the query. */
      return (
        (list
          ? createHttpBackend({ baseUrl, token, shoppingList: list })
          : null
        )?.clearShopping({ scope }) ??
        call<ShoppingClearResult>("DELETE", "/api/shopping", {
          query: { scope },
        })
      );
    },
    refreshShopping(raw) {
      const { dryRun, list } =
        (raw as { dryRun?: boolean; list?: string } | undefined) ?? {};
      return dryRun
        ? call<ShoppingRefreshResult>("GET", "/api/shopping/refresh", {
            query: list ? { list } : {},
          })
        : call<ShoppingRefreshResult>("POST", "/api/shopping/refresh", {
            body: list ? { list } : {},
          });
    },
    getShoppingSettings() {
      return call<ShoppingSettingsResult>("GET", "/api/shopping/settings");
    },
    updateShoppingSettings(raw) {
      return call<ShoppingSettingsResult>("PATCH", "/api/shopping/settings", {
        body: raw,
      });
    },
    decideShoppingMerge(raw) {
      return call<ShoppingMergeResult>("POST", "/api/shopping/merges", {
        body: raw,
      });
    },
    splitShoppingMerge(raw) {
      const id = (raw as { id?: string } | undefined)?.id ?? "";
      return call<ShoppingMergeResult>("DELETE", "/api/shopping/merges", {
        query: { id },
      });
    },
    listShoppingLayers() {
      return call<{ layers: ShoppingLayerListing[] }>(
        "GET",
        "/api/shopping/layers",
      );
    },
    addShoppingLayer(raw) {
      return call<ShoppingLayerResult>("POST", "/api/shopping/layers", {
        body: raw,
      });
    },
    setShoppingLayer(raw) {
      return call<ShoppingLayerResult>("PATCH", "/api/shopping/layers", {
        body: raw,
      });
    },
    removeShoppingLayer(raw) {
      const id = (raw as { id?: string } | undefined)?.id ?? "";
      return call<ShoppingLayerResult>("DELETE", "/api/shopping/layers", {
        query: { id },
      });
    },
    setShoppingLeaveOff(raw) {
      return call<ShoppingRuleResult>("POST", "/api/shopping/rules", {
        body: raw,
      });
    },
    setShoppingRule(raw) {
      return call<ShoppingRulesResult>("PATCH", "/api/shopping/rules", {
        body: raw,
      });
    },
    removeShoppingRule(raw) {
      return call<ShoppingRulesResult>("DELETE", "/api/shopping/rules", {
        body: raw,
      });
    },
    promoteShoppingLayer(raw) {
      return call<ShoppingRulesResult>("POST", "/api/shopping/layers/always", {
        body: raw,
      });
    },
    /*
     * 49b: the editor runs the job (`POST /api/shopping/merges/ask`); with
     * `wait` this follows `GET ?job=` once a second until it ends. A Ctrl-C
     * ends the follow: the job goes on in the editor.
     */
    async askShopping(input, { wait = false } = {}) {
      const started = await call<{ job: string; stored?: boolean }>(
        "POST",
        "/api/shopping/merges/ask",
        { body: input },
      );
      if (!wait) return { ...started, status: "running" as const };
      const { interruptibleSleep } = await import("../interrupt");
      for (;;) {
        const view = await call<{
          job: string;
          live: boolean;
          status: string;
          result?: ShoppingAskResult;
          error?: { code?: string; message?: string };
        }>("GET", "/api/shopping/merges/ask", {
          query: { job: started.job },
        });
        if (!view.live) {
          if (view.result) return { ...view.result, job: view.job };
          throw new UsageError(
            `Job ${view.job} ended ${view.status}${view.error?.message ? `: ${view.error.message}` : ""}.`,
          );
        }
        if (!(await interruptibleSleep(1_000))) {
          return { job: started.job, status: "running" as const };
        }
      }
    },

    /* 50b: "Tidy with the model", run and followed in the editor. */
    tidyModels() {
      return call<TidyModels>("GET", "/api/shopping/tidy/models");
    },
    async tidyShopping(input, { wait = false } = {}) {
      const started = await call<{ job: string; stored?: boolean }>(
        "POST",
        "/api/shopping/tidy",
        { body: input },
      );
      return wait
        ? followTidy(started.job)
        : { ...started, status: "running" as const };
    },
    async tidyRuns(options = {}) {
      if (options.run) {
        const one = await call<TidyRunView>(
          "GET",
          `/api/shopping/tidy/runs/${encodeURIComponent(options.run)}`,
        );
        return { runs: [one] };
      }
      return call<{ runs: TidyRunView[] }>("GET", "/api/shopping/tidy/runs");
    },
    decideTidySuggestion(id, action) {
      return call<TidyDecisionResult>(
        "POST",
        `/api/shopping/tidy/suggestions/${encodeURIComponent(id)}/${action}`,
        { body: {} },
      );
    },
    async askTidySuggestion(input, { wait = false } = {}) {
      const started = await call<{ job: string; stored?: boolean }>(
        "POST",
        `/api/shopping/tidy/suggestions/${encodeURIComponent(input.suggestion)}/ask`,
        {
          body: {
            note: input.note,
            ...(input.model ? { model: input.model } : {}),
          },
        },
      );
      return wait
        ? followTidy(started.job)
        : { ...started, status: "running" as const };
    },

    /* The route answers `{tags}`; the seam's shape is the bare list. */
    async listTags() {
      const { tags } = await call<{ tags: string[] }>("GET", "/api/tags");
      return tags;
    },

    listTerms(options = {}) {
      return call<TermListResult>("GET", TERMS, {
        query: {
          limit: options.limit,
          offset: options.offset,
          records: options.records ? 1 : undefined,
        },
      });
    },
    getTerm(slug) {
      return call<TermDetail>("GET", termPath(slug));
    },
    createTerm(raw) {
      return call<TermWriteResult>("POST", TERMS, { body: raw });
    },
    updateTerm(slug, raw) {
      return call<TermWriteResult>("PATCH", termPath(slug), { body: raw });
    },
    /* `setRecipeImage`'s shape (32c): a file as multipart, else JSON. */
    setTermImage(slug, input) {
      const path = termPath(slug, "image");
      if (input.file) {
        const form = new FormData();
        form.set("file", input.file, input.file.name);
        return call<TermImageResult>("PUT", path, { form });
      }
      return call<TermImageResult>("PUT", path, {
        body: input.url ? { url: input.url } : { clear: true },
      });
    },
    deleteTerm(slug, options = {}) {
      return call<TermDeleteResult>("DELETE", termPath(slug), {
        query: { unassign: options.unassign ? 1 : undefined },
      });
    },
    renameTerm(slug, raw) {
      return call<TermRenameResult>("POST", termPath(slug, "rename"), {
        body: raw,
      });
    },
    mergeTerm(slug, raw) {
      return call<TermMergeResult>("POST", termPath(slug, "merge"), {
        body: raw,
      });
    },
    assignTerm(slug, raw) {
      return call<TermAssignResult>("POST", termPath(slug, "assign"), {
        body: raw,
      });
    },

    reindex(contentType) {
      return call<ReindexResult>("POST", "/api/reindex", {
        body: contentType ? { contentType } : {},
      });
    },

    async migrateSlugs() {
      throw new UsageError(
        "migrate-slugs runs on a content directory, not over HTTP: unset RECIPE_API_URL and point CONTENT_DIRECTORY (or --content-dir) at the repo.",
      );
    },

    async health() {
      return withFixLinks(
        await call<HealthResult>("GET", "/api/content-health"),
        root,
      );
    },

    /*
     * The git seats (23d/D23). Every one is authenticated on the server, reads
     * included — a content repository's history names files, branches and
     * remotes, and is not public the way a recipe page is.
     */
    gitStatus(options = {}) {
      return call<SyncStatus>("GET", "/api/git/status", {
        query: { fetch: options.fetch ? 1 : undefined },
      });
    },
    gitLog(options = {}) {
      return call<GitLogResult>("GET", "/api/git/log", {
        query: { ...options },
      });
    },
    gitShow(hash, options = {}) {
      return call<ShowResult>(
        "GET",
        `/api/git/show/${encodeURIComponent(hash)}`,
        { query: { maxChars: options.maxChars } },
      );
    },
    gitFileAt(ref) {
      return call<FileAtResult>("GET", "/api/git/file", { query: { ...ref } });
    },
    gitDiff(options) {
      return call<DiffResult>("GET", "/api/git/diff", {
        query: { ...options },
      });
    },
    gitRevert(hash) {
      return call<GitWriteResult>("POST", "/api/git/revert", {
        body: { hash },
      });
    },
    gitRestore(ref) {
      return call<GitWriteResult>("POST", "/api/git/restore", { body: ref });
    },
    gitPush(options = {}) {
      return call<PushResult>("POST", "/api/git/push", { body: options });
    },
    gitFetch(options = {}) {
      return call<FetchResult>("POST", "/api/git/fetch", { body: options });
    },
    gitPull(options = {}) {
      return call<PullResult>("POST", "/api/git/pull", { body: options });
    },
    /* Only `remote` crosses the wire (GitSyncSchema): the server knows its mirrors. */
    gitSync(options = {}) {
      return call<SyncResult>("POST", "/api/git/sync", {
        body: options.remote ? { remote: options.remote } : {},
      });
    },

    /* The editor's job store (37c). */
    listJobs(options = {}) {
      return call<JobListResult>("GET", "/api/jobs", { query: { ...options } });
    },
    getJob(id, options = {}) {
      return call<JobView>("GET", `/api/jobs/${encodeURIComponent(id)}`, {
        query: { from: options.from },
      });
    },
    cancelJob(id) {
      return call<JobCancelResult>(
        "POST",
        `/api/jobs/${encodeURIComponent(id)}/cancel`,
      );
    },
    /* The editor starts it and answers at once: `status: "running"`. */
    retryJob(id, { fresh = false } = {}) {
      return call<JobRetryResult>(
        "POST",
        `/api/jobs/${encodeURIComponent(id)}/retry`,
        /* 39a: no body is a plain retry, as before. */
        fresh ? { body: { fresh: true } } : {},
      );
    },

    /*
     * The editor's agent (44c): the editor runs it (`POST /api/agent`) and
     * this follows `GET /api/agent/<id>`. A Ctrl-C ends the follow at once
     * (`cliSignal`), as `jobs log --follow` does: the run goes on in the
     * editor — `jobs cancel <id>` stops it.
     */
    async runAgent(input, { onProgress, pollMs } = {}) {
      const [{ followAgentRun, agentFollowMs }, { interruptibleSleep }] =
        await Promise.all([
          import("../../controller/agent/follow"),
          import("../interrupt"),
        ]);
      const started = await call<AgentStartResult>("POST", "/api/agent", {
        body: {
          prompt: input.prompt,
          ...(input.runId ? { runId: input.runId } : {}),
          ...(input.maxTurns ? { maxTurns: input.maxTurns } : {}),
          ...(input.newerWebTools ? { newerWebTools: true } : {}),
          ...(input.intent ? { intent: input.intent } : {}),
          /* 58d: the wishes as written; the editor checks them. */
          ...(input.wishes !== undefined ? { wishes: input.wishes } : {}),
          ...(input.compare !== undefined ? { compare: input.compare } : {}),
          /* 48b (Db9): the CLI writes as Claude Code does; the editor's
           * route holds a run's writes unless told not to. 51e: `--hold`
           * asks for the route's way. */
          hold: input.hold === true,
          ...(input.model ? { model: input.model } : {}),
        },
      });
      const every = pollMs ?? agentFollowMs();
      return followAgentRun(
        (from, transcriptFrom) =>
          call<AgentRunView>(
            "GET",
            `/api/agent/${encodeURIComponent(started.job)}`,
            { query: { from, transcriptFrom } },
          ),
        {
          ...(onProgress ? { onProgress } : {}),
          wait: () => interruptibleSleep(every),
        },
      );
    },

    /*
     * 51e: a review note on a run, kept by the editor beside it. An editor
     * from before 51e has no route: Next's own 404 page, said plainly.
     */
    async noteAgentRun(id, input) {
      try {
        return await call<AddReviewNoteResult>(
          "POST",
          `/api/agent/${encodeURIComponent(id)}/note`,
          { body: input },
        );
      } catch (error) {
        if (
          error instanceof CurationError &&
          error.code === "not_found" &&
          /^The editor answered 404/.test(error.message)
        ) {
          throw new CurationError(
            "not_found",
            `The editor at ${new URL(root).origin} predates review notes (51e) — update it (the workstation: pnpm workstation update).`,
          );
        }
        throw error;
      }
    },

    /* The server revalidated in the same request; there is nothing to report. */
    async afterWrite() {
      return undefined;
    },

    /* No LMDB environment was opened in this process. */
    async close() {},
  };
}

/** 65k: a remove's `variation.picks` as the route's `?pick=` text. */
function pickQuery(
  picks: Record<string, string> | string | undefined,
): string | undefined {
  if (picks === undefined) return undefined;
  if (typeof picks === "string") return picks;
  return Object.entries(picks)
    .map(([key, slug]) => `${key}:${slug}`)
    .join(",");
}
