/**
 * What a job can be (epic 37): kind → handler, so every surface starts a
 * job the same way (`runSpec`) and a retry is the spec run again (37c).
 *
 * A spec is JSON and holds what the job needs and nothing secret: the URL
 * or the pasted text (the store is local and gitignored, and Retry needs
 * the text), the caller's options, and — for a job that reads or writes
 * the corpus — the content directory and the commit author. No token, no
 * environment: the model, yt-dlp and the pacing are the running process's.
 *
 * A handler is given the caller's `CurationContext` when there is one (an
 * API route's revalidates the editor's caches); without one — a retry —
 * it builds a plain one from the spec.
 *
 * The handlers load their seats lazily, as the CLI's local backend does
 * (35q): a process pays for the page parsers only when it runs a job.
 */
import type { CurationContext } from "../curation/context";
import type {
  BatchPick,
  ImportBatchItem,
  ImportResult,
  ImportWriteOptions,
  UrlImport,
} from "../curation/importRecipe";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { FAILED_OUTCOMES } from "@discontent/cms/git/syncState";
import {
  CancelledError,
  UsageError,
  withJob,
  withWarnings,
} from "../curation/errors";
import type {
  ImportListOptions,
  ImportListResult,
  InspectListResult,
} from "../curation/importList";
import type { FillResult } from "../curation/fillRecipe";
import type { FillGroupsResult, GroupsDraft } from "../curation/fillGroups";
import type { ReadyDraft, ReadyProposal } from "../curation/readyToCook";
import type { ReadAllDraft, ReadAllResult } from "../readAll";
import type { LinkedScanResult } from "../curation/linkedImport";
import type { FormLinkedMode } from "../curation/linkedMode";
import type { NutritionBackfillResult } from "../curation/nutritionBackfill";
import type { BookIndexResult } from "../books/readIndexPage";
import type { DetectChoicesResult } from "../llm/detectChoices";
import type { GramsModelLine, GramsModelResult } from "../llm/gramsModel";
import type {
  NutritionModelAsk,
  NutritionModelResult,
} from "../llm/nutritionModel";
import type { EditResult, EditSpec } from "../llm/askEdit";
import type { ShoppingAskSpec } from "../llm/shoppingAsk";
import type { ShoppingTidySpec } from "../llm/shoppingTidy";
import type { ShoppingTidyResult } from "recipe-website-common/util/shoppingTidy";
import type { ShoppingAskResult } from "recipe-website-common/util/shoppingAsk";
import type { OutlineEntry } from "recipe-website-common/util/choiceOutline";
import type { InspectResult } from "../curation/inspect";
import type { ReindexResult } from "../curation/reindex";
import type { SyncResult } from "../curation/sync";
import type { RecipeActionState } from "../formImport";
import type { AgentJobResult } from "../agent/job";
import type { AgentIntentChoice } from "../agent/intents/guess";
import type { Wish } from "../agent/wishes";
import type { AskSpec } from "../agent/askComposer";
import type { LlmMode } from "../llm/mode";
import type { ModelChoice } from "../llm/modelChoice";
import type { AiTask } from "../llm/aiModels";
import type { JobContext } from "./context";
import {
  localModelBarred,
  withChosenModel,
  withClaudeRun,
} from "../llm/agentContext";
import {
  NOT_RETRIED_KINDS,
  batchOfSpec,
  batchRetryText,
  type JOB_KIND_NAMES,
} from "./listing";
import { jobsDirectory } from "./location";
import { redactUrlText } from "./log";
import type { StoredClip } from "./clips";
import type { StoredPhoto } from "./photos";
import { repoResource } from "./queue";
import type { ReadingCache } from "./readingCache";
import { startJob, withSurfacedWarnings, type RunJobOptions } from "./run";
import type { JobError, JobMeta, JobTier } from "./store";

/**
 * How an import reads (39a): `fresh` skips the kept reading (38c,
 * `readingCache.ts`) and a photo set's kept transcription (38-De5), and
 * still keeps what it reads. The seats never see it: the handlers take it
 * off the options.
 */
interface ReadOptions {
  fresh?: boolean;
  /**
   * 61a: which model reads it — `auto`, `local` or `claude` — when the
   * request says; unset, Settings' "AI model for imports" (`model.choose`).
   */
  model?: ModelChoice;
}

/** Where a corpus job reads and writes, and who it commits as. */
interface CorpusSpec {
  contentDirectory: string;
  author?: { name: string; email: string };
}

