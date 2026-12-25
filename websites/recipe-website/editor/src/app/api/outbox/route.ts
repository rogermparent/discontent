/**
 * `POST /api/outbox`: the changes a device kept while this editor was out of
 * reach (`docs/away-changes.md`), `{changes: [{id, change}]}`, up to 50.
 * Answers `{results}`, one a change: done, refused with why, or later.
 *
 * Signed in, and as the account the changes belong to: the device says whose
 * they are, as the shopping list's outbox does (409 `owner` otherwise).
 */
import { after } from "next/server";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { makeAwayChanges } from "recipe-editor/controller/awayChanges";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { ownerRefusal } from "@/pwa/ownerRefusal";

export async function POST(request: Request) {
  try {
    const ctx = await requireCurationContext(request);
    const refused = await ownerRefusal(request);
    if (refused) return refused;
    const { results, running } = await makeAwayChanges(
      ctx,
      await readJsonBody(request),
    );
    /* The import goes on after the answer, as the batch page's does. */
    if (running) after(() => running);
    return Response.json({ results });
  } catch (error) {
    return errorResponse(error);
  }
}
