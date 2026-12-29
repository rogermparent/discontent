import { isDraftUpload } from "@discontent/cms/content/drafts";
import { getContentDirectory } from "@discontent/cms/fs/getContentDirectory";
import { keptFileResponse } from "@discontent/cms/fs/keptFileResponse";
import { resolveWithin } from "@discontent/cms/fs/resolveWithin";
import { uploadHeaders } from "@discontent/cms/fs/uploadHeaders";
import { projectContentConfig } from "@discontent/projects-collection/controller/projectContentConfig";
import { notFound } from "next/navigation";
import type { NextRequest } from "next/server";
import { relative, resolve } from "path";
import { auth } from "@/auth";

/**
 * Serve a project's uploaded file.
 *
 * The second uploads route, and not a duplicate of the first: @discontent/cms
 * stores a collection's uploads at
 * `<content>/uploads/project/<slug>/uploads/<filename>`, and the existing
 * single-segment `/uploads/[filename]` handler cannot match a four-segment path
 * — so before this, every project image URL 404'd no matter how correctly it
 * was built. Recipe carries the same pair for the same reason.
 *
 * `slug` and `filename` are both attacker-controlled route params going into
 * `resolve()`, so both are confined with `resolveWithin` — one call per segment,
 * because a guard on the filename alone still lets the slug walk out of the
 * tree. A refusal is reported as 404, not 500: this is an unauthenticated read
 * endpoint, and a distinct status would confirm the guard had fired.
 *
 * A draft's is as missing as the draft to anybody who isn't signed in.
 *
 * A video player gets the part it asks for, so a video can be skipped through.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string; filename: string }> },
) {
  const { slug, filename } = await params;

  const contentDirectory = getContentDirectory();
  let uploadFilePath: string;
  try {
    const uploadsRoot = resolve(
      contentDirectory,
      projectContentConfig.uploadsDirectory ?? "uploads/project",
    );
    const projectUploads = resolve(
      resolveWithin(uploadsRoot, slug, "project slug"),
      "uploads",
    );
    uploadFilePath = resolveWithin(projectUploads, filename, "upload path");
  } catch {
    notFound();
  }

  const path = relative(contentDirectory, uploadFilePath);
  if (
    (await isDraftUpload([projectContentConfig], path, contentDirectory)) &&
    !(await auth())
  ) {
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
    }
    throw e;
  }
}