export type JobSpec =
  /** `recipes import <url>`, `/api/import {url}`, MCP `recipe_import`. */
  | (CorpusSpec & {
      kind: "import-url";
      url: string;
      options: ImportWriteOptions & ReadOptions & { llm?: LlmMode };
    })
  /** `recipes import --text`, `/api/import {text}`, MCP `recipe_import`. */
  | (CorpusSpec & {
      kind: "import-text";
      text: string;
      source?: string;
      options: ImportWriteOptions & ReadOptions;
    })
  /**
   * `recipes import --photo`, `/api/import` multipart, MCP `photos` (38e):
   * the photos stored in the job store at enqueue time (`storePhotos`),
   * named by their path there — never their bytes.
   */
  | (CorpusSpec & {
      kind: "import-photo";
      photos: StoredPhoto[];
      source?: string;
      options: ImportWriteOptions & ReadOptions & { photoAsImage?: boolean };
    })
  /** `recipes inspect`, `/api/inspect`, MCP `page_inspect`. */
  | {
      kind: "inspect";
      url: string;
      llm?: LlmMode;
      model?: ModelChoice;
      /** Db10, as the fills': a read-scoped token asked — never the Claude API. */
      noClaude?: true;
    }
  /**
   * A roundup's list (34f): CLI, API, MCP, the form's picker; with
   * `linked` (62a), the recipes a recipe page links to.
   */
  | (CorpusSpec & { kind: "inspect-list"; url: string; linked?: true })
  /**
   * `options` as the seat's schema parsed them (`ImportListOptionsSchema`).
   * 62m: with `options.links` there is no `url`; `batch` names the editor's
   * batch of links whose record the job writes as it goes (never set by
   * the CLI, MCP or HTTP).
   */
  | (CorpusSpec & {
      kind: "import-list";
      url?: string;
      options: ImportListOptions;
      batch?: string;
    })
  /**
   * The `/new-recipe` form's import: fills the form. Since 50e it may write
   * the recipes the page links to (its own commits) — only with the corpus
   * named and `linked` `auto`; the form's own recipe is never written.
   * 62a: `pick` (the form's) lists them, "already here" marked, and writes
   * nothing — the ticked ones are an `import-list` job of their own.
   */
  | (Partial<CorpusSpec> & {
      kind: "form-url";
      url: string;
      llm?: LlmMode;
      linked?: FormLinkedMode;
      /** 61a: the form's model control (Auto / Local / Claude). */
      model?: ModelChoice;
    })
  | { kind: "form-text"; text: string; source?: string; model?: ModelChoice }
  /** The form's Photo mode (38e): fills the form, writes nothing. */
  | { kind: "form-photo"; photos: StoredPhoto[]; model?: ModelChoice }
  /**
   * The "Save recipe" bookmark (`/new-recipe/clip`): `form-url` over the page
   * as the person had it open, stored in the job store when it arrived. The
   * page is never fetched; fills the form, writes nothing.
   */
  | (CorpusSpec & {
      kind: "form-clip";
      /** The address it is credited to (`clipAddress`). */
      url: string;
      clip: StoredClip;
      /** `auto` only when the person asked a model to read it. */
      llm: LlmMode;
      model?: ModelChoice;
    })
  /**
   * The form's "Import N selected" (36e's picker; a job since 37c): the
   * readings already in hand, written one commit each by
   * `importBatchPicks` — nothing is read again.
   */
  | (CorpusSpec & {
      kind: "form-batch";
      /** The video, or a pasted text's source. */
      url?: string;
      picks: BatchPick[];
      total: number;
      siblings?: { n: number; name?: string }[];
      commitNote: string;
      /**
       * A photo import's first photo, when "use the first photo as the
       * recipe's image" is ticked (38e review): each created recipe gets
       * it (`setPhotoAsImage`). A list, as every photo spec names its
       * photos, so the prune keeps it while this job remains.
       */
      photos?: StoredPhoto[];
    })
  /**
   * A full rebuild, or one type's (39b, epic 39 D2): `/api/reindex`, the
   * editor's `rebuildAllIndexes` (the banner, Maintenance, the `/git`
   * page's pulls and merges), `recipes reindex`, MCP `reindex`, and the
   * instance's own rebuild at start or after a foreign HEAD move. Waits in
   * the repository's line (`repo:`), then rebuilds under the write lock.
   */
  | (CorpusSpec & {
      kind: "reindex";
      contentType?: string;
      trigger: ReindexTrigger;
      /** Why the instance rebuilt by itself ("index version changed", …). */
      reason?: string;
      /**
       * Skip a full rebuild that finds the indexes fresh once it has the
       * line — HEAD and index version both current (39b review, L3): the
       * instance's own rebuilds always, a deploy's `POST /api/reindex?ifStale=1`.
       */
      ifStale?: boolean;
      /** Read only the records that changed, where that will do. */
      onlyChanged?: boolean;
    })
  /**
   * One sync with one mirror, on the workstation (39b; epic 28 D3): the
   * runner's (startup, a HEAD move, a ping, Sync now) and `/api/git/sync`'s.
   * Only a sync worth a look leaves a record (`syncWorthRecording`).
   */
  | (CorpusSpec & {
      kind: "git-sync";
      remote?: string;
      triggers: string[];
    })
  /**
   * The editor's agent (epic 44, 44c, E2): the person's ask, run by the
   * configured model with the curator's tools (`controller/agent/job.ts`).
   * `continues` is the run a follow-up carries on from — its transcript is
   * the history. Never retried (`NOT_RETRIED_KINDS`): ask again instead.
   */
  | (CorpusSpec & {
      kind: "agent";
      prompt: string;
      continues?: string;
      /** A lower turn budget than E3's 40 (`--max-turns`, `maxTurns`). */
      maxTurns?: number;
      /**
       * Claude's newer server web tools (46d, `--newer-web-tools`,
       * `newerWebTools`); a follow-up keeps its conversation's.
       */
      newerWebTools?: boolean;
      /** 48b: hold the run's writes for the person's review (the curator page). */
      hold?: boolean;
      /** 51b (D1): what the ask is for, or `auto` (`AgentJobSpec.intent`). */
      intent?: AgentIntentChoice;
      /** 48b: who answers, where the editor has both (`curatorModels`). */
      model?: "local" | "import" | "claude";
      /** 58d (D11): the wishes to run with, as written (`AgentJobSpec.wishes`). */
      wishes?: Wish[];
      /**
       * 62i: "Continue with Claude" — picks up `continues`, stopped on a
       * full GPU (`AgentJobSpec.pickUp`).
       */
      pickUp?: { follows?: string };
      /** 66e: the Build it panel's choices (`AgentJobSpec.built`). */
      built?: AskSpec;
      /** 68s: no model — `built` runs through the picker (`AgentJobSpec.picker`). */
      picker?: true;
    })
  /**
   * A recipe's gaps filled from its source (45b): the edit page's "Fill gaps
   * from the source", `recipes fill`, `POST /api/recipe/<slug>/fill`. Reads
   * the stored recipe and its source; writes nothing (the form's Save, or
   * `recipes update`, does).
   */
  | (CorpusSpec & {
      kind: "fill";
      slug: string;
      /** False: the source's values only, no estimate (`--no-estimate`). */
      estimate?: boolean;
      /**
       * What each step uses (47g): false, no model is asked (`--no-uses`);
       * true, a local model is asked too (`--uses`); unset, the Claude API
       * is and a local model is not (`usesModelAsked`).
       */
      uses?: boolean;
      /** True: steps that already store a `uses` are read too (`--all-uses`). */
      usesAll?: boolean;
      /** The edit page's "Re-read the page": read to compare, nothing estimated. */
      reread?: true;
      /** "Read it again with AI": the model reads the page over its data. */
      force?: true;
      /**
       * 61b: which model fills — the page re-read, the estimate, the uses —
       * `auto`, `local` or `claude`; unset, Settings' "AI model for other
       * tasks" (`model.choose`, once for the job).
       */
      model?: ModelChoice;
      /**
       * 61b review (Db10): a read-scoped token asked — Auto and Settings'
       * default never reach the Claude API.
       */
      noClaude?: true;
    })
  /**
   * 62n: "Add groups from the source" — the source page's ingredient and
   * step groups, read from its recipe card by code, else the model groups
   * the recipe's own lines from the page's text. Over the stored recipe
   * (`slug`, with the corpus: `recipes fill --groups`) or the lines a form
   * holds (`draft`: the edit page, the new-recipe form). Writes nothing.
   */
  | (Partial<CorpusSpec> & {
      kind: "fill-groups";
      slug?: string;
      draft?: GroupsDraft;
      /** 61b: Auto, Local or Claude for the model's part; unset, Settings' default. */
      model?: ModelChoice;
      /** 61b review (Db10): a read-scoped token asked — never the Claude API. */
      noClaude?: true;
    })
  /**
   * 65i: "Get ready to cook" — groups (the card, else the recipe's own
   * steps), step uses and the empty prep and cook times, proposed for the
   * cook view. Over the stored recipe (`slug`, with the corpus: `recipes
   * ready`, `POST /api/recipe/<slug>/ready`) or the lines a form holds
   * (`draft`). Writes nothing.
   */
  | (Partial<CorpusSpec> & {
      kind: "ready";
      slug?: string;
      draft?: ReadyDraft;
      /** 61b: Auto, Local or Claude; unset, Settings' "AI model for other tasks". */
      model?: ModelChoice;
      /** 61b review (Db10): a read-scoped token asked — never the Claude API. */
      noClaude?: true;
    })
  /**
   * "Read everything" on the edit page and the new-recipe form: the source
   * page, times, groups, step uses, grams, nutrition and tags, read over the
   * recipe as the form holds it (`draft`). Writes nothing: the form shows
   * each part's before and after, and accepting them is the write.
   */
  | (CorpusSpec & {
      kind: "read-all";
      /** The edit page's recipe; a new one has no address yet. */
      slug?: string;
      draft: ReadAllDraft;
      /** 61b: Auto, Local or Claude; unset, Settings' "AI model for other tasks". */
      model?: ModelChoice;
    })
  /**
   * The model looks for alternatives in a recipe's steps (46f): the edit
   * page's "Look for alternatives with the model". The steps as the form
   * holds them, as an outline (`choiceOutline`); one model call, nothing
   * read or written — the form offers what it finds as suggestions.
   */
  | {
      kind: "choices";
      slug: string;
      name?: string;
      outline: OutlineEntry[];
      /** 61b: Auto, Local or Claude; unset, Settings' default. */
      model?: ModelChoice;
    }
  /**
   * 51f: the edit page's "Ask the model for the rest", and `recipes grams
   * --model` — grams for the lines a paste and the bank left, one model
   * call a line with the gram bank as its reference table. Reads the bank,
   * writes nothing: the form marks each answer "≈ Model" until it is kept.
   */
  | (CorpusSpec & {
      kind: "grams";
      slug: string;
      lines: GramsModelLine[];
      /** 47i's choice: the local model (Claude without one), or Claude. */
      backend?: "local" | "claude";
      /** 61b: Auto, Local or Claude (wins over `backend`); unset, Settings' default. */
      model?: ModelChoice;
    })
  /**
   * 58b: the edit page's "Ask the model for the missing", and `recipes
   * nutrition --model` — nutrients per 100 g for an ingredient the
   * nutrition bank lacks, and a piece's weight for a counted line with
   * none, one model call an ingredient with the bank's nearest foods as its
   * reference table. Reads the bank, writes nothing: the edit page marks
   * each answer "≈ Model" until it is kept and saved by a click (D12).
   */
  | (CorpusSpec & {
      kind: "nutrition";
      slug: string;
      asks: NutritionModelAsk[];
      /** 47i's choice: the local model (Claude without one), or Claude. */
      backend?: "local" | "claude";
      /** 61b: Auto, Local or Claude (wins over `backend`); unset, Settings' default. */
      model?: ModelChoice;
    })
  /**
   * "Edit with AI" on the edit page (47i), and `recipes revise`: a request
   * ("remove the parentheses from the ingredients") or "Suggest step uses",
   * over the form's values as the spec holds them — one model call with no
   * tools, nothing read from the corpus, nothing written; the form shows
   * the checked change marked, and Save is the write.
   */
  | EditSpec
  /**
   * 49b: the shopping list's "same thing, different names" asked of a
   * model — a note on one proposal or merged row (`revise`), or "Look for
   * more with the model" (`find`). The list's lines as the spec holds them,
   * one call with no tools, nothing written: the page shows the checked
   * suggestion marked, and Accept is the write.
   */
  | ShoppingAskSpec
  /**
   * 50b: "Tidy with the model" — the list's rows and the recipes' steps as
   * the spec holds them, one model call, the structural check, and the run
   * kept (one commit); or one card asked again with a note.
   */
  | ShoppingTidySpec
  /**
   * 50e: `recipes linked --scan` — recipes already here, their source pages
   * read again for the recipes they link, those imported or linked and the
   * lines that make them rewritten (one commit per recipe; none in a dry run).
   */
  | (CorpusSpec & {
      kind: "linked-scan";
      slugs?: string[];
      limit?: number;
      dryRun?: boolean;
      llm?: LlmMode;
    })
  /**
   * 59b (Roger's c04): `recipes nutrition-backfill`, `/api/nutrition-backfill`
   * — the source pages' own labels for recipes with none: 58c's dry run, or
   * with `apply` written, one commit per 25, resumable from its record.
   */
  | (CorpusSpec & {
      kind: "nutrition-backfill";
      apply?: boolean;
      limit?: number;
      resume?: boolean;
      seed?: number;
    })
  /**
   * One photo of a paper cookbook's index page, read into that book's lines
   * (`/books`): one job and one commit a photo. `model` is always said, and
   * is the local one unless a person picked Claude for it.
   */
  | (CorpusSpec & {
      kind: "book-index";
      book: string;
      /** The book's title, for the job's label. */
      title: string;
      /** One: a list, as every photo spec names its photos (the prune). */
      photos: [StoredPhoto];
      model: Exclude<ModelChoice, "auto">;
    });

