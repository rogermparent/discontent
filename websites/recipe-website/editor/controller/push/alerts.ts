/**
 * 69n: the job alerts — an import that finished or failed, and a curator
 * run that left changes waiting on you — built from a job's record as it
 * ends (`controller/jobs/run.ts` calls `announceJobEnded`, which loads this
 * only when push is set up).
 *
 * Imports: the kinds that write recipes — a URL, a paste, photos, a roundup
 * or a batch of links, the form's "Import N selected". The form's own reads
 * (`form-url`, `form-text`, `form-photo`, `form-clip`) write nothing and have
 * the form open, so they say nothing. A dry run says nothing; nor does a cancelled or
 * interrupted job (a person stopped it).
 *
 * An import run in a terminal is told by the editor too (`terminalImports.ts`).
 *
 * Curator: a run whose held changes still wait once it ends — with the
 * count across every run, as `/curator`'s "Waiting on you" has it. One tag,
 * so the newest count replaces the last; this stands in for the app icon's
 * badge (65h), which Chrome for Android ignores.
 *
 * Every device with the kind on gets it: the editor is one owner's. Each
 * carries what has been seen since (`seen.ts`), so one opened on the phone
 * leaves the tablet too. One recipe's import shows its photo.
 */
import { conversationHeld } from "../agent/curator";
import { readReviewFile } from "../agent/reviewStore";
import { curatorWaitingCount, waitingRows } from "../agent/waitingCount";
import { redactUrlText } from "../jobs/log";
import type { JobMeta } from "../jobs/store";
import { pushEnabled } from "./config";
import type { PushKind } from "./kinds";
import { sendPush, type PushMessage } from "./send";
import { CURATOR_TAG, seenAlerts } from "./seen";
import { devicesFor } from "./store";

/** The job kinds that import recipes and alert when they end. */
export const IMPORT_ALERT_KINDS: ReadonlySet<string> = new Set([
  "import-url",
  "import-text",
  "import-photo",
  "import-list",
  "form-batch",
]);

const NAME_MAX = 80;
const ERROR_MAX = 140;

