import { JoinRefusal } from "@discontent/cms/git/joinCopies";
import { RepositoryBusyError } from "@discontent/cms/git/writeLock";
import { z } from "zod";
import { readCopyState, syncCopy, type TodoPlace } from "./copy";
import type { SyncAnswer } from "./syncAnswer";

const Side = z.enum(["ours", "theirs"]);
const Body = z.object({
  choices: z
    .record(z.string(), z.union([Side, z.record(z.string(), Side)]))
    .optional(),
});

/**
 * Sync this copy now. A route and not a server action: the page asks every few
 * seconds, and actions wait for each other, so a tick would wait for a sync.
 */
export async function answerSync(
  request: Request,
  place: TodoPlace,
): Promise<Response> {
  /* Another site's page must not be able to ask for it. */
  if (request.headers.get("sec-fetch-site") !== "same-origin") {
    return Response.json({ error: "Not from here." }, { status: 403 });
  }
  const body = Body.safeParse(await request.json().catch(() => ({})));
  if (!body.success) {
    return Response.json({ error: "Not understood." }, { status: 400 });
  }
  const answer = async (found: Partial<SyncAnswer> = {}) => {
    const { head, unsent, offline } = await readCopyState(
      place.contentDirectory,
    );
    return Response.json({
      state: "synced",
      head,
      unsent,
      offline,
      ...found,
    } satisfies SyncAnswer);
  };
  const { shared, offline } = await readCopyState(place.contentDirectory);
  if (!shared || offline) return answer();
  try {
    const result = await syncCopy(place, body.data.choices);
    if (result.state === "clash") {
      return answer({ state: "clash", clashes: result.clashes });
    }
    if (result.state === "unreachable") {
      return answer({ state: "unreachable" });
    }
    return answer();
  } catch (error) {
    if (error instanceof RepositoryBusyError) return answer({ state: "busy" });
    if (error instanceof JoinRefusal) {
      return answer({ state: "refused", message: error.message });
    }
    console.error("[todo] sync", error);
    return answer({
      state: "refused",
      message: "Syncing failed. Your changes are safe here.",
    });
  }
}