/** Who asked for a rebuild — the label says it. */
export type ReindexTrigger =
  /** `POST /api/reindex` (the HTTP backend, a deploy). */
  | "api"
  /** The editor's own pages: the banner, Maintenance, `/git`, Export. */
  | "editor"
  /** The CLI or the stdio MCP server (the local backend). */
  | "local"
  /** MCP over HTTP, in the editor. */
  | "mcp"
  /** The instance by itself: at start, or after a HEAD move it did not make. */
  | "instance";

export type JobKind = JobSpec["kind"];

/* `listing.ts`'s dependency-free list names every kind, and no other. */
type SameKinds<A, B> = [A] extends [B]
  ? [B] extends [A]
    ? true
    : never
  : never;
const KIND_LIST_MATCHES: SameKinds<JobKind, (typeof JOB_KIND_NAMES)[number]> =
  true;
void KIND_LIST_MATCHES;

/** What each kind answers. */
export interface JobResults {
  "import-url": ImportResult;
  "import-text": ImportResult;
  "import-photo": ImportResult;
  inspect: InspectResult;
  "inspect-list": InspectListResult;
  "import-list": ImportListResult;
  "form-url": RecipeActionState;
  "form-text": RecipeActionState;
  "form-photo": RecipeActionState;
  "form-clip": RecipeActionState;
  "form-batch": FormBatchResult;
  reindex: ReindexResult;
  "git-sync": SyncResult;
  agent: AgentJobResult;
  fill: FillResult;
  "fill-groups": FillGroupsResult;
  ready: ReadyProposal;
  "read-all": ReadAllResult;
  choices: DetectChoicesResult;
  grams: GramsModelResult;
  nutrition: NutritionModelResult;
  edit: EditResult;
  "shopping-merge": ShoppingAskResult;
  "shopping-tidy": ShoppingTidyResult;
  "linked-scan": LinkedScanResult;
  "nutrition-backfill": NutritionBackfillResult;
  "book-index": BookIndexResult;
}

/** What "Import N selected" answers: one row per pick. */
export interface FormBatchResult {
  recipes: ImportBatchItem[];
}

export type SpecOf<K extends JobKind> = Extract<JobSpec, { kind: K }>;

export interface JobEnv {
  /** The caller's context; a retry builds one from the spec. */
  ctx?: CurationContext;
  /** The job's log, signal, tier and id: what every seat takes as `job`. */
  job: JobContext;
  /** The job store it runs in: where its kept reading lives (38c). */
  dir?: string;
}

type Handler<K extends JobKind> = (
  spec: SpecOf<K>,
  env: JobEnv,
) => Promise<JobResults[K]>;

function contextFor(spec: CorpusSpec, ctx?: CurationContext): CurationContext {
  return (
    ctx ?? {
      contentDirectory: spec.contentDirectory,
      ...(spec.author ? { author: spec.author } : {}),
    }
  );
}