/** One line of at most `max` characters, a URL's credentials and env secrets out. */
function clip(text: string, max: number): string {
  const flat = redactUrlText(text).replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

/** A written recipe in a result: `{slug, name?}`. */
interface Written {
  slug: string;
  name?: string;
}

/** What an import's result wrote, and how many it tried. */
function written(result: unknown): {
  recipes: Written[];
  failed: number;
  dryRun: boolean;
  title?: string;
} {
  if (!isObject(result)) return { recipes: [], failed: 0, dryRun: false };
  const dryRun = result.dryRun === true;
  const title = typeof result.title === "string" ? result.title : undefined;
  /* A roundup or a batch of links: `results`; a several-recipe read: `recipes`. */
  const rows = Array.isArray(result.results)
    ? result.results
    : Array.isArray(result.recipes)
      ? result.recipes
      : undefined;
  if (rows) {
    const recipes: Written[] = [];
    let failed = 0;
    for (const row of rows) {
      if (!isObject(row)) continue;
      if (row.status === "imported" && typeof row.slug === "string") {
        recipes.push({
          slug: row.slug,
          ...(typeof row.name === "string" ? { name: row.name } : {}),
        });
      } else if (row.status === "failed") {
        failed += 1;
      }
    }
    return { recipes, failed, dryRun, ...(title ? { title } : {}) };
  }
  if (typeof result.slug === "string") {
    return {
      recipes: [
        {
          slug: result.slug,
          ...(typeof result.name === "string" ? { name: result.name } : {}),
        },
      ],
      failed: 0,
      dryRun,
    };
  }
  return { recipes: [], failed: 0, dryRun };
}

function recipeUrl(slug: string): string {
  return `/recipe/${encodeURIComponent(slug)}`;
}

function jobUrl(id: string): string {
  return `/jobs/${encodeURIComponent(id)}`;
}

/**
 * An import's alert: "Imported Onion Soup" (to the recipe), "Imported 4
 * recipes" (to the job), "Import failed: …" (to the job); undefined when it
 * says nothing (not an import, a dry run, stopped by a person).
 */
export function importAlert(meta: JobMeta): PushMessage | undefined {
  if (!IMPORT_ALERT_KINDS.has(meta.kind)) return undefined;
  const tag = `import:${meta.id}`;
  if (meta.status === "failed") {
    const why = meta.error?.message
      ? clip(meta.error.message, ERROR_MAX)
      : "see the job";
    const { recipes } = written(meta.result);
    return {
      kind: "imports",
      title: `Import failed: ${why}`,
      body:
        recipes.length > 0
          ? `${recipes.length} imported before it stopped. ${clip(meta.label, NAME_MAX)}`
          : clip(meta.label, NAME_MAX),
      url: jobUrl(meta.id),
      tag,
    };
  }
  if (meta.status !== "done") return undefined;
  const { recipes, failed, dryRun, title } = written(meta.result);
  if (dryRun) return undefined;
  if (recipes.length === 1 && failed === 0) {
    const [recipe] = recipes;
    return {
      kind: "imports",
      title: `Imported ${clip(recipe.name ?? recipe.slug, NAME_MAX)}`,
      ...(title ? { body: clip(`From ${title}`, NAME_MAX) } : {}),
      url: recipeUrl(recipe.slug),
      tag,
    };
  }
  if (recipes.length === 0) {
    return {
      kind: "imports",
      title:
        failed > 0
          ? `Import failed: none of ${failed} came in`
          : "Import done: nothing new",
      body: clip(title ?? meta.label, NAME_MAX),
      url: jobUrl(meta.id),
      tag,
    };
  }
  return {
    kind: "imports",
    title: `Imported ${recipes.length} recipes${failed > 0 ? `, ${failed} failed` : ""}`,
    body: clip(
      title ?? recipes.map((recipe) => recipe.name ?? recipe.slug).join(", "),
      NAME_MAX * 2,
    ),
    url: jobUrl(meta.id),
    tag,
  };
}

/** Imports that ended together: one alert for them all. */
export function importsAlert(
  metas: readonly JobMeta[],
): PushMessage | undefined {
  const told = metas.filter((meta) => importAlert(meta));
  const last = told.at(-1);
  if (!last || told.length === 1) return last && importAlert(last);
  /* As one list's import would say it. */
  const results = told.flatMap(({ status, result }) => {
    const { recipes, failed } = written(result);
    return [
      ...recipes.map((recipe) => ({ status: "imported", ...recipe })),
      ...Array.from({ length: failed + (status === "failed" ? 1 : 0) }, () => ({
        status: "failed",
      })),
    ];
  });
  const alert = importAlert({
    ...last,
    kind: "import-list",
    status: "done",
    label: told.map(({ label }) => label).join(", "),
    result: { results },
  });
  return alert && { ...alert, url: "/jobs" };
}

/** "3 waiting on you": the words for a count. */
export function waitingTitle(pending: number): string {
  return `${pending} waiting on you`;
}

/**
 * A curator run's alert, when it ended with changes of its own still
 * waiting: the count across every run, to `/curator`.
 */
export async function curatorAlert(
  dir: string,
  meta: JobMeta,
): Promise<PushMessage | undefined> {
  if (meta.kind !== "agent") return undefined;
  if (meta.status !== "done" && meta.status !== "failed") return undefined;
  const mine = (await conversationHeld(dir, meta.id)).filter(
    (call) => call.job === meta.id,
  );
  if (mine.length === 0) return undefined;
  const review = await readReviewFile(dir, meta.id);
  const waiting = waitingRows(mine, (call) => !!review.calls[call.id]);
  if (waiting === 0) return undefined;
  const { pending } = await curatorWaitingCount({ dir });
  if (pending === 0) return undefined;
  const prompt = (meta.spec as { prompt?: unknown } | undefined)?.prompt;
  return {
    kind: "curator",
    title: waitingTitle(pending),
    body:
      typeof prompt === "string"
        ? `${waiting === 1 ? "1 change" : `${waiting} changes`} from “${clip(prompt, NAME_MAX)}”`
        : undefined,
    url: "/curator",
    tag: CURATOR_TAG,
  };
}

/**
 * An imported recipe's photo at a phone's width, as its page asks for it
 * (`/image/uploads/recipe/…`); undefined without one.
 */
async function recipePhoto(slug: string): Promise<string | undefined> {
  try {
    const { getRecipeBySlug } =
      await import("recipe-website-common/controller/data/read");
    const { image } = await getRecipeBySlug({ slug });
    if (!image) return undefined;
    const { pureLoader } =
      await import("@discontent/next-static-image/src/Pure");
    return pureLoader({
      src: `/uploads/recipe/${slug}/uploads/${image}`,
      width: 640,
    });
  } catch {
    return undefined;
  }
}

async function alertFor(
  dir: string,
  meta: JobMeta,
): Promise<Alert | undefined> {
  const imported = importAlert(meta);
  if (imported) return { kind: "imports", message: imported };
  const curator = await curatorAlert(dir, meta);
  if (curator) return { kind: "curator", message: curator };
  return undefined;
}

/**
 * Tell the devices that want it that `meta`'s job ended. Never throws: a
 * job's outcome is written before this runs, and stays what it is.
 */
export function alertJobEnded(dir: string, meta: JobMeta): Promise<void> {
  return sendAlert(dir, `job ${meta.id}`, () => alertFor(dir, meta));
}

/** The same for imports another process ran (`terminalImports.ts`). */
export function alertImportsEnded(
  dir: string,
  metas: readonly JobMeta[],
): Promise<void> {
  return sendAlert(dir, "a terminal's imports", () => {
    const message = importsAlert(metas);
    return message && { kind: "imports", message };
  });
}

type Alert = { kind: PushKind; message: PushMessage };

async function sendAlert(
  dir: string,
  what: string,
  read: () => Promise<Alert | undefined> | Alert | undefined,
): Promise<void> {
  if (!pushEnabled()) return;
  try {
    const alert = await read();
    if (!alert) return;
    const devices = await devicesFor(alert.kind);
    if (devices.length === 0) return;
    const { url } = alert.message;
    const image = url.startsWith("/recipe/")
      ? await recipePhoto(decodeURIComponent(url.slice("/recipe/".length)))
      : undefined;
    const seen = await seenAlerts(dir);
    await sendPush(devices, {
      ...alert.message,
      ...(image ? { image } : {}),
      at: Date.now(),
      ...(seen.length > 0 ? { seen } : {}),
    });
  } catch (error) {
    console.warn(
      `[push] no alert for ${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
