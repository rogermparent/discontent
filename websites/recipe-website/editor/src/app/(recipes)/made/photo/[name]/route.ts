import { join } from "node:path";
import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { keptFileResponse } from "@discontent/cms/fs/keptFileResponse";
import { auth } from "@/auth";
import { cookedPhotoFiles } from "recipe-editor/controller/curation/cookedPhoto";
import { COOKED_PHOTO } from "recipe-website-common/util/cookedEntry";

export const dynamic = "force-dynamic";

/**
 * A photo from the Made it log (72c), to the signed-in cook. Anyone else gets
 * the answer a photo that isn't there gets.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ name: string }> },
) {
  const { name } = await params;
  if (!COOKED_PHOTO.test(name) || !(await auth())?.user?.email) notFound();
  const files = cookedPhotoFiles(name);
  const file = request.nextUrl.searchParams.has("small")
    ? files.small
    : files.full;
  try {
    const response = await keptFileResponse(
      request,
      join(getContentDirectory(), file),
    );
    /* No cache between the editor and the browser may keep one. */
    response.headers.set("Cache-Control", "private, no-cache");
    return response;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") notFound();
    throw error;
  }
}