export const JOB_HANDLERS: { [K in JobKind]: Handler<K> } = {
  async "import-url"(spec, { ctx, job, dir }) {
    const { importAndCreate } = await import("../curation/importRecipe");
    const { fresh: _fresh, model: _model, ...options } = spec.options;
    void _fresh;
    void _model;
    return importAndCreate(contextFor(spec, ctx), spec.url, options, job, {
      cache: await importReadingCache(spec, dir, job),
    });
  },
  async "import-text"(spec, { ctx, job, dir }) {
    const { importFromText } = await import("../curation/importRecipe");
    const { fresh: _fresh, model: _model, ...options } = spec.options;
    void _fresh;
    void _model;
    return importFromText(
      contextFor(spec, ctx),
      {
        text: spec.text,
        ...(spec.source ? { source: spec.source } : {}),
        ...options,
      },
      job,
      { cache: await importReadingCache(spec, dir, job) },
    );
  },
  async "import-photo"(spec, { ctx, job, dir }) {
    const { importFromPhotos } = await import("../curation/importPhoto");
    const { fresh, model: _model, ...options } = spec.options;
    void _model;
    return importFromPhotos(
      contextFor(spec, ctx),
      {
        photos: spec.photos,
        ...(spec.source ? { source: spec.source } : {}),
        ...options,
      },
      job,
      {
        ...(dir ? { dir } : {}),
        ...(fresh ? { fresh: true } : {}),
        /* 38c's kept reading, keyed by the transcription: a `--pick` after
         * a several-recipe refusal reads neither the photo nor the text again. */
        cacheFor: (text) =>
          importReadingCache(
            {
              kind: "import-text",
              contentDirectory: spec.contentDirectory,
              text,
              ...(spec.source ? { source: spec.source } : {}),
              options: spec.options,
            },
            dir,
            job,
            { photo: true },
          ),
      },
    );
  },
  async inspect(spec, { job }) {
    const { inspectUrl } = await import("../curation/inspect");
    return inspectUrl(spec.url, spec.llm ? { llm: spec.llm } : {}, job);
  },
  async "inspect-list"(spec, { ctx, job }) {
    const { inspectList } = await import("../curation/importList");
    return inspectList(
      contextFor(spec, ctx),
      spec.url,
      { job },
      spec.linked ? { linked: true } : {},
    );
  },
  async "import-list"(spec, { ctx, job, dir }) {
    const { importList } = await import("../curation/importList");
    const { model: _model, ...options } = spec.options;
    void _model;
    /* 62m: a batch's chunk writes the batch's record as it goes. */
    const sink = spec.batch
      ? (await import("../curation/linkBatchStore")).linkBatchSink(
          dir ?? jobsDirectory(),
          spec.batch,
          job.jobId,
        )
      : undefined;
    return importList(contextFor(spec, ctx), spec.url, options, {
      job,
      ...(sink ? { sink } : {}),
    });
  },
  async "form-url"(spec, { ctx, job }) {
    const { reduceRecipeImport } = await import("../formImport");
    const { contentDirectory, author } = spec;
    return reduceRecipeImport(null, spec.url, spec.llm, job, {
      ...(contentDirectory
        ? {
            ctx: contextFor(
              { contentDirectory, ...(author ? { author } : {}) },
              ctx,
            ),
          }
        : {}),
      ...(spec.linked ? { linked: spec.linked } : {}),
    });
  },
  async "form-text"(spec, { job }) {
    const { reduceTextImport } = await import("../formImport");
    return reduceTextImport(null, spec.text, spec.source, job);
  },
  async "form-photo"(spec, { job, dir }) {
    const { reducePhotoImport } = await import("../formImport");
    return reducePhotoImport(null, spec.photos, job, {
      ...(dir ? { dir } : {}),
    });
  },
  async "form-clip"(spec, { ctx, job, dir }) {
    const { reduceClipImport } = await import("../formImport");
    const { readClipFile } = await import("./clips");
    return reduceClipImport(
      spec.url,
      await readClipFile(dir ?? jobsDirectory(), spec.clip),
      spec.llm,
      job,
      { ctx: contextFor(spec, ctx), linked: "pick" },
    );
  },
  async "form-batch"(spec, { ctx, job, dir }) {
    const { importBatchPicks } = await import("../curation/importRecipe");
    const { checkedPickLabels } = await import("../curation/pageLabel");
    const corpus = contextFor(spec, ctx);
    const recipes = await importBatchPicks(
      corpus,
      /* 59b: the picks come from the browser, so a label is checked
       * against its page (the form's own reading of it) before it is kept. */
      await checkedPickLabels(spec.picks, {
        url: spec.url,
        contentDirectory: corpus.contentDirectory,
        job,
      }),
      {
        total: spec.total,
        ...(spec.siblings ? { siblings: spec.siblings } : {}),
        commitNote: spec.commitNote,
        allowPartial: true,
      },
      job,
    );
    const photo = spec.photos?.[0];
    if (!photo) return { recipes };
    /* 38e review: the photo as each created recipe's image (De7). */
    const { setPhotoAsImage } = await import("../curation/importPhoto");
    const withImages: ImportBatchItem[] = [];
    for (const item of recipes) {
      if (item.status !== "imported" || !item.slug) {
        withImages.push(item);
        continue;
      }
      const warnings = await setPhotoAsImage(corpus, [item.slug], photo, {
        ...(dir ? { dir } : {}),
        job,
      });
      withImages.push(
        warnings.length > 0
          ? { ...item, warnings: [...(item.warnings ?? []), ...warnings] }
          : item,
      );
    }
    return { recipes: withImages };
  },
  async reindex(spec, { ctx, job }) {
    const [
      { reindex, freshIndexes },
      {
        withRepoSlot,
        reindexQueueWaitMs,
        REINDEX_QUEUE_WAIT_MS,
        REINDEX_INSTANCE_QUEUE_WAIT_MS,
      },
    ] = await Promise.all([import("../curation/reindex"), import("./repo")]);
    const corpus = contextFor(spec, ctx);
    const instance = spec.trigger === "instance";
    return withRepoSlot(
      corpus.contentDirectory,
      job,
      async () => {
        /*
         * L3: the rebuild ahead of this one in line (the start-time one, a
         * deploy's) may have done the work already.
         */
        if ((instance || spec.ifStale) && !spec.contentType) {
          const fresh = await freshIndexes(corpus.contentDirectory);
          if (fresh) {
            job.log.info(
              "reindex.skip",
              `already fresh: built from ${fresh.head.slice(0, 7)}, index version ${fresh.version}`,
            );
            return { rebuilt: [], skipped: "fresh" as const };
          }
        }
        return reindex(corpus, spec.contentType, {
          job,
          onlyChanged: spec.onlyChanged,
        });
      },
      /* M2: a person's rebuild answers `busy` rather than wait out a sync. */
      {
        maxWaitMs: reindexQueueWaitMs(
          instance ? REINDEX_INSTANCE_QUEUE_WAIT_MS : REINDEX_QUEUE_WAIT_MS,
        ),
      },
    );
  },
  async "git-sync"(spec, { job }) {
    const [{ runMirrorSync }, { withRepoSlot }] = await Promise.all([
      import("../instance/start"),
      import("./repo"),
    ]);
    return withRepoSlot(spec.contentDirectory, job, async () => {
      /* A sync runs to its end once it starts: the line is the cancel point. */
      await job.beyondCancel?.(
        "the sync has begun: fetch, merge and push run to their end",
      );
      return runMirrorSync(
        spec.contentDirectory,
        spec.remote,
        job,
        spec.triggers,
      );
    });
  },
  async "linked-scan"(spec, { ctx, job }) {
    const { scanLinked } = await import("../curation/linkedImport");
    return scanLinked(
      contextFor(spec, ctx),
      {
        ...(spec.slugs ? { slugs: spec.slugs } : {}),
        ...(spec.limit !== undefined ? { limit: spec.limit } : {}),
        ...(spec.dryRun ? { dryRun: true } : {}),
        ...(spec.llm ? { llm: spec.llm } : {}),
      },
      job,
    );
  },
  async "nutrition-backfill"(spec, { ctx, job }) {
    const { nutritionBackfill } = await import("../curation/nutritionBackfill");
    return nutritionBackfill(
      contextFor(spec, ctx),
      {
        ...(spec.apply ? { apply: true } : {}),
        ...(spec.limit !== undefined ? { limit: spec.limit } : {}),
        ...(spec.resume ? { resume: true } : {}),
        ...(spec.seed !== undefined ? { seed: spec.seed } : {}),
      },
      job,
    );
  },
  async "book-index"(spec, { ctx, job, dir }) {
    const { readIndexPhoto } = await import("../books/readIndexPage");
    return readIndexPhoto(
      contextFor(spec, ctx),
      { book: spec.book, photo: spec.photos[0] },
      job,
      dir ? { dir } : {},
    );
  },
  async fill(spec, { ctx, job }) {
    const { fillRecipe } = await import("../curation/fillRecipe");
    return fillRecipe(
      contextFor(spec, ctx),
      spec.slug,
      {
        ...(spec.estimate === false ? { estimate: false } : {}),
        ...(typeof spec.uses === "boolean" ? { uses: spec.uses } : {}),
        ...(spec.usesAll === true ? { usesAll: true } : {}),
        ...(spec.reread === true ? { reread: true } : {}),
        ...(spec.force === true ? { llm: "force" as const } : {}),
      },
      job,
    );
  },
  async "fill-groups"(spec, { ctx, job }) {
    const { fillGroups, readGroups } = await import("../curation/fillGroups");
    if (spec.draft) return readGroups(spec.draft, {}, job);
    if (!spec.slug || !spec.contentDirectory) {
      throw new Error("fill-groups needs a draft, or a slug and its corpus.");
    }
    return fillGroups(
      contextFor(
        {
          contentDirectory: spec.contentDirectory,
          ...(spec.author ? { author: spec.author } : {}),
        },
        ctx,
      ),
      spec.slug,
      {},
      job,
    );
  },
  async ready(spec, { ctx, job }) {
    const { readyToCook } = await import("../curation/readyToCook");
    if (spec.draft) return readyToCook({ draft: spec.draft }, {}, job);
    if (!spec.slug || !spec.contentDirectory) {
      throw new Error("ready needs a draft, or a slug and its corpus.");
    }
    return readyToCook(
      {
        ctx: contextFor(
          {
            contentDirectory: spec.contentDirectory,
            ...(spec.author ? { author: spec.author } : {}),
          },
          ctx,
        ),
        slug: spec.slug,
      },
      {},
      job,
    );
  },
  async "read-all"(spec, { ctx, job }) {
    const { readAll } = await import("../readAll");
    return readAll(
      contextFor(spec, ctx),
      spec.draft,
      spec.slug ? { slug: spec.slug } : {},
      job,
    );
  },
  async choices(spec, { job }) {
    const { detectChoices } = await import("../llm/detectChoices");
    return detectChoices(spec.name, spec.outline, { job });
  },
  async grams(spec, { ctx, job }) {
    const { askGrams } = await import("../llm/gramsModel");
    const { chosenEditModel, editModelFor } = await import("../llm/askEdit");
    const { readGramsBank } = await import("../curation/conversions");
    const { gramsTableOf } =
      await import("recipe-website-common/util/gramsBank");
    /* 61b: the job's `model.choose`, else 47i's rule as before. */
    const chosen = chosenEditModel() ?? editModelFor(spec.backend);
    const table = gramsTableOf(await readGramsBank(contextFor(spec, ctx)));
    return askGrams(spec.lines, {
      ...("config" in chosen ? { config: chosen.config } : {}),
      table,
      job,
    });
  },
  async nutrition(spec, { ctx, job }) {
    const { askNutrition } = await import("../llm/nutritionModel");
    const { chosenEditModel, editModelFor } = await import("../llm/askEdit");
    const { readNutritionBankChecked } =
      await import("../curation/conversions");
    const { nutritionTableOfBank } =
      await import("recipe-website-common/util/nutritionBank");
    /* 61b: the job's `model.choose`, else 47i's rule as before. */
    const chosen = chosenEditModel() ?? editModelFor(spec.backend);
    const table = nutritionTableOfBank(
      await readNutritionBankChecked(contextFor(spec, ctx)),
    );
    return askNutrition(spec.asks, {
      ...("config" in chosen ? { config: chosen.config } : {}),
      table,
      job,
    });
  },
  async edit(spec, { job }) {
    const { runEdit } = await import("../llm/askEdit");
    return runEdit(spec, { job });
  },
  async "shopping-merge"(spec, { job }) {
    const { runShoppingAsk } = await import("../llm/shoppingAsk");
    return runShoppingAsk(spec, { job });
  },
  async "shopping-tidy"(spec, { ctx, job }) {
    const { runShoppingTidy } = await import("../llm/shoppingTidy");
    return runShoppingTidy(spec, { job, ctx: contextFor(spec, ctx) });
  },
  async agent(spec, { ctx, job, dir }) {
    const { runAgentJob } = await import("../agent/job");
    return runAgentJob(spec, {
      ctx: contextFor(spec, ctx),
      job,
      dir: dir ?? jobsDirectory(),
    });
  },
};

