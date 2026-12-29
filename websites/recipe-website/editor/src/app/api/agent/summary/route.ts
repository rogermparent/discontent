/**
 * `GET /api/agent/summary` — what ⌘K says of the curator (48b): how many
 * conversations have held writes waiting for review (and the newest one's
 * ask), and who answers `/curator`'s asks (Settings › Tools) with what its
 * recent runs cost — the hand-off row's words. `{review: {runs, calls, first?}, model, api,
 * search, costRange?}`; 404 with no model set up. Curation auth, read scope.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { NotFoundError } from "recipe-editor/controller/curation/errors";
import {
  curatorPaletteSummary,
  curatorSetup,
  listCuratorRuns,
  withCostRanges,
} from "recipe-editor/controller/agent/curator";
import { readCuratorModelSetting } from "recipe-editor/controller/llm/curatorModelSetting";
import { whoAnswers } from "@/curator/whoIsSet";

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    const summary = await curatorPaletteSummary();
    if (!summary)
      throw new NotFoundError("No model is set up for the curator.");
    /* The hand-off opens `/curator`, so it names who answers there. */
    const setup = curatorSetup();
    const option =
      setup && whoAnswers(setup, await readCuratorModelSetting()).option;
    if (setup && option && option.name !== summary.model) {
      const { costRange } =
        withCostRanges(
          setup,
          await listCuratorRuns({ limit: 20 }),
        ).models?.find(({ id }) => id === option.id) ?? {};
      return Response.json(
        {
          review: summary.review,
          model: option.name,
          api: option.api,
          search: option.search,
          ...(costRange ? { costRange } : {}),
        } satisfies typeof summary,
        { headers: { "cache-control": "no-store" } },
      );
    }
    return Response.json(summary, {
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
