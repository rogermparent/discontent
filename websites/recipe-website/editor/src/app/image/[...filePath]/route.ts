import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { keptFileResponse } from "@discontent/cms/fs/keptFileResponse";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { join, relative, resolve } from "path";
import { makeAskedForCopy } from "recipe-website-common/controller/photoCopies";

/**
 * Serve a transformed image. Same traversal guard as the uploads route —
 * `filePath` is attacker-controlled and `join`/`resolve` will happily walk up
 * out of the transformed-images tree. The browser keeps each photo and only
 * asks whether it changed. A copy that is not made yet, or is of an older
 * photo under the same name, is made first.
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
  const contentDirectory = getContentDirectory();
  const imagesDirectory = resolve(contentDirectory, "transformed-images");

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

  await makeAskedForCopy(
    contentDirectory,
    relative(imagesDirectory, transformedImagePath),
  );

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