/**
 * The kept reading of an import job (38c, `readingCache.ts`): keyed by the
 * spec's reading half, the model and the reading version — `undefined`
 * when no model will read (none configured, or `off`), or with no store.
 * The spec's `fresh` (39a) is not in the key: it skips the read only.
 */
async function importReadingCache(
  spec: SpecOf<"import-url"> | SpecOf<"import-text">,
  dir: string | undefined,
  job: JobContext,
  /** More of the key: 38e's `{photo: true}` (its warnings name the photo). */
  extra: Record<string, unknown> = {},
): Promise<ReadingCache<UrlImport> | undefined> {
  const mode =
    spec.kind === "import-url" ? (spec.options.llm ?? "auto") : "force";
  if (!dir || mode === "off") return undefined;
  /* 58h (Dh2): the model that will read — a Claude run's Claude, never a
   * local model's reading kept from another import. */
  const { importLlmConfig } = await import("../llm/importWithLlm");
  const config = importLlmConfig();
  if (!config) return undefined;
  const { readingCache, readingKey, readingVersion } =
    await import("./readingCache");
  const key = readingKey({
    version: await readingVersion(),
    model: config.model,
    api: config.api,
    server: config.url,
    ...(spec.kind === "import-url"
      ? { url: spec.url }
      : { text: spec.text, source: spec.source }),
    mode,
    asOne: spec.options.asOne === true,
    ...extra,
  });
  return readingCache<UrlImport>(dir, key, {
    job: job.jobId,
    fresh: spec.options.fresh === true,
  });
}

/**
 * The form's import answers its failures as a state — a `message` and no
 * recipe — rather than throwing, because the form shows them. Its job is
 * `failed` all the same (the state is still returned to the form).
 */
function formFailure(state: RecipeActionState): JobError | undefined {
  if (!state.message || state.recipe || state.recipes?.length) {
    return undefined;
  }
  return { code: "import_failed", message: state.message };
}

/**
 * A sync answers its expected failures as an `outcome` (epic 28 D3), never a
 * throw. On `/jobs` the ones a person must look at are `failed`; `raced` and
 * `busy` retry by themselves, so they are `done`.
 */
function syncFailure(result: SyncResult): JobError | undefined {
  if (!FAILED_OUTCOMES.includes(result.outcome)) return undefined;
  return {
    code: result.outcome,
    message: result.message ?? `the sync ended ${result.outcome}`,
  };
}

/** Kinds whose result can be a failure (`runJob`'s `failureOf`). */
const JOB_FAILURES: {
  [K in JobKind]?: (result: JobResults[K]) => JobError | undefined;
} = {
  "form-url": formFailure,
  "form-text": formFailure,
  "form-photo": formFailure,
  "form-clip": formFailure,
  "git-sync": syncFailure,
  /* 44c: a run the model's failure ended (a budget's end is `done`). */
  agent: (result) =>
    result.stopReason === "error"
      ? {
          code: "agent_failed",
          message: result.error ?? "the agent stopped on an error",
        }
      : undefined,
};

/**
 * Whether a finished sync is worth a row on `/jobs` (Db7 as amended by the
 * 39b review, L2): it **merged** commits in from the mirror, or it needs a
 * look — a failure (`conflict`, `mirror_dirty`, `unreachable`, `blocked`,
 * `error`), a refused push (`raced`), or a merge that gave up on the write
 * lock (`busy` with a failed merge step: the mirror's commits are still
 * waiting). Everything else leaves no record: a try that failed just as the
 * one before it (a mirror switched off is asked every quarter of an hour), a
 * sync that only pushed —
 * every editor commit on the workstation is one, then the mirror's ping
 * after it finds nothing — or found nothing, or lost the sync lock to
 * another process's sync (`busy` before any step; that one records its
 * own). A row each would push imports out of the store's 300; the sync's
 * own state (`.git/discontent-sync.json`, the Mirrors card) still records
 * every attempt.
 */
export function syncWorthRecording(result: SyncResult): boolean {
  if (result.pulled > 0) return true;
  if (result.repeated) return false;
  if (FAILED_OUTCOMES.includes(result.outcome)) return true;
  if (result.outcome === "raced") return true;
  if (result.outcome === "busy") {
    return result.steps.some(
      (entry) => entry.step === "merge" && entry.status === "failed",
    );
  }
  return false;
}

/**
 * Kinds whose finished job may leave no record (`runJob`'s `discardIf`,
 * 39b): a sync not worth a row (`syncWorthRecording`).
 */
const JOB_DISCARDS: {
  [K in JobKind]?: (result: JobResults[K]) => boolean;
} = {
  "git-sync": (result) => !syncWorthRecording(result),
};

/** "www.example.com/pies/apple": a URL as a list names it. */
function shortUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const v = parsed.searchParams.get("v");
    return `${parsed.hostname.replace(/^www\./, "")}${parsed.pathname.replace(/\/$/, "")}${v ? `?v=${v}` : ""}`;
  } catch {
    return url;
  }
}

/** 62m: "3 pasted links: sallysbakingaddiction.com/…, …". */
function pastedLinksLabel(links: readonly string[]): string {
  const shown = links.slice(0, 2).map(shortUrl).join(", ");
  return `${links.length} pasted link${links.length === 1 ? "" : "s"}: ${shown}${links.length > 2 ? ", …" : ""}`;
}

function pastedLabel(text: string, source?: string): string {
  return `pasted text (${text.length} chars${source ? `, from ${shortUrl(source)}` : ""})`;
}

/** "photo card.jpg", "2 photos: card-1.jpg, card-2.jpg" (38e). */
function photoLabel(photos: readonly StoredPhoto[]): string {
  const names = photos.map((photo) => photo.name).join(", ");
  return photos.length === 1
    ? `photo ${names}`
    : `${photos.length} photos: ${names}`;
}

/** What a person reads for a job in a list. */
export function jobLabel(spec: JobSpec): string {
  switch (spec.kind) {
    case "import-text":
    case "form-text":
      return pastedLabel(spec.text, spec.source);
    case "import-photo":
    case "form-photo":
      return photoLabel(spec.photos);
    case "form-clip":
      return `${shortUrl(spec.url)} (from your browser)`;
    case "form-batch": {
      const picks = `${spec.picks.length} of ${spec.total} recipes`;
      return spec.url ? `${picks} from ${shortUrl(spec.url)}` : picks;
    }
    case "reindex": {
      const what = spec.contentType
        ? `rebuild the ${spec.contentType} index`
        : "rebuild every index";
      return `${what} (${spec.reason ?? REINDEX_TRIGGER_TEXT[spec.trigger]})`;
    }
    case "git-sync":
      return `sync with ${spec.remote ?? "the upstream"} (${spec.triggers.join(", ") || "manual"})`;
    case "agent":
      /* 62i: a pick-up asks its stopped run's ask again, on Claude. */
      return spec.pickUp
        ? agentLabel(spec.prompt, false).replace(
            /^ask: /,
            "continue with Claude: ",
          )
        : agentLabel(spec.prompt, spec.continues !== undefined);
    case "linked-scan":
      return `scan ${spec.slugs?.length ? spec.slugs.join(", ") : "every recipe"} for linked recipes${spec.dryRun ? " (dry run)" : ""}`;
    case "import-list":
      return spec.options.links
        ? pastedLinksLabel(spec.options.links)
        : shortUrl(spec.url ?? "");
    case "nutrition-backfill":
      return spec.apply
        ? `add the source pages' nutrition labels${spec.limit !== undefined ? ` (at most ${spec.limit} pages)` : ""}${spec.resume ? ", resumed" : ""}`
        : `read ${spec.limit ?? 40} source pages' nutrition labels (dry run)`;
    case "book-index":
      return `index page ${spec.photos[0].name} of ${spec.title}`;
    case "fill":
      if (spec.reread) {
        return `re-read the page of ${spec.slug}${spec.force ? " with AI" : ""}`;
      }
      return `fill ${spec.slug} from its source${spec.estimate === false ? " (no estimate)" : ""}${spec.uses === false ? " (no uses)" : ""}`;
    case "fill-groups":
      return spec.slug
        ? `add groups to ${spec.slug} from its source`
        : `add groups from ${shortUrl(spec.draft?.url ?? "")}`;
    case "ready":
      return spec.slug
        ? `get ${spec.slug} ready to cook`
        : `get ${spec.draft?.name?.trim() || "a recipe"} ready to cook`;
    case "read-all":
      return `read everything about ${spec.slug ?? (spec.draft.name?.trim() || "a new recipe")}`;
    case "choices":
      return `look for alternatives in ${spec.slug}`;
    case "grams":
      return `weigh ${spec.lines.length} line${spec.lines.length === 1 ? "" : "s"} of ${spec.slug} in grams${spec.backend === "claude" ? " (Claude)" : ""}`;
    case "nutrition":
      return `look up nutrition for ${spec.asks.length} ingredient${spec.asks.length === 1 ? "" : "s"} of ${spec.slug}${spec.backend === "claude" ? " (Claude)" : ""}`;
    case "edit":
      return spec.task === "uses"
        ? `suggest what each step of ${spec.slug} uses`
        : `edit ${spec.slug}: ${agentLabel(spec.request ?? "", false).replace(/^ask: /, "")}${spec.backend === "claude" ? " (Claude)" : ""}`;
    case "shopping-merge":
      /* No target: a "Look for more" job from before b06 (50 confirm). */
      return !spec.target
        ? `look for more merges on the shopping list${spec.backend === "claude" ? " (Claude)" : ""}`
        : `ask about ${(spec.target?.rows ?? []).map((row) => row.name).join(" + ")}: ${agentLabel(spec.note ?? "", false).replace(/^ask: /, "")}${spec.backend === "claude" ? " (Claude)" : ""}`;
    case "shopping-tidy":
      return spec.task === "revise"
        ? `ask again about "${spec.revise?.suggestion.title ?? "a suggestion"}": ${agentLabel(spec.revise?.note ?? "", false).replace(/^ask: /, "")} (${spec.model})`
        : `tidy the shopping list with ${spec.model} (${spec.on === "original" ? "the original" : "the current list"})`;
    default:
      return shortUrl(spec.url);
  }
}

