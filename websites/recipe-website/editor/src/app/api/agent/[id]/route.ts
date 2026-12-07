/**
 * `GET /api/agent/<id>?from=<n>&transcriptFrom=<m>` — one agent run (epic
 * 44, 44c): what `/api/jobs/<id>` answers (its record, its step log from
 * byte `n`, `next`, `live`) plus its conversation — the transcript's
 * records from byte `m` on as `transcript`, and `transcriptNext` to ask
 * from next time (Ec4: two files, two offsets). A read carries at most a
 * megabyte of transcript; `transcriptMore: true` says ask again at once.
 * Claude's raw blocks are left out; nothing secret is in a transcript.
 * `reviewNotes` (51e) is the run's review notes, whole on every read and
 * absent when there are none (`POST /api/agent/<id>/note` adds one).
 *
 * `<id>` is the whole ULID, or the eight characters the step lines show. A
 * job that is not an agent run is 404. Curation auth, read scope (E5: a
 * read token may read runs).
 *
 * 62i: a run on the local model that stopped because the GPU was full
 * carries `continueWith: "claude"` — `POST /api/agent {runId, pickUp:
 * true}` picks it up on Claude — where this editor has Claude and the
 * reader may spend on it; otherwise `noContinueWhy` says why not (no
 * Claude API key here, or a read-only token, 61b's Db10).
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { parseFrom } from "recipe-editor/controller/jobs/views";
import { getAgentRunView } from "recipe-editor/controller/agent/runs";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const { id } = await params;
    const query = new URL(request.url).searchParams;
    return Response.json(
      await getAgentRunView(id, {
        from: parseFrom(query.get("from")),
        transcriptFrom: parseFrom(query.get("transcriptFrom")),
        ...(ctx.scope ? { scope: ctx.scope } : {}),
      }),
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
