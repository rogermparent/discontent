/**
 * A write under the id a device gave it, made once however often it is sent
 * (`docs/away-changes.md`): for what writes no file of its own name, so the
 * commit names the change instead (`Change: <id>`, which `saveFilesFor` adds).
 */
import { withWriteLock } from "@discontent/cms/git/writeLock";
import { isChangeId, namedBefore } from "./committedBefore";
import type { CurationContext } from "./context";

/** Without an `id`, the write as ever. */
export async function changeOnce<T>(
  ctx: CurationContext,
  id: string | undefined,
  write: (ctx: CurationContext) => Promise<T>,
): Promise<{ made: T } | { before: true }> {
  if (!id || !isChangeId(id)) return { made: await write(ctx) };
  return withWriteLock(ctx.contentDirectory, "change: once", async () =>
    (await namedBefore(ctx, id))
      ? { before: true as const }
      : { made: await write({ ...ctx, change: id }) },
  );
}