/** How much of an ask a list shows. */
const AGENT_LABEL_CHARS = 80;

/**
 * `ask: "find three vegetarian dinners…"`, or `follow-up: "…"` (44c): the
 * prompt, one line, cut, with any secret-looking environment value or URL
 * credential taken out (the log's redaction).
 */
export function agentLabel(prompt: string, followUp: boolean): string {
  const line = redactUrlText(prompt).replace(/\s+/g, " ").trim();
  const cut =
    line.length > AGENT_LABEL_CHARS
      ? `${line.slice(0, AGENT_LABEL_CHARS - 1)}…`
      : line;
  return `${followUp ? "follow-up" : "ask"}: "${cut}"`;
}

const REINDEX_TRIGGER_TEXT: Record<ReindexTrigger, string> = {
  api: "the API",
  editor: "the editor",
  local: "CLI or MCP",
  mcp: "MCP",
  instance: "by itself",
};

/**
 * Roundup lists and `--all` batches wait behind a person's single import
 * (D4); everything else is `interactive`.
 */
export function jobTier(spec: JobSpec): JobTier {
  if (spec.kind === "import-list") return "batch";
  /* 39b: what nobody is waiting on — a sync, the instance's own rebuild. */
  if (spec.kind === "git-sync") return "batch";
  if (spec.kind === "reindex" && spec.trigger === "instance") return "batch";
  /* 59b: an hour of pages nobody is waiting on — a person's import first. */
  if (spec.kind === "nutrition-backfill") return "batch";
  /* A book's index is many pages, and slow: a person's import goes first. */
  if (spec.kind === "book-index") return "batch";
  if (
    (spec.kind === "import-url" ||
      spec.kind === "import-text" ||
      spec.kind === "import-photo") &&
    spec.options.all
  ) {
    return "batch";
  }
  return "interactive";
}

/** The resources a kind may take (D4; 37b acquires them step by step). */
export function jobResources(spec: JobSpec): string[] {
  switch (spec.kind) {
    case "import-text":
    case "form-text":
      return ["gpu", "site"];
    /* The vision model, then the text model; the photo is no download. */
    case "import-photo":
    case "form-photo":
    /* The page came with it: nothing is fetched. */
    case "form-clip":
      return ["gpu"];
    /* An index photo: a local model takes the GPU's line, Claude none. */
    case "book-index":
      return spec.model === "claude" ? [] : ["gpu"];
    /* 46f: one model call over the form's outline, nothing fetched. */
    case "choices":
      return spec.model === "claude" ? [] : ["gpu"];
    /* 47i: a local model's call takes the GPU line; the Claude API none. */
    case "edit":
    /* 51f: the same, for a line's grams. */
    case "grams":
    /* 58b: the same, for an ingredient's nutrition. */
    case "nutrition":
    /* 49b: the same, for the shopping list's asks. */
    case "shopping-merge":
      return spec.model === "claude" ||
        (spec.backend === "claude" && spec.model === undefined)
        ? []
        : ["gpu"];
    /* 50b: a local model's tidy takes the GPU's line; Claude none. */
    case "shopping-tidy":
      return spec.model === "claude" ? [] : ["gpu"];
    case "inspect-list":
    /* The picks' pictures: the readings are in hand. */
    case "form-batch":
    /* 59b: source pages, one site at a time; no model, no video. */
    case "nutrition-backfill":
      return ["site"];
    /* 39b: the repository's line, held for the whole job. */
    case "reindex":
    case "git-sync":
      return [repoResource(spec.contentDirectory)];
    default:
      return ["gpu", "ytdlp", "site"];
  }
}

/**
 * 61a: the kinds whose model reads an import, the `model` each spec asks
 * for (unset: Settings' default), whether a model may read at all (`llm:
 * "off"` reads with none, so nothing is chosen) and whether it reads a
 * photo. Undefined for every other kind.
 */
export function importModelAsk(spec: JobSpec):
  | {
      choice?: ModelChoice;
      reads: boolean;
      vision: boolean;
      noClaude?: true;
    }
  | undefined {
  switch (spec.kind) {
    case "import-url":
      return {
        choice: spec.options.model,
        reads: spec.options.llm !== "off",
        vision: false,
      };
    case "import-text":
      return { choice: spec.options.model, reads: true, vision: false };
    case "import-photo":
      return { choice: spec.options.model, reads: true, vision: true };
    case "inspect":
      return {
        choice: spec.model,
        reads: spec.llm !== "off",
        vision: false,
        ...(spec.noClaude ? { noClaude: true as const } : {}),
      };
    case "import-list":
      return {
        choice: spec.options.model,
        reads: spec.options.llm !== "off",
        vision: false,
      };
    case "form-url":
    case "form-clip":
      return { choice: spec.model, reads: spec.llm !== "off", vision: false };
    case "form-text":
      return { choice: spec.model, reads: true, vision: false };
    case "form-photo":
    case "book-index":
      return { choice: spec.model, reads: true, vision: true };
    /* 50e's scan imports linked recipes: Settings' default, as an import. */
    case "linked-scan":
      return { reads: spec.llm !== "off", vision: false };
    default:
      return undefined;
  }
}

/**
 * Run an import kind's work with its model chosen (61a): the request's
 * `model`, else Settings' "AI model for imports", decided by `modelFor` as
 * one `model.choose` step — then `importLlmConfig` and `visionConfig`
 * answer that model for the whole job. Once per job: a roundup's items
 * read with the model chosen at its start. Any other kind runs as it was.
 */
async function withImportModel<T>(
  spec: JobSpec,
  job: JobContext,
  work: () => Promise<T>,
): Promise<T> {
  const asked = importModelAsk(spec);
  if (!asked?.reads) return work();
  const [
    { aiModels, chooseModel, chosenOf },
    { readImportModelSetting },
    { visionConfig },
  ] = await Promise.all([
    import("../llm/aiModels"),
    import("../llm/importModelSetting"),
    import("../llm/vision"),
  ]);
  /* No model at all here (CI, a bare checkout), and none named: nothing to
   * choose — the import runs as it did before 61a, with no step. */
  if (!asked.choice || asked.choice === "auto") {
    const models = aiModels();
    if (
      !models.local.available &&
      !models.claude.available &&
      !localModelBarred()
    ) {
      return work();
    }
  }
  const choice = asked.choice ?? (await readImportModelSetting());
  /* Db10: barred after the check above, so a Claude-only editor (the Pi)
   * reads a read token's page with no model, not with its own, Claude. */
  const barred = asked.noClaude
    ? (await import("../llm/taskModel")).withoutClaude(aiModels())
    : undefined;
  const decision = await chooseModel("import", choice, {
    explicit: asked.choice !== undefined,
    job,
    ...(barred ? { models: barred } : {}),
    ...(asked.vision
      ? { vision: true, localVision: () => visionConfig() }
      : {}),
  });
  /* 62b: Auto's local model carries its Claude, should the GPU be full at
   * the load (`switchToClaude`, a second `model.choose` step). */
  return withChosenModel(chosenOf(decision, job), work);
}

