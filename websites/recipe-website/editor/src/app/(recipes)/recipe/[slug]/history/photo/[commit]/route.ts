import { auth } from "@/auth";
import { curationContextFor } from "recipe-editor/controller/apiContext";
import { readVersionPhoto } from "recipe-editor/controller/recipeHistory";
import { uploadHeaders } from "recipe-editor/controller/uploadContentType";
import { NotFoundError } from "recipe-editor/controller/curation/errors";

/** An earlier version's photo, for its page. The owner's only, as that is. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; commit: string }> },
) {
  const email = (await auth())?.user?.email;
  if (!email) return new Response(null, { status: 401 });
  const { slug, commit } = await params;
  try {
    const { name, bytes } = await readVersionPhoto(
      curationContextFor(email),
      slug,
      commit,
    );
    return new Response(new Uint8Array(bytes), {
      headers: { ...uploadHeaders(name), "cache-control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof NotFoundError) {
      return new Response(null, { status: 404 });
    }
    throw error;
  }
}
