import { z } from "zod";
import { isFromHere } from "./fromHere";
import type { TodoButtons, TodoOutcome } from "./types";

const Body = z.object({
  at: z.number(),
  change: z.discriminatedUnion("name", [
    z.object({
      name: z.literal("addTodo"),
      args: z.tuple([z.string(), z.string(), z.string()]),
    }),
    z.object({
      name: z.literal("setDone"),
      args: z.tuple([z.string(), z.boolean()]),
    }),
    z.object({
      name: z.literal("editTodo"),
      args: z.tuple([
        z.string(),
        z.object({ title: z.string(), note: z.string() }),
      ]),
    }),
    z.object({ name: z.literal("deleteTodo"), args: z.tuple([z.string()]) }),
  ]),
});

/** No device's clock is to be believed further back than this. */
const OLDEST_MS = 60 * 24 * 60 * 60 * 1000;

/**
 * Take in one change that waited on a device. A route and not a server action:
 * the page may have been kept since before an update, and an action's address
 * changes with each build. 401 is for the site to answer before it asks.
 */
export async function answerChange(
  request: Request,
  /** The buttons, for a change that was made then. */
  buttonsAt: (at: number) => TodoButtons,
): Promise<Response> {
  if (!isFromHere(request)) {
    return Response.json({ error: "Not from here." }, { status: 403 });
  }
  const body = Body.safeParse(await request.json().catch(() => undefined));
  if (!body.success) {
    return Response.json({ error: "Not understood." }, { status: 400 });
  }
  const { at, change } = body.data;
  const now = Date.now();
  const buttons = buttonsAt(Math.min(now, Math.max(at, now - OLDEST_MS)));
  const run = buttons[change.name] as (
    ...args: unknown[]
  ) => Promise<TodoOutcome>;
  const outcome = await run(...change.args);
  /* Busy is no refusal: the change waits on, and is sent again. */
  const busy = "error" in outcome && outcome.busy;
  return Response.json(outcome, { status: busy ? 503 : 200 });
}