/**
 * 61b: the other AI tasks' kinds — the task, and the `model` each spec
 * asks for (unset: Settings' "AI model for other tasks"). A stored spec's
 * `backend: "claude"` (47i's) reads as an explicit Claude (Db5); Tidy's
 * `model` may name one of its local models (`tidyModelAsk`). Undefined for
 * every other kind.
 */
export function taskModelAsk(
  spec: JobSpec,
): { task: AiTask; choice?: ModelChoice; noClaude?: boolean } | undefined {
  const fromBackend = (
    model: ModelChoice | undefined,
    backend: "local" | "claude" | undefined,
  ): ModelChoice | undefined =>
    model ?? (backend === "claude" ? "claude" : undefined);
  switch (spec.kind) {
    case "fill":
      return {
        task: "fill",
        choice: spec.model,
        ...(spec.noClaude ? { noClaude: true } : {}),
      };
    /* 62n: the fill's model reads the groups the card does not give. */
    case "fill-groups":
      return {
        task: "fill",
        choice: spec.model,
        ...(spec.noClaude ? { noClaude: true } : {}),
      };
    /* 65i: "Get ready to cook" is one of the other AI tasks, as a fill. */
    case "ready":
      return {
        task: "fill",
        choice: spec.model,
        ...(spec.noClaude ? { noClaude: true } : {}),
      };
    case "read-all":
      return { task: "fill", choice: spec.model };
    case "choices":
      return { task: "alternatives", choice: spec.model };
    case "grams":
      return { task: "grams", choice: fromBackend(spec.model, spec.backend) };
    case "nutrition":
      return {
        task: "nutrition",
        choice: fromBackend(spec.model, spec.backend),
      };
    case "edit":
      return {
        task: spec.task === "uses" ? "uses" : "edit",
        choice: fromBackend(spec.model, spec.backend),
        ...(spec.noClaude ? { noClaude: true } : {}),
      };
    case "shopping-merge":
      return {
        task: "shopping",
        choice: fromBackend(spec.model, spec.backend),
        ...(spec.noClaude ? { noClaude: true } : {}),
      };
    /* Tidy's `model` is resolved by `tidyModelAsk` (a named local model). */
    case "shopping-tidy":
      return { task: "tidy" };
    default:
      return undefined;
  }
}

/**
 * Run one of the other AI tasks with its model chosen (61b, Db2): the
 * request's `model`, else Settings' "AI model for other tasks", decided as
 * one `model.choose` step at the job's start — then the task's code
 * (`chosenModel`) and, for a fill, its page re-read (`importLlmConfig`)
 * read with that model for the whole job. The result carries the decision
 * (`modelUsed`), for a surface with no model control to say who answered
 * and why. Nothing named and no model at all here: the task runs as before
 * 61b, with no step (Da5).
 */
async function withTaskModel<T>(
  spec: JobSpec,
  job: JobContext,
  work: () => Promise<T>,
): Promise<T> {
  const asked = taskModelAsk(spec);
  if (!asked) return work();
  const [{ decideTaskModel, modelUsedOf }, { chosenOf, decisionAfter }] =
    await Promise.all([import("../llm/taskModel"), import("../llm/aiModels")]);
  const tidyAsk =
    spec.kind === "shopping-tidy"
      ? await (
          await import("../llm/shoppingTidy")
        ).tidyModelAsk(
          spec.model,
          spec.localModel,
          process.env,
          spec.modelFrom === "settings",
        )
      : undefined;
  /* 65d review: a card asked again on its run's model is no new pick. */
  const ask =
    tidyAsk && spec.kind === "shopping-tidy" && spec.modelFrom === "run"
      ? { ...tidyAsk, notAPick: true as const }
      : (tidyAsk ?? asked);
  const decision = await decideTaskModel(ask, { job });
  if (!decision) return work();
  /* 62b: the job's choice, which a full GPU at the load may switch to
   * Claude; `modelUsed` says who answered after all. */
  const chosen = chosenOf(decision, job);
  const result = await withChosenModel(chosen, work);
  /* 62n review 5: groups read from the page's card by code asked no
   * model, so the result names none. */
  if (spec.kind === "fill-groups" && !(result as FillGroupsResult).modelAsked) {
    return result;
  }
  /* 65i: a proposal that asked no model (code's groups, nothing else to
   * do) names none either. */
  if (spec.kind === "ready" && !(result as ReadyProposal).modelAsked) {
    return result;
  }
  if (spec.kind === "read-all" && !(result as ReadAllResult).modelAsked) {
    return result;
  }
  return result && typeof result === "object" && !Array.isArray(result)
    ? (Object.assign({}, result, {
        modelUsed: modelUsedOf(decisionAfter(decision, chosen)),
      }) as T)
    : result;
}

/** 61a/61b: an import's model, or another AI task's, chosen at the job's start. */
function withSpecModel<T>(
  spec: JobSpec,
  job: JobContext,
  work: () => Promise<T>,
): Promise<T> {
  return importModelAsk(spec)
    ? withImportModel(spec, job, work)
    : withTaskModel(spec, job, work);
}

export interface RunSpecOptions extends Omit<
  RunJobOptions,
  "failureOf" | "discardIf"
> {
  ctx?: CurationContext;
  tier?: JobTier;
}

/**
 * Run a spec as a job — the one entry every surface calls. Answers the
 * kind's result with the job's id as `job`; a failure is rethrown as it was
 * (the job records it).
 */
export async function runSpec<S extends JobSpec>(
  spec: S,
  options: RunSpecOptions = {},
): Promise<JobResults[S["kind"]] & { job: string }> {
  return (await startSpec(spec, options)).done;
}

/**
 * Start a spec as a job and answer its id at once (37c: the form's import,
 * Retry). The work goes on in this process; `done` settles as `runSpec`
 * would, and is marked handled, so a caller may leave it.
 */
export async function startSpec<S extends JobSpec>(
  spec: S,
  {
    ctx,
    tier,
    retryOf,
    ...options
  }: RunSpecOptions & { retryOf?: string } = {},
): Promise<{
  job: string;
  /** The record was written (`StartedJob.stored`): its id can be followed. */
  stored: boolean;
  done: Promise<JobResults[S["kind"]] & { job: string }>;
}> {
  const handler = JOB_HANDLERS[spec.kind] as unknown as (
    spec: S,
    env: JobEnv,
  ) => Promise<JobResults[S["kind"]]>;
  const failureOf = JOB_FAILURES[spec.kind] as
    ((result: JobResults[S["kind"]]) => JobError | undefined) | undefined;
  const discardIf = JOB_DISCARDS[spec.kind] as
    ((result: JobResults[S["kind"]]) => boolean) | undefined;
  const dir = options.dir ?? jobsDirectory();
  const started = await startJob(
    {
      kind: spec.kind,
      label: jobLabel(spec),
      /* 58h review (Dh2): a job a curator run on the Claude API started
       * says so, so a Retry from /jobs reads as the run did (`retryJob`). */
      spec: localModelBarred() ? { ...spec, [CLAUDE_RUN_KEY]: true } : spec,
      tier: tier ?? jobTier(spec),
      resources: jobResources(spec),
      ...(retryOf ? { retryOf } : {}),
    },
    /* 61a: an import's model is chosen first, one `model.choose` step. */
    (context) =>
      withSpecModel(spec, context, () =>
        handler(spec, { ctx, job: context, dir }),
      ),
    {
      ...options,
      dir,
      ...(failureOf ? { failureOf } : {}),
      ...(discardIf ? { discardIf } : {}),
    },
  );
  const done = started.done.then(({ job, result }) => ({ ...result, job }));
  /* Handled here, so a caller that never awaits it leaves nothing unhandled. */
  done.catch(() => undefined);
  return { job: started.job, stored: started.stored, done };
}

/**
 * Run a spec **inside a job that is already running** (44c, Ec1): the
 * editor's agent calls an import or inspect seat from a tool call, and the
 * seat's steps belong in the run's own log, nested under the tool's step
 * (the log's async context does the nesting), its waits in the run's queue
 * place and its cancel the run's `signal`. No record of its own: the result
 * carries the enclosing job's id as `job`.
 *
 * As `runJob` would: a failure is rethrown with the warnings the seat
 * surfaced and the job's id; a failure after a cancel is `cancelled`;
 * warnings it surfaced join the result's. A seat that came back although
 * cancelled answers what it did (Ea12: a write that landed is reported).
 */
