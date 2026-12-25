import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { keptFileResponse } from "@discontent/cms/fs/keptFileResponse";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { uploadHeaders } from "recipe-editor/controller/uploadContentType";
import { resolve } from "path";

/**
 * Serve an uploaded file.
 *
 * `filename` is a decoded route param going straight into `resolve()`, which is
 * the same traversal shape fixed across the collections. Whether a `%2F` in the
 * URL survives to reach `params` is version-dependent in Next, so this does not
 * rely on the router normalizing it away — the guard costs nothing and the
 * behaviour it protects against is not ours to pin.
 *
 * A refused path is reported as 404 rather than 500: this is an unauthenticated
 * read endpoint, and a distinct error would confirm that the guard fired.
 *
 * A video player gets the part it asks for, so a video can be skipped through.
 */
export async function GET(
  request: NextRequest,
  {
    params,
  }: {
    params: Promise<{ filename: string }>;
  },
) {
  const { filename } = await params;
  const uploadsDirectory = resolve(getContentDirectory(), "uploads");

  let uploadFilePath: string;
  try {
    uploadFilePath = resolveWithin(uploadsDirectory, filename, "upload path");
  } catch {
    notFound();
  }

  try {
    return await keptFileResponse(
      request,
      uploadFilePath,
      uploadHeaders(filename),
    );
  } catch (e) {
    if (e instanceof Error && "code" in e && e.code === "ENOENT") {
      notFound();
    } else {
      throw e;
    }
  }
}
