/**
 * `/api/agent/<id>/review` — a curator run's held writes (48b, Db1–Db3).
 *
 * - `GET` — `{calls, pending, live}`: each held call of the conversation
 *   the run holds, in the order the model made them — its phrase, input,
 *   what its dry run said, how it stands (`pending`, `applied`,
 *   `discarded`, `failed`), and for a `term_assign` each recipe it adds as
 *   the content stands now (and the tagging post-check, 48a). Read scope.
 * - `POST` `{decisions: [{call, apply, add?, remove?}]}` — Save: apply the
 *   ticked (`apply: true`) in the model's order, each as its own commit, and
 *   skip the rest; `add` and `remove` narrow a `term_assign` to the recipes
 *   left ticked (never wider than the model asked). Answers the review as it now
 *   stands. A call already decided, or not this conversation's, is 400
 *   `validation`; a run still working is 409 `job_live`. Write scope: a
 *   signed-in session or a write token. 53b: `retry: true` tries again an
 *   import that failed on a taken slug (`slug_conflict`); it lands at the
 *   row's `retrySlug`. 54a: `suffix: true` imports a pending import whose
 *   slug is taken now (the row's `taken` and `offerSlug`) at that
 *   `<slug>-<site>`, the card's "Import as …"; refused (400) for any call
 *   that is not such an import. On a `slug_conflict` failure it is `retry`.
 *   A plain Import of a taken slug fails as the conflict before the page is
 *   fetched, unless Settings › Tools › Advanced renames taken slugs
 *   automatically. `slug` (with `suffix` / `retry`) is the slug the card
 *   showed: 409 `slug_conflict`, nothing written, when it would land
 *   elsewhere now. 57c: `name` saves a held new plan (`group_create`)
 *   under that name, at a slug of its own found free then (the review's
 *   `savedAs` says where); blank keeps the suggestion; over
 *   `PLAN_NAME_MAX` characters, on a skip, or on any other call, 400; the
 *   name of a plan that exists (folded), 409 `slug_conflict`. 62k: `queue:
 *   true` on an Import (with `retry` / `suffix` too) records it `queued`
 *   and starts it as its own import job in the machine-wide queue, and the
 *   answer doesn't wait for it: the review shows it `queued` (`importing`,
 *   `waitingFor`, `importJob`) until the job ends, then `applied` or
 *   `failed`. A second decision on a queued call is 400. `retry: true` also
 *   tries again an Import that failed any other way, as it was held.
 *   Without `queue` (drive.sh, older clients) an Import is waited for.
 *   A page the run set aside as close to yours is in the review's `close`,
 *   not `calls`: its `call.id` with `apply: true` imports it anyway, and
 *   `siteName` says whether its site's name goes on the end of its name
 *   (unset: only where it would clash). It can't be skipped; it isn't held.
 *
 * `<id>` as `GET /api/agent/<id>` takes it. Not an agent run is 404.
 */
import { after } from "next/server";
import { z } from "zod";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { refreshEditor } from "recipe-editor/controller/instance/refresh";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";
import { parseInput } from "recipe-editor/controller/curation/schema";
import {
  applyReview,
  curatorReview,
} from "recipe-editor/controller/agent/review";

const ReviewRequestSchema = z.strictObject({
  decisions: z
    .array(
      z.strictObject({
        call: z.string().min(1).max(200),
        apply: z.boolean(),
        add: z.array(z.string().min(1).max(200)).max(500).optional(),
        /* 51d: an untag left unticked is `remove: []` (ReviewPanel's). */
        remove: z.array(z.string().min(1).max(200)).max(500).optional(),
        /* 53b: an import that failed on a taken slug, tried again (it lands
         * at e06's `<slug>-<site>`, the review's `retrySlug`). */
        retry: z.boolean().optional(),
        /* 54a: a pending import whose slug is taken, imported at the
         * review's `offerSlug` (e06's `<slug>-<site>`). */
        suffix: z.boolean().optional(),
        /* 54a: with `suffix` / `retry`, the slug the card showed; 409
         * `slug_conflict` when it would land elsewhere now. */
        slug: z.string().min(1).max(200).optional(),
        /* 57c: a held new plan saved under this name; `applyReview`
         * trims and bounds it (`PLAN_NAME_MAX`) and refuses it on any
         * other call. Bounded here only as a body's size. */
        name: z.string().max(2000).optional(),
        /* 62k: an Import queued as its own job; the answer doesn't wait. */
        queue: z.boolean().optional(),
        /* "Import it anyway" (the review's `close`): with its site's name on
         * the end of its name, or without. */
        siteName: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(200),
});

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const { id } = await params;
    return Response.json(
      await curatorReview(id, { contentDirectory: ctx.contentDirectory }),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCurationContext(request);
    const { id } = await params;
    const body = parseInput(ReviewRequestSchema, await readJsonBody(request));
    return Response.json(
      await applyReview(id, body.decisions, {
        ctx,
        /* 67r: a queued Import ends long after this answers; `after()`
         * keeps its write's revalidation (37-T26). It records its own
         * failure: nothing to rethrow here. */
        background: (done) =>
          after(() =>
            done.then(
              () => undefined,
              () => undefined,
            ),
          ),
        /* …and each import's own pages as it lands, through a request of
         * their own (the loopback refresh the sync runner uses): `after()`
         * flushes once, when the Save's last queued import ends. */
        revalidate: () => refreshEditor(),
      }),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