export async function runSpecInline<S extends JobSpec>(
  spec: S,
  {
    ctx,
    job,
    dir = jobsDirectory(),
  }: { ctx?: CurationContext; job: JobContext; dir?: string },
): Promise<JobResults[S["kind"]] & { job: string }> {
  const handler = JOB_HANDLERS[spec.kind] as unknown as (
    spec: S,
    env: JobEnv,
  ) => Promise<JobResults[S["kind"]]>;
  const before = new Set(job.log.surfaced);
  const surfacedHere = () =>
    job.log.surfaced.filter((message) => !before.has(message));
  const id = job.jobId ?? job.log.jobId;
  let result: JobResults[S["kind"]];
  try {
    result = await withSpecModel(spec, job, () =>
      handler(spec, { ctx, job, dir }),
    );
  } catch (error) {
    const reason = job.signal?.reason;
    const thrown = job.signal?.aborted
      ? new CancelledError(
          reason instanceof Error ? reason.message : "the job was cancelled",
        )
      : withWarnings(error, surfacedHere());
    throw id ? withJob(thrown, id) : thrown;
  }
  return withSurfacedWarnings(
    { ...result, ...(id ? { job: id } : {}) },
    surfacedHere(),
  ) as JobResults[S["kind"]] & { job: string };
}

/** Whether running the spec commits to the corpus (a dry run does not). */
export function specWrites(spec: JobSpec): boolean {
  switch (spec.kind) {
    case "import-url":
    case "import-text":
    case "import-photo":
    case "import-list":
      return !spec.options.dryRun;
    case "linked-scan":
      return !spec.dryRun;
    /* 59b: only `apply` writes. */
    case "nutrition-backfill":
      return spec.apply === true;
    /* 50e: the recipes its page links to, unless the switch is off; 62a:
     * a pick list writes nothing (its picks are an import-list's). */
    case "form-url":
      return (
        !!spec.contentDirectory &&
        spec.linked !== "off" &&
        spec.linked !== "pick"
      );
    case "form-batch":
    /* A merge commits; a rebuild writes no commit but replaces every index. */
    case "git-sync":
    case "reindex":
    /* 44c: the agent may write through its tools. */
    case "agent":
      return true;
    /* 50b: a tidy run is kept, one commit (a revised card too). */
    case "shopping-tidy":
      return !spec.dryRun;
    default:
      return false;
  }
}

/** Whether a kind reads or writes the corpus (its spec names the directory). */
function isCorpusSpec(spec: JobSpec): spec is JobSpec & CorpusSpec {
  return typeof (spec as Partial<CorpusSpec>).contentDirectory === "string";
}

/** A directory as the filesystem resolves it (a symlink followed), else as given. */
export async function resolvedDirectory(directory: string): Promise<string> {
  const absolute = path.resolve(directory);
  return realpath(absolute).catch(() => absolute);
}

type NotRetriedKind = (typeof NOT_RETRIED_KINDS)[number];

/**
 * Why Retry refuses a rebuild or a sync (39b review, L6): a replay would
 * carry the first run's reason ("index version changed (a → b)") long after
 * it stopped being true, and a sync retried from the CLI would run without
 * the editor's instance (its mutex, its mirrors, its notifications). Each
 * has its own way to run now.
 */
const NOT_RETRIED_TEXT: Record<NotRetriedKind, string> = {
  reindex:
    "A rebuild is not retried: run a new one (recipes reindex, MCP reindex, or Rebuild on the editor's Git page).",
  "git-sync":
    "A sync is not retried: run a new one (Sync now on the editor's Git page, or POST /api/git/sync).",
  agent:
    "An agent run is not retried: its tools may already have written. Ask again, or follow up on the run (POST /api/agent with runId, recipes agent --run).",
};

/**
 * A recorded job's spec, ready to run again with **this caller's** context
 * (37c, 37a's review note): a corpus job recorded against another content
 * directory — a CLI run against a scratch clone, seen from the editor, or
 * the reverse — is refused (`usage`, saying why), and the replay commits as
 * the caller, not as whoever ran it first.
 */
export async function retrySpecFor(
  meta: Pick<JobMeta, "id" | "kind" | "spec">,
  ctx: CurationContext,
  {
    fresh = false,
  }: {
    /**
     * Read it again (39a): an import's kept reading (and a photo set's
     * transcription) is skipped. Retry decides, whatever the first run
     * asked: without it, a recorded `fresh` is dropped.
     */
    fresh?: boolean;
  } = {},
): Promise<JobSpec> {
  const spec = meta.spec as JobSpec | undefined;
  if (
    !spec ||
    typeof spec !== "object" ||
    spec.kind !== meta.kind ||
    !Object.hasOwn(JOB_HANDLERS, spec.kind)
  ) {
    throw new UsageError(
      `Job ${meta.id} (${meta.kind}) cannot be run again: its record holds no spec this version knows.`,
    );
  }
  if ((NOT_RETRIED_KINDS as readonly string[]).includes(spec.kind)) {
    throw new UsageError(NOT_RETRIED_TEXT[spec.kind as NotRetriedKind]);
  }
  /*
   * 62m review 2: a batch's chunk is the editor's batch driver's to run. A
   * replay would write the batch's record from another process (outside
   * its one-writer chain), carry `batch` into a CLI run, and after a
   * cancel read a stopped batch and end "done" having read nothing.
   */
  const batch = batchOfSpec(spec);
  if (batch) throw new UsageError(batchRetryText(batch));
  if (!isCorpusSpec(spec)) return spec;
  const [recorded, here] = await Promise.all([
    resolvedDirectory(spec.contentDirectory),
    resolvedDirectory(ctx.contentDirectory),
  ]);
  if (recorded !== here) {
    throw new UsageError(
      `Job ${meta.id} ran against ${spec.contentDirectory}, not this content directory (${ctx.contentDirectory}). ` +
        "Run it again from a process that uses that directory (recipes jobs retry with --content-dir).",
    );
  }
  return withFresh({ ...spec, ...corpusOf(ctx) }, fresh);
}

/** A spec with `fresh` set as asked, for the kinds that read a kept reading. */
function withFresh(spec: JobSpec, fresh: boolean): JobSpec {
  if (
    spec.kind !== "import-url" &&
    spec.kind !== "import-text" &&
    spec.kind !== "import-photo"
  ) {
    return spec;
  }
  const { fresh: _recorded, ...options } = spec.options;
  void _recorded;
  return {
    ...spec,
    options: { ...options, ...(fresh ? { fresh: true } : {}) },
  } as JobSpec;
}

/**
 * Run a recorded job again (37c's Retry): its spec through `startSpec`
 * with the caller's context, as a new job whose meta names the old one
 * (`retryOf`). Answers once the new record exists; `done` is its outcome.
 */
export async function retryJob(
  meta: Pick<JobMeta, "id" | "kind" | "spec">,
  ctx: CurationContext,
  { dir, fresh = false }: { dir?: string; fresh?: boolean } = {},
): Promise<{ job: string; retryOf: string; done: Promise<unknown> }> {
  const spec = await retrySpecFor(meta, ctx, { fresh });
  const start = () =>
    startSpec(spec, {
      ctx,
      retryOf: meta.id,
      ...(dir ? { dir } : {}),
    });
  /* 58h review (Dh2): a job a Claude run started is retried as one — its
   * imports read with Claude or with none, never a local model. */
  const started = startedInClaudeRun(meta.spec)
    ? await withClaudeRun(
        (await import("../llm/askEdit")).editModels().claude,
        start,
      )
    : await start();
  return { job: started.job, retryOf: meta.id, done: started.done };
}

/**
 * The key `startSpec` marks a recorded spec with when a curator run on the
 * Claude API started the job (58h review, Dh2). Not part of any `JobSpec`:
 * no handler reads it, and a retry's spec carries it on.
 */
export const CLAUDE_RUN_KEY = "claudeRun";

/** Whether a recorded job's spec says a Claude run started it. */
export function startedInClaudeRun(spec: unknown): boolean {
  return (
    !!spec &&
    typeof spec === "object" &&
    (spec as Record<string, unknown>)[CLAUDE_RUN_KEY] === true
  );
}

/** A corpus spec's `contentDirectory` and `author`, from the caller's context. */
export function corpusOf(ctx: CurationContext): CorpusSpec {
  return {
    contentDirectory: ctx.contentDirectory,
    ...(ctx.author ? { author: ctx.author } : {}),
  };
}
