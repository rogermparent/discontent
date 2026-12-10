/**
 * `/api/settings/curator/search` — which web search the curator's plans use
 * (63g). Signed-in or token-scoped: `GET` reads `{claudeSearch}`; `PUT
 * {claudeSearch: boolean}` sets Settings › Tools › Advanced's "Search with
 * Claude on Claude runs" — a plan on the Claude API searches through
 * Anthropic's web search, counted in the run's cost, with SearXNG as the
 * fallback. On by default and unless saved exactly `false`: then every plan
 * searches through SearXNG. A bad value writes nothing. Per instance, in
 * this editor's `settings.json`.
 */
import { revalidatePath } from "next/cache";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  readClaudeSearch,
  writeClaudeSearch,
} from "recipe-editor/controller/agent/searchSetting";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    return Response.json({ claudeSearch: await readClaudeSearch() });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function PUT(request: Request) {
  try {
    await requireCurationContext(request);
    const body = await readJsonBody(request);
    if (
      !body ||
      typeof body !== "object" ||
      typeof (body as { claudeSearch?: unknown }).claudeSearch !== "boolean"
    ) {
      throw new ValidationError("The body is {claudeSearch: boolean}.");
    }
    const claudeSearch = await writeClaudeSearch(
      (body as { claudeSearch: boolean }).claudeSearch,
    );
    revalidatePath("/settings/tools");
    return Response.json({ claudeSearch });
  } catch (error) {
    return errorResponse(error);
  }
}
