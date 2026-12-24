import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { keptFileResponse } from "@discontent/cms/fs/keptFileResponse";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { join, resolve } from "path";

/**
 * Serve a transformed image. Same traversal guard as the uploads route —
 * `filePath` is attacker-controlled and `join`/`resolve` will happily walk up
 * out of the transformed-images tree. The browser keeps each photo and only
 * asks whether it changed.
 */
export async function GET(
  request: NextRequest,
  {
    params,
  }: {
    params: Promise<{ filePath: string[] }>;
  },
) {
  const { filePath } = await params;
  const filename = join(...filePath);
  const imagesDirectory = resolve(getContentDirectory(), "transformed-images");

  let transformedImagePath: string;
  try {
    transformedImagePath = resolveWithin(
      imagesDirectory,
      filename,
      "image path",
    );
  } catch {
    notFound();
  }

  try {
    return await keptFileResponse(request, transformedImagePath);
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      notFound();
    } else {
      throw e;
    }
  }
}
