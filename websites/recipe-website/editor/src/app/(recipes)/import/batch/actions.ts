"use server";

/**
 * The batch-of-links page's server actions (62m), over
 * `controller/linkBatch.ts`. Signed in or `unauthenticated`, as every
 * editor action; the input parsed strictly; an error answered as
 * `{error}`, never thrown, so the page can say it.
 *
 * Starting, resuming and retrying hand the batch's driver to `after()`:
 * the chunk jobs' writes queue their revalidation in this request's
 * context, and Next runs it when the driver settles (37-T26) — minutes
 * later, with the page long closed.
 */
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { after } from "next/server";
import { z } from "zod";
import { authenticateUser } from "recipe-editor/controller/actions/shared";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import {
  UnauthenticatedError,
  toErrorObject,
  type ErrorObject,
} from "recipe-editor/controller/curation/errors";
import { existingBySource } from "recipe-editor/controller/curation/importList";
import { parseInput } from "recipe-editor/controller/curation/schema";
import {
  readLinkBatchView,
  recheckLinkBatch,
  resumeLinkBatch,
  retryLink,
  skipLink,
  startLinkBatch,
  stopLinkBatch,
  type LinkBatchView,
} from "recipe-editor/controller/linkBatch";
import { LLM_MODES } from "recipe-editor/controller/llm/mode";
import { MODEL_CHOICES } from "recipe-editor/controller/llm/modelChoice";
import { sourceUrlKey } from "recipe-website-common/util/sourceUrlKey";
import { PASTED_LINKS_MAX } from "recipe-website-common/util/pastedLinks";

type Failure = { error: ErrorObject["error"] };

async function context() {
  const email = await authenticateUser();
  if (!email) throw new UnauthenticatedError();
  return curationContextFor(email, getContentDirectory());
}

function failure(error: unknown): Failure {
  return { error: toErrorObject(error).error };
}

const LinksSchema = z
  .array(
    z
      .string()
      .trim()
      .max(2000)
      .refine(
        (url) => URL.canParse(url) && /^https?:$/.test(new URL(url).protocol),
        "not an http(s) link",
      ),
  )
  .min(1, "Paste at least one http(s) link.")
  .max(PASTED_LINKS_MAX, `At most ${PASTED_LINKS_MAX} links a batch.`);

/** Which of the links a recipe was already imported from, before starting. */
export async function checkLinksAction(
  links: string[],
): Promise<
  { existing: Record<string, string>; warnings?: string[] } | Failure
> {
  try {
    const ctx = await context();
    const parsed = parseInput(LinksSchema, links);
    const { found, warnings } = await existingBySource(ctx, parsed);
    const existing: Record<string, string> = {};
    for (const url of parsed) {
      const slug = found.get(sourceUrlKey(url) ?? "");
      if (slug) existing[url] = slug;
    }
    return { existing, ...(warnings.length ? { warnings } : {}) };
  } catch (error) {
    return failure(error);
  }
}

const StartSchema = z.strictObject({
  links: LinksSchema,
  model: z.enum(MODEL_CHOICES).optional(),
  llm: z.enum(LLM_MODES).optional(),
});

export type StartLinkBatchActionInput = z.input<typeof StartSchema>;

/** Begin a batch: its id at once; the links import on the server. */
export async function startLinkBatchAction(
  raw: StartLinkBatchActionInput,
): Promise<{ id: string } | Failure> {
  try {
    const ctx = await context();
    const input = parseInput(StartSchema, raw);
    const { batch, running } = await startLinkBatch(ctx, input);
    after(() => running);
    return { id: batch.id };
  } catch (error) {
    return failure(error);
  }
}

/**
 * A batch as it stands. `recheck` also asks whether a held or failed
 * link's page is a recipe here now (saved from the form): the page asks on
 * load and when it is shown again, not on every poll.
 */
export async function readLinkBatchAction(
  id: string,
  { recheck = false }: { recheck?: boolean } = {},
): Promise<{ batch: LinkBatchView } | Failure> {
  try {
    const ctx = await context();
    const batch = recheck
      ? await recheckLinkBatch(ctx, String(id))
      : await readLinkBatchView(ctx, String(id));
    if (!batch) {
      return {
        error: { code: "not_found", message: `No batch of links "${id}".` },
      };
    }
    return { batch };
  } catch (error) {
    return failure(error);
  }
}

export async function stopLinkBatchAction(
  id: string,
): Promise<{ batch: LinkBatchView } | Failure> {
  try {
    const ctx = await context();
    return { batch: await stopLinkBatch(ctx, String(id)) };
  } catch (error) {
    return failure(error);
  }
}

export async function resumeLinkBatchAction(
  id: string,
): Promise<{ batch: LinkBatchView } | Failure> {
  try {
    const ctx = await context();
    const { batch, running } = await resumeLinkBatch(ctx, String(id));
    after(() => running);
    return { batch };
  } catch (error) {
    return failure(error);
  }
}

const LinkNumber = z.number().int().min(1).max(PASTED_LINKS_MAX);

export async function retryLinkAction(
  id: string,
  n: number,
): Promise<{ batch: LinkBatchView } | Failure> {
  try {
    const ctx = await context();
    const { batch, running } = await retryLink(
      ctx,
      String(id),
      parseInput(LinkNumber, n),
    );
    after(() => running);
    return { batch };
  } catch (error) {
    return failure(error);
  }
}

export async function skipLinkAction(
  id: string,
  n: number,
): Promise<{ batch: LinkBatchView } | Failure> {
  try {
    const ctx = await context();
    return {
      batch: await skipLink(ctx, String(id), parseInput(LinkNumber, n)),
    };
  } catch (error) {
    return failure(error);
  }
}
