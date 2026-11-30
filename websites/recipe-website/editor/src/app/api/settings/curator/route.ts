/**
 * `/api/settings/curator` — the curator's advanced settings (54a). Signed-in
 * or token-scoped: `GET` reads `{renameTakenSlugs}`; `PUT {renameTakenSlugs:
 * boolean}` sets Settings › Tools › Advanced's "Rename taken slugs
 * automatically" — a curator import whose slug another recipe holds is held,
 * and applied, at `<slug>-<site>` without asking (53b's behaviour). Off by
 * default and unless saved exactly `true`: such an import is held under its
 * own slug and its card offers "Import as <slug>-<site>". A bad value
 * writes nothing. Per instance, in this editor's `settings.json`.
 */
import { revalidatePath } from "next/cache";
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import {
  readRenameTakenSlugs,
  writeRenameTakenSlugs,
} from "recipe-editor/controller/agent/takenSlugs";
import { ValidationError } from "recipe-editor/controller/curation/errors";
import {
  errorResponse,
  readJsonBody,
} from "recipe-editor/controller/curation/http";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireCurationContext(request, { need: "read" });
    return Response.json({ renameTakenSlugs: await readRenameTakenSlugs() });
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
      !("renameTakenSlugs" in body) ||
      typeof (body as { renameTakenSlugs?: unknown }).renameTakenSlugs !==
        "boolean"
    ) {
      throw new ValidationError("The body is {renameTakenSlugs: boolean}.");
    }
    const renameTakenSlugs = await writeRenameTakenSlugs(
      (body as { renameTakenSlugs: boolean }).renameTakenSlugs,
    );
    revalidatePath("/settings/tools");
    return Response.json({ renameTakenSlugs });
  } catch (error) {
    return errorResponse(error);
  }
}
