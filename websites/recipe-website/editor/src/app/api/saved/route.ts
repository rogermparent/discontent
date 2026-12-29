/**
 * Saved recipes on every device (`docs/saved-everywhere.md`).
 *
 * `POST {owner, heard?, content?}`: the version of the editor's copy this
 * device last heard, and its own copy when it says something new. Answers
 * `{version, content?}`, the content when the device doesn't have it yet.
 *
 * Signed in, from this editor's own pages, and as the person whose list the
 * page has (409 `owner` otherwise).
 */
import { requireCookingUser } from "recipe-editor/controller/cooking/request";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import {
  parseSavedVisit,
  visitSaved,
} from "recipe-editor/controller/saved/store";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const { owner } = await requireCookingUser(request);
    const visit = parseSavedVisit(await readJsonBody(request));
    if (visit.owner !== owner) {
      return Response.json(
        {
          error: {
            code: "owner",
            message: "This page is for another account. Nothing was changed.",
          },
        },
        { status: 409 },
      );
    }
    return Response.json(await visitSaved(owner, visit), {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
