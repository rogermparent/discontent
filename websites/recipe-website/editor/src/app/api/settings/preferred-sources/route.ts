/**
 * `/api/settings/preferred-sources` — the sites the curator's online plan
 * asks first (51g, b03). Signed-in or token-scoped: `GET` reads
 * (`{sources, default, autoImport}`), `PUT {sources?: string[],
 * autoImport?: boolean}` replaces the list (checked: registrable domains,
 * deduped, at most ten; `[]` allowed) and/or sets 53b's "Import from these
 * without asking" switch. Per instance, in this editor's `settings.json`.
 */
import { revalidatePath } from "next/cache";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  DEFAULT_PREFERRED_SOURCES,
  readPreferredSources,
  readPreferredSourcesAutoImport,
  writePreferredSources,
  writePreferredSourcesAutoImport,
} from "recipe-editor/controller/agent/preferredSources";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    return Response.json({
      sources: await readPreferredSources(),
      default: DEFAULT_PREFERRED_SOURCES,
      autoImport: await readPreferredSourcesAutoImport(),
    });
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
      !("sources" in body || "autoImport" in body)
    ) {
      throw new ValidationError(
        "The body is {sources?: string[], autoImport?: boolean}.",
      );
    }
    const given = body as { sources?: unknown; autoImport?: unknown };
    /* Check the switch before writing anything, so a bad one writes nothing. */
    if ("autoImport" in given && typeof given.autoImport !== "boolean") {
      throw new ValidationError("autoImport is true or false.");
    }
    const sources =
      "sources" in given
        ? await writePreferredSources(given.sources)
        : await readPreferredSources();
    const autoImport =
      "autoImport" in given
        ? await writePreferredSourcesAutoImport(given.autoImport)
        : await readPreferredSourcesAutoImport();
    revalidatePath("/settings/tools");
    return Response.json({
      sources,
      default: DEFAULT_PREFERRED_SOURCES,
      autoImport,
    });
  } catch (error) {
    return errorResponse(error);
  }
}
