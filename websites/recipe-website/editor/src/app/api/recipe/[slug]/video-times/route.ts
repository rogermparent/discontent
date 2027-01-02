/**
 * `POST /api/recipe/<slug>/video-times`: where each step is in the recipe's
 * video, guessed from its chapters and captions and written nowhere
 * (`recipes video-times`, `docs/step-video-times.md`). Authenticated although
 * it writes nothing: this server reads the video with yt-dlp.
 */
import { requireCurationContext } from "recipe-editor/controller/apiContext";
import { errorResponse } from "recipe-editor/controller/curation/http";
import { getRecipe } from "recipe-editor/controller/curation/recipes";
import { proposeVideoTimes } from "recipe-editor/controller/curation/videoTimes";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ slug: string }> },
) {
  try {
    const ctx = await requireCurationContext(request, { need: "read" });
    const { slug } = await params;
    const { recipe } = await getRecipe(ctx, slug);
    return Response.json(
      await proposeVideoTimes(recipe, { job: { signal: request.signal } }),
    );
  } catch (error) {
    return errorResponse(error);
  }
}
