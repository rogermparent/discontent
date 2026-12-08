/**
 * `POST /api/import-list` — import a roundup's picks (34f, D11).
 *
 * The body is `{url, pick?: number[], all?: true, term?, termLabel?, dryRun?,
 * limit?}`; the answer is `ImportListResult`: one result per pick, the picks
 * the per-call cap left in `remaining`, any dropped site, and the term's
 * create-and-assign. Requests to one site are 15 s apart, so a call takes
 * minutes, not seconds — `limit` keeps it near 90 s.
 *
 * Always 200: a call is a batch report, and one may import nothing (every
 * pick `existing`) or fail per item while the call itself succeeds. Each
 * imported recipe was its own commit and its own `onWrite`, so the caches
 * were invalidated as the call went.
 *
 * A list page the SSRF guard refuses answers 422 `url_refused` (46a).
 *
 * 62a: `linked: true` makes `url` a recipe page and the list the recipes it
 * links to (`/api/inspect-list` with `linked` lists them): each pick is
 * checked against those links, and the answer adds `parent`, `linked` (each
 * pick's outcome and the page's lines that would link them) and
 * `linkedLines`. The page's recipe is written only with `writeParent: true`
 * and when it is here already (its stored lines linked, one commit);
 * `parentLines` — a caller's own reading of the page's lines, never
 * written — is optional, and refused with `writeParent`.
 *
 * 62m: `{links: [urls]}` in place of `url` — pasted links, no list page.
 * Every link (or `pick`'s) is read in turn as a pick is; a clean one (the
 * page's own recipe data, no model, its slug free, no close name here) is
 * imported, and one that needs a person is answered `needs-you` with
 * `needs: {code, reason, offer?, have?}` and never written.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { assertFetchableUrl } from "recipe-editor/controller/guardedFetch";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { corpusOf, runSpec } from "recipe-editor/controller/jobs/kinds";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import { ImportListOptionsSchema } from "recipe-editor/controller/curation/importList";
import { parseInput } from "recipe-editor/controller/curation/schema";

export async function POST(request: Request) {
  try {
    const ctx = await requireCurationContext(request);
    const body = await readJsonBody(request);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new ValidationError("The body must be a JSON object");
    }
    const { url, ...rest } = body as Record<string, unknown>;
    /* The job's spec keeps the options as parsed, never the raw body. */
    const options = parseInput(ImportListOptionsSchema, rest);
    /* 62m: pasted links take no `url`; each is guarded as it is fetched
     * (a refused one fails as its own result, `url_refused`). */
    if (options.links) {
      if (url !== undefined) {
        throw new ValidationError(
          "Pass `url` (a list page) or `links` (pasted links) — not both",
          [{ path: "links", message: "`url` given too" }],
        );
      }
      return Response.json(
        await runSpec(
          { kind: "import-list", ...corpusOf(ctx), options },
          { ctx },
        ),
      );
    }
    if (typeof url !== "string" || !url) {
      throw new ValidationError("import-list needs a url", [
        { path: "url", message: "Required" },
      ]);
    }
    await assertFetchableUrl(url);
    /* A job (epic 37): the answer carries its `job` id. */
    return Response.json(
      await runSpec(
        { kind: "import-list", ...corpusOf(ctx), url, options },
        { ctx },
      ),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
